const fs = require('fs/promises');
const mongoose = require('mongoose');
const EducationalDocument = require('../models/EducationalDocument');
const DocumentPage = require('../models/DocumentPage');
const EducationalElement = require('../models/EducationalElement');
const DocumentChunk = require('../models/DocumentChunk');
const MasterLearningTemplate = require('../models/MasterLearningTemplate');
const KnowledgeGraphNode = require('../models/KnowledgeGraphNode');
const KnowledgeGraphEdge = require('../models/KnowledgeGraphEdge');
const LearningBlock = require('../models/LearningBlock');
const PersonalizedLessonPlan = require('../models/PersonalizedLessonPlan');
const InstitutionMembership = require('../models/InstitutionMembership');
const TeacherClassAssignment = require('../models/TeacherClassAssignment');
const StudentClassEnrolment = require('../models/StudentClassEnrolment');
const Class = require('../models/Class');
const { AppError, sendSuccess } = require('../utils/errors');
const { logAudit } = require('../services/auditService');
const { validateAndStorePdf, deleteStoredPdf } = require('../services/ingestion/pdfUploadService');
const { getSafeDiagramPath } = require('../services/ingestion/pdfExtractorService');
const { buildPedagogicalViews } = require('../services/ingestion/pedagogicalViewsService');
const { initStages, enqueueDocumentProcessing, STAGE_ORDER } = require('../services/ingestion/pipelineService');
const {
  validateLearningBlockForPublish,
  buildBlockPersonalization,
  hydrateLegacyBlocksForSubtopic,
  generateLearningBlocksFromTemplate
} = require('../services/ingestion/learningBlockService');
const { generateBlockAudioAsset, getSafeBlockAudioPath, cleanOcrText } = require('../services/ingestion/blockAssetGeneratorService');
const { getStudentCNVProfile } = require('../services/personalization/cnvContentAdapterService');
const {
  selectAndAdaptSubtopicBlocks,
  recordBlockEffectivenessAndAdapt,
  computeChapterProgress,
  buildSubtopicQuizItems,
  submitSubtopicQuiz
} = require('../services/personalization/adaptiveBlockSelectorService');
const { buildTutorTurnContext } = require('../services/tutor/tutorContextService');
const { generateTutorReply } = require('../services/tutor/groqTutorService');
const { createOrResumeConversation, recordTutorTurn } = require('../services/tutor/tutorConversationService');

function parseTargetClassIds(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map(String).filter((id) => mongoose.Types.ObjectId.isValid(id));
  return String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter((id) => mongoose.Types.ObjectId.isValid(id));
}

async function authorizeDocumentAccess(req, documentId, { requireManage = false } = {}) {
  if (!mongoose.Types.ObjectId.isValid(documentId)) {
    throw new AppError('Invalid document ID.', 400, 'INVALID_DOCUMENT_ID');
  }
  const doc = await EducationalDocument.findById(documentId);
  if (!doc || doc.publicationStatus === 'archived') {
    throw new AppError('Document not found.', 404, 'DOCUMENT_NOT_FOUND');
  }

  const { user, activeRole } = req.auth;
  const userIdStr = String(user._id);
  const isOwner = String(doc.ownerUserId) === userIdStr || String(doc.uploadedBy) === userIdStr;

  if (doc.scope === 'private') {
    if (String(doc.ownerUserId) !== userIdStr) {
      throw new AppError('Access denied to private learner document.', 403, 'DOCUMENT_ACCESS_DENIED');
    }
    return doc;
  }

  if (activeRole === 'school_admin') {
    const adminMem = await InstitutionMembership.findOne({
      userId: user._id,
      institutionId: doc.institutionId,
      role: 'school_admin',
      status: 'active'
    });
    if (!adminMem) {
      throw new AppError('Access denied to another institution’s document.', 403, 'DOCUMENT_ACCESS_DENIED');
    }
    return doc;
  }

  if (requireManage) {
    // Only document owner/uploader (within their teacher role) or Institute admin can modify/delete
    if (!isOwner) {
      throw new AppError('Only the document owner or Institute can modify this document.', 403, 'DOCUMENT_MANAGE_FORBIDDEN');
    }
    return doc;
  }

  if (activeRole === 'teacher') {
    if (isOwner) return doc;
    const assigned = await TeacherClassAssignment.findOne({
      teacherId: user._id,
      institutionId: doc.institutionId,
      status: 'active',
      ...(doc.visibility === 'assigned_classes' && doc.targetClassIds.length > 0
        ? { classId: { $in: doc.targetClassIds } }
        : {})
    });
    if (!assigned) {
      throw new AppError('Teachers can only access documents for their assigned classes.', 403, 'DOCUMENT_ACCESS_DENIED');
    }
    return doc;
  }

  if (activeRole === 'student') {
    if (doc.publicationStatus !== 'published') {
      throw new AppError('Document is not published.', 403, 'DOCUMENT_ACCESS_DENIED');
    }
    const stuMem = await InstitutionMembership.findOne({
      userId: user._id,
      institutionId: doc.institutionId,
      role: 'student',
      status: 'active'
    });
    if (!stuMem) {
      throw new AppError('Access denied to unrelated institution document.', 403, 'DOCUMENT_ACCESS_DENIED');
    }
    if (doc.visibility === 'institution_wide') return doc;

    const enrolled = await StudentClassEnrolment.findOne({
      studentId: user._id,
      institutionId: doc.institutionId,
      classId: { $in: doc.targetClassIds },
      status: 'active'
    });
    if (!enrolled) {
      throw new AppError('You are not enrolled in a target class for this document.', 403, 'DOCUMENT_ACCESS_DENIED');
    }
    return doc;
  }

  throw new AppError('Access denied.', 403, 'DOCUMENT_ACCESS_DENIED');
}

async function uploadDocument(req, res, next) {
  let storedFile = null;
  try {
    const { user, activeRole } = req.auth;
    if (!['school_admin', 'teacher', 'student'].includes(activeRole)) {
      throw new AppError('This portal role cannot upload educational PDFs.', 403, 'FORBIDDEN');
    }

    const {
      title,
      subject,
      gradeOrLevel,
      curriculumOrSyllabus,
      language,
      visibility,
      targetClassIds: rawTargetClassIds,
      allowDuplicate
    } = req.body;

    const skipDuplicateCheck = allowDuplicate === true || ['true', '1', 'on'].includes(String(allowDuplicate || '').toLowerCase());

    const parsedClassIds = parseTargetClassIds(rawTargetClassIds);
    storedFile = await validateAndStorePdf(req.file);

    let scope = 'private';
    let resolvedVisibility = 'private_owner';
    let institutionId = null;
    let verifiedClassIds = [];
    let targetAcademicYears = [];

    if (activeRole === 'student') {
      // Independent / personal learner library — strictly private
      scope = 'private';
      resolvedVisibility = 'private_owner';
    } else if (activeRole === 'teacher') {
      if (parsedClassIds.length === 0) {
        throw new AppError('Teachers must select at least one assigned target class.', 400, 'TARGET_CLASS_REQUIRED');
      }
      const assignments = await TeacherClassAssignment.find({
        teacherId: user._id,
        classId: { $in: parsedClassIds },
        status: 'active'
      }).populate('classId', 'institutionId academicYear status');

      const assignedMap = new Map(
        assignments
          .filter((a) => a.classId && a.classId.status === 'active')
          .map((a) => [String(a.classId._id), a.classId])
      );

      for (const cid of parsedClassIds) {
        if (!assignedMap.has(cid)) {
          throw new AppError('You are not authorized to publish to one or more selected classes.', 403, 'CLASS_ACCESS_DENIED');
        }
      }

      const instSet = new Set([...assignedMap.values()].map((c) => String(c.institutionId)));
      if (instSet.size !== 1) {
        throw new AppError('All target classes in one upload must belong to the same institution.', 400, 'MIXED_INSTITUTION_CLASSES');
      }

      institutionId = [...instSet][0];
      scope = 'class';
      resolvedVisibility = 'assigned_classes';
      verifiedClassIds = parsedClassIds;
      targetAcademicYears = [...new Set([...assignedMap.values()].map((c) => c.academicYear))];
    } else if (activeRole === 'school_admin') {
      const adminMem = await InstitutionMembership.findOne({
        userId: user._id,
        role: 'school_admin',
        status: 'active'
      });
      if (!adminMem) {
        throw new AppError('No active institution found for this Institute account.', 403, 'INSTITUTION_ADMIN_REQUIRED');
      }
      institutionId = adminMem.institutionId;

      if (parsedClassIds.length > 0) {
        const classes = await Class.find({
          _id: { $in: parsedClassIds },
          institutionId,
          status: 'active'
        });
        if (classes.length !== parsedClassIds.length) {
          throw new AppError('One or more selected classes do not belong to your institution.', 403, 'INSTITUTION_ACCESS_DENIED');
        }
        scope = 'class';
        resolvedVisibility = 'assigned_classes';
        verifiedClassIds = parsedClassIds;
        targetAcademicYears = [...new Set(classes.map((c) => c.academicYear))];
      } else {
        scope = 'institution';
        resolvedVisibility = visibility === 'assigned_classes' ? 'assigned_classes' : 'institution_wide';
      }
    }

    // Scoped duplicate check (never merges across private users or different institutions; can be bypassed for testing via allowDuplicate)
    if (!skipDuplicateCheck) {
      const dupQuery = scope === 'private'
        ? { sha256Hash: storedFile.sha256Hash, scope: 'private', ownerUserId: user._id, publicationStatus: { $ne: 'archived' } }
        : { sha256Hash: storedFile.sha256Hash, scope, institutionId, publicationStatus: { $ne: 'archived' } };

      const duplicate = await EducationalDocument.findOne(dupQuery);
      if (duplicate) {
        await deleteStoredPdf(storedFile.storageFilename);
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_DOCUMENT',
          message: 'This identical PDF has already been uploaded in this ownership scope.',
          data: {
            existingDocumentId: String(duplicate._id),
            processingStatus: duplicate.processingStatus
          }
        });
      }
    }

    const doc = await EducationalDocument.create({
      title: (title && String(title).trim()) || storedFile.originalFilename.replace(/\.pdf$/i, ''),
      originalFilename: storedFile.originalFilename,
      storageFilename: storedFile.storageFilename,
      mimeType: storedFile.mimeType,
      sizeBytes: storedFile.sizeBytes,
      sha256Hash: storedFile.sha256Hash,
      ownerUserId: user._id,
      uploadedBy: user._id,
      uploaderRole: activeRole,
      scope,
      institutionId,
      targetClassIds: verifiedClassIds,
      targetAcademicYears,
      visibility: resolvedVisibility,
      publicationStatus: 'published',
      processingStatus: 'uploaded',
      educationalMetadata: {
        subject: subject ? String(subject).trim() : null,
        gradeOrLevel: gradeOrLevel ? String(gradeOrLevel).trim() : null,
        curriculumOrSyllabus: curriculumOrSyllabus ? String(curriculumOrSyllabus).trim() : null,
        language: language ? String(language).trim() : 'unknown',
        metadataSource: (subject || gradeOrLevel || curriculumOrSyllabus) ? 'user_provided' : 'inferred',
        needsReview: !(subject && gradeOrLevel)
      },
      stages: initStages()
    });

    await logAudit({
      userId: user._id,
      eventType: 'DOCUMENT_UPLOADED',
      actorRole: activeRole,
      req,
      details: { documentId: String(doc._id), scope, visibility: resolvedVisibility }
    });

    enqueueDocumentProcessing(doc._id, {
      userMeta: { subject, gradeOrLevel, curriculumOrSyllabus, language }
    });

    return sendSuccess(res, 202, {
      documentId: String(doc._id),
      processingStatus: doc.processingStatus,
      scope: doc.scope,
      visibility: doc.visibility,
      stages: doc.stages
    }, 'PDF uploaded and queued for asynchronous processing.');
  } catch (err) {
    if (storedFile?.storageFilename) {
      await deleteStoredPdf(storedFile.storageFilename);
    }
    next(err);
  }
}

async function listAccessibleDocuments(req, res, next) {
  try {
    const { user, activeRole } = req.auth;
    let query = { publicationStatus: { $ne: 'archived' } };

    if (activeRole === 'school_admin') {
      const adminMems = await InstitutionMembership.find({
        userId: user._id,
        role: 'school_admin',
        status: 'active'
      }).select('institutionId');
      query.institutionId = { $in: adminMems.map((m) => m.institutionId) };
      query.scope = { $in: ['institution', 'class'] };
    } else if (activeRole === 'teacher') {
      const assignments = await TeacherClassAssignment.find({
        teacherId: user._id,
        status: 'active'
      }).select('classId institutionId');
      const classIds = assignments.map((a) => a.classId);
      const instIds = [...new Set(assignments.map((a) => String(a.institutionId)))];
      query.$or = [
        { uploadedBy: user._id, scope: { $in: ['class', 'institution'] } },
        { scope: 'class', targetClassIds: { $in: classIds } },
        { scope: 'institution', visibility: 'institution_wide', institutionId: { $in: instIds } }
      ];
    } else if (activeRole === 'student') {
      const [mems, enrols] = await Promise.all([
        InstitutionMembership.find({ userId: user._id, role: 'student', status: 'active' }).select('institutionId'),
        StudentClassEnrolment.find({ studentId: user._id, status: 'active' }).select('classId')
      ]);
      const instIds = mems.map((m) => m.institutionId);
      const classIds = enrols.map((e) => e.classId);
      query.$or = [
        { scope: 'private', ownerUserId: user._id },
        ...(classIds.length > 0 ? [{ scope: 'class', publicationStatus: 'published', targetClassIds: { $in: classIds } }] : []),
        ...(instIds.length > 0 ? [{ scope: 'institution', visibility: 'institution_wide', publicationStatus: 'published', institutionId: { $in: instIds } }] : [])
      ];
    } else {
      return sendSuccess(res, 200, { documents: [] });
    }

    const documents = await EducationalDocument.find(query)
      .select('-storageFilename')
      .sort({ createdAt: -1 })
      .limit(50);

    return sendSuccess(res, 200, { documents });
  } catch (err) {
    next(err);
  }
}

async function getDocumentDetail(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const obj = doc.toObject();
    delete obj.storageFilename;
    return sendSuccess(res, 200, { document: obj });
  } catch (err) {
    next(err);
  }
}

async function getDocumentStatus(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    return sendSuccess(res, 200, {
      documentId: String(doc._id),
      processingStatus: doc.processingStatus,
      lastError: doc.lastError,
      inspection: doc.inspection,
      stages: doc.stages,
      aiCallTelemetry: doc.aiCallTelemetry || null
    });
  } catch (err) {
    next(err);
  }
}

async function getDocumentPages(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const pages = await DocumentPage.find({ documentId: doc._id }).sort({ pageNumber: 1 });
    return sendSuccess(res, 200, { documentId: String(doc._id), pages });
  } catch (err) {
    next(err);
  }
}

async function getDocumentStructure(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const elements = await EducationalElement.find({ documentId: doc._id }).sort({ orderIndex: 1 });
    return sendSuccess(res, 200, {
      documentId: String(doc._id),
      educationalMetadata: doc.educationalMetadata,
      elements
    });
  } catch (err) {
    next(err);
  }
}

async function getDocumentGraph(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const [nodes, edges] = await Promise.all([
      KnowledgeGraphNode.find({ 'sources.documentId': doc._id }).sort({ nodeType: 1, label: 1 }),
      KnowledgeGraphEdge.find({ documentId: doc._id })
        .populate('fromNodeId', 'label nodeType stableId')
        .populate('toNodeId', 'label nodeType stableId')
    ]);
    const hierarchyEdges = edges.filter((e) => e.edgeCategory === 'hierarchy');
    const educationalEdges = edges.filter((e) => e.edgeCategory === 'educational');

    return sendSuccess(res, 200, {
      documentId: String(doc._id),
      nodeCount: nodes.length,
      edgeCount: edges.length,
      hierarchyEdges,
      educationalEdges,
      nodes,
      edges
    });
  } catch (err) {
    next(err);
  }
}

async function getDocumentTemplate(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const template = await MasterLearningTemplate.findOne({ documentId: doc._id });
    if (!template) {
      throw new AppError('Master learning template is not yet generated for this document.', 404, 'TEMPLATE_NOT_READY');
    }
    return sendSuccess(res, 200, { documentId: String(doc._id), template });
  } catch (err) {
    next(err);
  }
}

async function getDocumentPedagogicalViews(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const subtopicId = req.query.subtopicId ? String(req.query.subtopicId).trim() : null;
    const [nodes, edges, template] = await Promise.all([
      KnowledgeGraphNode.find({ 'sources.documentId': doc._id }).sort({ nodeType: 1, label: 1 }),
      KnowledgeGraphEdge.find({ documentId: doc._id })
        .populate('fromNodeId', 'label nodeType stableId')
        .populate('toNodeId', 'label nodeType stableId'),
      MasterLearningTemplate.findOne({ documentId: doc._id })
    ]);
    const views = buildPedagogicalViews(nodes, edges, template, { subtopicId });
    const canonicalConcepts = nodes
      .filter((n) => n.nodeType === 'CONCEPT' && (!subtopicId || n.primarySubtopicId === subtopicId || (n.subtopicIds || []).includes(subtopicId)))
      .map((n) => ({
        conceptId: n.stableId,
        title: n.label,
        description: n.description || '',
        parentStableId: n.parentStableId || null,
        primarySubtopicId: n.primarySubtopicId || null,
        subtopicIds: n.subtopicIds || [],
        curriculumMeta: n.curriculumMeta || {},
        pageStart: n.sources?.[0]?.pageStart || 1,
        pageEnd: n.sources?.[0]?.pageEnd || 1,
        reviewStatus: n.reviewStatus
      }));
    return sendSuccess(res, 200, {
      documentId: String(doc._id),
      scope: subtopicId ? 'subtopic' : 'chapter',
      subtopicId,
      viewCount: views.length,
      canonicalConcepts,
      views
    });
  } catch (err) {
    next(err);
  }
}

function buildBackwardCompatibleSubtopics(doc, template) {
  if (template?.subtopics && template.subtopics.length > 0) {
    return template.subtopics;
  }
  const sections = template?.chapters?.[0]?.sections || [];
  if (sections.length > 0) {
    return sections.map((s, idx) => ({
      subtopicId: s.id || `legacy_sub_${idx}`,
      sectionCode: s.sectionCode || '',
      title: s.title,
      overview: s.summary || `Covers ${s.title}`,
      detailedExplanation: s.summary || '',
      sourceSections: [s.title],
      pageStart: s.pageStart || 1,
      pageEnd: s.pageEnd || s.pageStart || 1,
      learningObjectives: (template.learningObjectives || [])
        .filter((o) => o.sectionTitle && o.sectionTitle.toLowerCase() === s.title.toLowerCase())
        .map((o) => o.text),
      canonicalConceptIds: (template.concepts || [])
        .filter((c) => c.parentSection && c.parentSection.toLowerCase() === s.title.toLowerCase())
        .map((c) => c.stableConceptId || c.id),
      prerequisiteSubtopicIds: [],
      relatedSubtopicIds: [],
      terminology: [],
      extractionMethod: 'legacy_projection',
      confidence: 0.75,
      reviewStatus: 'unreviewed'
    }));
  }
  return [{
    subtopicId: 'legacy_sub_main',
    sectionCode: '1',
    title: template?.chapters?.[0]?.title || doc.title,
    overview: 'Chapter core content',
    detailedExplanation: (template?.concepts || []).map((c) => c.explanation || c.summary).join('\n\n'),
    sourceSections: [],
    pageStart: 1,
    pageEnd: doc.inspection?.pageCount || 1,
    learningObjectives: (template?.learningObjectives || []).map((o) => o.text),
    canonicalConceptIds: (template?.concepts || []).map((c) => c.stableConceptId || c.id),
    prerequisiteSubtopicIds: [],
    relatedSubtopicIds: [],
    terminology: [],
    extractionMethod: 'legacy_projection',
    confidence: 0.75,
    reviewStatus: 'unreviewed'
  }];
}

async function getChapterWorkspace(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const [template, blocks, nodes] = await Promise.all([
      MasterLearningTemplate.findOne({ documentId: doc._id }),
      LearningBlock.find({ documentId: doc._id }).select('blockId subtopicId linkedConceptIds'),
      KnowledgeGraphNode.find({ 'sources.documentId': doc._id, nodeType: 'CONCEPT' })
        .select('stableId label description primarySubtopicId subtopicIds curriculumMeta sources reviewStatus')
    ]);

    const effectiveSubtopics = template ? buildBackwardCompatibleSubtopics(doc, template) : [];
    const blockCountsBySub = new Map();
    for (const b of blocks) {
      if (b.subtopicId) blockCountsBySub.set(b.subtopicId, (blockCountsBySub.get(b.subtopicId) || 0) + 1);
    }

    const subtopicSummaries = effectiveSubtopics.map((st) => {
      const conceptCount = st.canonicalConceptIds?.length ||
        (template?.concepts || []).filter((c) => c.primarySubtopicId === st.subtopicId || (c.subtopicIds || []).includes(st.subtopicId)).length;
      const blockCount = blockCountsBySub.get(st.subtopicId) || 0;
      const questionCount = (template?.assessments || []).filter((q) => q.subtopicId === st.subtopicId).length;
      const visualCount = (template?.visualAssets || []).filter((v) => (v.subtopicIds || []).includes(st.subtopicId)).length;
      return {
        subtopicId: st.subtopicId,
        sectionCode: st.sectionCode || '',
        title: st.title,
        overview: st.overview || '',
        pageStart: st.pageStart || 1,
        pageEnd: st.pageEnd || 1,
        learningObjectives: st.learningObjectives || [],
        conceptCount,
        blockCount,
        questionCount,
        visualCount,
        prerequisiteSubtopicIds: st.prerequisiteSubtopicIds || [],
        relatedSubtopicIds: st.relatedSubtopicIds || []
      };
    });

    const docObj = doc.toObject();
    delete docObj.storageFilename;

    const chapterProgress = req.auth.activeRole === 'student'
      ? await computeChapterProgress(req.auth.user._id, doc._id, template)
      : null;

    return sendSuccess(res, 200, {
      document: docObj,
      chapter: template ? {
        title: template.chapters?.[0]?.title || doc.title,
        chapterNumber: template.chapters?.[0]?.chapterNumber || '1',
        metadata: template.metadata,
        pageStart: template.chapters?.[0]?.pageStart || 1,
        pageEnd: template.chapters?.[0]?.pageEnd || doc.inspection?.pageCount || 1,
        learningObjectives: template.learningObjectives || [],
        validationReport: template.validationReport || null
      } : null,
      subtopics: subtopicSummaries,
      chapterProgress,
      canonicalConcepts: nodes.map((n) => ({
        conceptId: n.stableId,
        title: n.label,
        description: n.description || '',
        primarySubtopicId: n.primarySubtopicId || null,
        subtopicIds: n.subtopicIds || [],
        curriculumMeta: n.curriculumMeta || {},
        pageStart: n.sources?.[0]?.pageStart || 1,
        pageEnd: n.sources?.[0]?.pageEnd || 1,
        reviewStatus: n.reviewStatus
      })),
      assessments: template?.assessments || [],
      experimentsAndActivities: template?.experimentsAndActivities || [],
      visualAssets: template?.visualAssets || []
    });
  } catch (err) {
    next(err);
  }
}

async function getSubtopicWorkspace(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const { subtopicId } = req.params;
    const template = await MasterLearningTemplate.findOne({ documentId: doc._id });
    if (!template) {
      throw new AppError('Master learning template is not yet generated for this document.', 404, 'TEMPLATE_NOT_READY');
    }

    const effectiveSubtopics = buildBackwardCompatibleSubtopics(doc, template);
    const subtopic = effectiveSubtopics.find((s) => s.subtopicId === subtopicId);
    if (!subtopic) {
      throw new AppError('Subtopic not found in this chapter.', 404, 'SUBTOPIC_NOT_FOUND');
    }

    const pStart = subtopic.pageStart || 1;
    const pEnd = subtopic.pageEnd || pStart;

    const [nodes, edges, subBlocks, sourcePages] = await Promise.all([
      KnowledgeGraphNode.find({ 'sources.documentId': doc._id }).sort({ nodeType: 1, label: 1 }),
      KnowledgeGraphEdge.find({ documentId: doc._id })
        .populate('fromNodeId', 'label nodeType stableId')
        .populate('toNodeId', 'label nodeType stableId'),
      LearningBlock.find({ documentId: doc._id, subtopicId }).sort({ orderIndex: 1 }),
      DocumentPage.find({ documentId: doc._id, pageNumber: { $gte: pStart, $lte: pEnd } }).sort({ pageNumber: 1 })
    ]);

    const conceptSet = new Set(subtopic.canonicalConceptIds || []);
    const concepts = (template.concepts || []).filter(
      (c) => c.primarySubtopicId === subtopicId || (c.subtopicIds || []).includes(subtopicId) || conceptSet.has(c.stableConceptId || c.id)
    );
    const conceptIds = new Set(concepts.map((c) => c.stableConceptId || c.id));
    const conceptTitles = new Set(concepts.map((c) => c.title.toLowerCase()));

    // Fallback for legacy LearningBlocks that predate subtopicId
    const rawLearningBlocks = subBlocks.length > 0
      ? subBlocks
      : await LearningBlock.find({ documentId: doc._id, linkedConceptIds: { $in: [...conceptIds] } }).sort({ orderIndex: 1 });

    // Upgrade any legacy blocks on read so existing uploaded PDFs get comparison tables, rich SVG diagrams, Mermaid topic graphs, clean worked examples, and CNV criteria
    const learningBlocks = await hydrateLegacyBlocksForSubtopic(
      doc,
      template,
      subtopic,
      rawLearningBlocks,
      { kgNodes: nodes, kgEdges: edges }
    );

    // Ensure Sarvam WAV audio is generated & cached when a live user accesses audio lessons
    const config = require('../config/env');
    if (config.nodeEnv !== 'test' && config.sarvam.isConfigured) {
      for (const blk of learningBlocks) {
        if (blk.format === 'audio_lesson' && blk.audioAsset?.status !== 'ready') {
          const audioRes = await generateBlockAudioAsset(blk.toObject ? blk.toObject() : blk, {
            language: blk.language || 'en',
            allowExternalApi: true
          }).catch(() => null);
          if (audioRes?.audioAsset) {
            blk.audioAsset = audioRes.audioAsset;
            if (Array.isArray(audioRes.transcriptSegments) && audioRes.transcriptSegments.length) {
              blk.audioTranscriptSegments = audioRes.transcriptSegments;
            }
            if (typeof blk.markModified === 'function') {
              blk.markModified('audioAsset');
              blk.markModified('audioTranscriptSegments');
            }
            await blk.save().catch(() => {});
          }
        }
      }
    }

    const formulas = (template.formulas || []).filter((f) => f.subtopicId === subtopicId || conceptIds.has(f.associatedConceptId));
    const workedExamples = (template.workedExamples || []).filter((ex) => ex.subtopicId === subtopicId || conceptTitles.has(String(ex.associatedConcept || '').toLowerCase()));
    const experimentsAndActivities = (template.experimentsAndActivities || []).filter((a) => a.subtopicId === subtopicId);
    const comparisons = (template.comparisons || []).filter((cmp) => (cmp.subtopicIds || []).includes(subtopicId));
    const visualAssets = (template.visualAssets || []).filter((v) => (v.subtopicIds || []).includes(subtopicId) || (v.pageNumber >= pStart && v.pageNumber <= pEnd));
    const assessments = (template.assessments || []).filter((q) => q.subtopicId === subtopicId || (q.pageNumber >= pStart && q.pageNumber <= pEnd));
    const prerequisites = (template.prerequisites || []).filter((p) => conceptTitles.has(String(p.toConcept || '').toLowerCase()));

    const subtopicViews = buildPedagogicalViews(nodes, edges, template, { subtopicId });
    const subtopicLookup = new Map(effectiveSubtopics.map((s) => [s.subtopicId, { subtopicId: s.subtopicId, title: s.title, sectionCode: s.sectionCode }]));
    const plainSubtopic = subtopic.toObject ? subtopic.toObject() : { ...subtopic };

    const basePayload = {
      breadcrumb: {
        documentId: String(doc._id),
        documentTitle: doc.title,
        chapterTitle: template.chapters?.[0]?.title || doc.title,
        subtopicId: plainSubtopic.subtopicId,
        subtopicTitle: plainSubtopic.title,
        sectionCode: plainSubtopic.sectionCode || ''
      },
      subtopicList: effectiveSubtopics.map((s) => ({
        subtopicId: s.subtopicId,
        sectionCode: s.sectionCode || '',
        title: s.title
      })),
      subtopic: {
        ...plainSubtopic,
        pageStart: plainSubtopic.pageStart || pStart,
        pageEnd: plainSubtopic.pageEnd || pEnd,
        prerequisiteSubtopics: (plainSubtopic.prerequisiteSubtopicIds || []).map((id) => subtopicLookup.get(id)).filter(Boolean),
        relatedSubtopics: (plainSubtopic.relatedSubtopicIds || []).map((id) => subtopicLookup.get(id)).filter(Boolean)
      },
      concepts,
      learningBlocks,
      formulas,
      workedExamples,
      experimentsAndActivities,
      comparisons,
      visualAssets,
      assessments,
      prerequisites,
      subtopicViews,
      sourcePages
    };

    if (req.auth.activeRole === 'student' || req.query.adapt === 'true') {
      const cnvProfile = await getStudentCNVProfile(req.auth.user._id);
      const personalized = await selectAndAdaptSubtopicBlocks({
        studentId: req.auth.user._id,
        document: doc,
        subtopic: plainSubtopic,
        basePayload,
        cnvProfile,
        requestedBlockId: req.query.blockId ? String(req.query.blockId) : null
      });
      return sendSuccess(res, 200, personalized);
    }

    return sendSuccess(res, 200, basePayload);
  } catch (err) {
    next(err);
  }
}

async function getDocumentLearningBlocks(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const blocks = await LearningBlock.find({ documentId: doc._id }).sort({ orderIndex: 1 });
    return sendSuccess(res, 200, {
      documentId: String(doc._id),
      blockCount: blocks.length,
      blocks
    });
  } catch (err) {
    next(err);
  }
}

async function serveDiagramImage(req, res, next) {
  try {
    await authorizeDocumentAccess(req, req.params.documentId);
    const fullPath = getSafeDiagramPath(req.params.filename);
    if (!fullPath) {
      throw new AppError('Invalid diagram filename.', 400, 'INVALID_FILENAME');
    }
    try {
      await fs.access(fullPath);
    } catch {
      throw new AppError('Diagram image not found.', 404, 'NOT_FOUND');
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.sendFile(fullPath);
  } catch (err) {
    next(err);
  }
}

async function getDocumentTopics(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const elements = await EducationalElement.find({
      documentId: doc._id,
      elementType: {
        $in: ['chapter', 'section', 'topic', 'concept', 'definition', 'formula', 'principle', 'example', 'learning_objective', 'prerequisite']
      }
    }).sort({ orderIndex: 1 });

    const prereqEdges = await KnowledgeGraphEdge.find({
      documentId: doc._id,
      relationType: 'PREREQUISITE_OF'
    })
      .populate('fromNodeId', 'label nodeType')
      .populate('toNodeId', 'label nodeType');

    return sendSuccess(res, 200, {
      documentId: String(doc._id),
      elements,
      prerequisites: prereqEdges
    });
  } catch (err) {
    next(err);
  }
}

async function getDocumentChunks(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const includeVectors = req.query.includeVectors === 'true';
    const query = DocumentChunk.find({ documentId: doc._id }).sort({ chunkIndex: 1 });
    if (!includeVectors) {
      query.select('-embedding.vector');
    }
    const chunks = await query;
    return sendSuccess(res, 200, { documentId: String(doc._id), chunks });
  } catch (err) {
    next(err);
  }
}

async function reviewDocumentMappings(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId, { requireManage: true });
    const { educationalMetadata, elementUpdates = [], edgeUpdates = [], templateUpdates = [] } = req.body;
    const template = await MasterLearningTemplate.findOne({ documentId: doc._id });

    if (educationalMetadata && typeof educationalMetadata === 'object') {
      const prevMeta = { ...doc.educationalMetadata?.toObject?.() || doc.educationalMetadata };
      if (educationalMetadata.subject !== undefined) {
        doc.educationalMetadata.subject = educationalMetadata.subject ? String(educationalMetadata.subject).trim() : null;
        if (template) template.metadata.subject = doc.educationalMetadata.subject;
      }
      if (educationalMetadata.gradeOrLevel !== undefined) {
        doc.educationalMetadata.gradeOrLevel = educationalMetadata.gradeOrLevel ? String(educationalMetadata.gradeOrLevel).trim() : null;
        if (template) template.metadata.gradeOrLevel = doc.educationalMetadata.gradeOrLevel;
      }
      if (educationalMetadata.curriculumOrSyllabus !== undefined) {
        doc.educationalMetadata.curriculumOrSyllabus = educationalMetadata.curriculumOrSyllabus ? String(educationalMetadata.curriculumOrSyllabus).trim() : null;
        if (template) template.metadata.curriculumOrSyllabus = doc.educationalMetadata.curriculumOrSyllabus;
      }
      doc.educationalMetadata.metadataSource = 'user_provided';
      doc.educationalMetadata.needsReview = false;
      await doc.save();

      if (template) {
        template.correctionHistory.push({
          editedBy: req.auth.user._id,
          targetPath: 'metadata',
          previousValue: prevMeta,
          newValue: educationalMetadata,
          note: 'Educator metadata review'
        });
      }
    }

    for (const upd of elementUpdates) {
      if (!upd?.elementId) continue;
      const patch = {};
      if (upd.reviewStatus && ['verified', 'corrected', 'rejected'].includes(upd.reviewStatus)) {
        patch.reviewStatus = upd.reviewStatus;
      }
      if (upd.elementType) patch.elementType = upd.elementType;
      if (upd.title !== undefined) patch.title = String(upd.title).trim();
      patch.reviewedBy = req.auth.user._id;
      patch.reviewedAt = new Date();
      await EducationalElement.findOneAndUpdate({ _id: upd.elementId, documentId: doc._id }, { $set: patch });
    }

    if (template && Array.isArray(templateUpdates)) {
      for (const tu of templateUpdates) {
        if (!tu?.section || !tu?.entityId) continue;
        const list = template[tu.section];
        if (!Array.isArray(list)) continue;
        const item = list.find((it) => it.id === tu.entityId);
        if (!item) continue;
        const prev = { title: item.title, reviewStatus: item.reviewStatus };
        if (tu.title !== undefined) item.title = String(tu.title).trim();
        if (tu.summary !== undefined) item.summary = String(tu.summary).trim();
        if (tu.reviewStatus && ['verified', 'corrected', 'rejected'].includes(tu.reviewStatus)) {
          item.reviewStatus = tu.reviewStatus;
        }
        template.correctionHistory.push({
          editedBy: req.auth.user._id,
          targetPath: `${tu.section}.${tu.entityId}`,
          previousValue: prev,
          newValue: { title: item.title, reviewStatus: item.reviewStatus },
          note: tu.note || 'Educator entity review'
        });
        // Propagate canonical concept updates to KnowledgeGraphNode so all 13 views reflect edits immediately without regenerating the chapter
        if (tu.section === 'concepts') {
          const conceptStableId = item.stableConceptId || item.id;
          const nodePatch = {};
          if (tu.title !== undefined) {
            nodePatch.label = item.title;
            nodePatch.normalizedLabel = item.title.toLowerCase();
          }
          if (tu.summary !== undefined) nodePatch.description = item.summary;
          if (tu.reviewStatus && ['verified', 'corrected', 'rejected'].includes(tu.reviewStatus)) {
            nodePatch.reviewStatus = tu.reviewStatus;
            nodePatch.reviewedBy = req.auth.user._id;
          }
          if (Object.keys(nodePatch).length > 0) {
            await KnowledgeGraphNode.updateMany(
              { 'sources.documentId': doc._id, stableId: conceptStableId },
              { $set: nodePatch }
            );
          }
        }
      }
    }

    if (template) await template.save();

    for (const eUpd of edgeUpdates) {
      if (!eUpd?.edgeId) continue;
      if (['verified', 'corrected', 'rejected'].includes(eUpd.reviewStatus)) {
        await KnowledgeGraphEdge.findOneAndUpdate(
          { _id: eUpd.edgeId, documentId: doc._id },
          { $set: { reviewStatus: eUpd.reviewStatus, reviewedBy: req.auth.user._id } }
        );
      }
    }

    return sendSuccess(res, 200, { educationalMetadata: doc.educationalMetadata }, 'Mappings reviewed and saved.');
  } catch (err) {
    next(err);
  }
}

async function retryDocumentProcessing(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId, { requireManage: true });
    let { fromStage } = req.body || {};

    if (!fromStage || !STAGE_ORDER.includes(fromStage)) {
      const firstFailed = doc.stages.find((s) => s.status === 'failed');
      fromStage = firstFailed ? firstFailed.stage : 'pdf_inspection';
    }

    const stageEntry = doc.stages.find((s) => s.stage === fromStage);
    if (stageEntry) {
      stageEntry.retryCount = (stageEntry.retryCount || 0) + 1;
      await doc.save();
    }

    enqueueDocumentProcessing(doc._id, { fromStage });

    return sendSuccess(res, 202, {
      documentId: String(doc._id),
      retryFromStage: fromStage
    }, `Reprocessing queued from stage: ${fromStage}.`);
  } catch (err) {
    next(err);
  }
}

async function deleteDocument(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId, { requireManage: true });
    await Promise.all([
      DocumentPage.deleteMany({ documentId: doc._id }),
      EducationalElement.deleteMany({ documentId: doc._id }),
      MasterLearningTemplate.deleteMany({ documentId: doc._id }),
      LearningBlock.deleteMany({ documentId: doc._id }),
      DocumentChunk.deleteMany({ documentId: doc._id }),
      KnowledgeGraphEdge.deleteMany({ documentId: doc._id }),
      KnowledgeGraphNode.deleteMany({ primaryDocumentId: doc._id, 'sources.1': { $exists: false } }),
      deleteStoredPdf(doc.storageFilename),
      EducationalDocument.deleteOne({ _id: doc._id })
    ]);

    await logAudit({
      userId: req.auth.user._id,
      eventType: 'DOCUMENT_DELETED',
      actorRole: req.auth.activeRole,
      req,
      details: { documentId: String(doc._id) }
    });

    return sendSuccess(res, 200, {}, 'Document and associated knowledge records deleted.');
  } catch (err) {
    next(err);
  }
}

async function updateOrReviewLearningBlock(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId, { requireManage: true });
    const { blockId } = req.params;
    const block = await LearningBlock.findOne({ documentId: doc._id, blockId });
    if (!block) {
      throw new AppError('Learning block not found.', 404, 'BLOCK_NOT_FOUND');
    }

    const {
      title,
      learningObjective,
      explanation,
      audioReadyScript,
      stepByStepExplanation,
      teacherNotes,
      comparisonTable,
      structuredSections,
      conciseSummary,
      reviewStatus,
      publicationState,
      action
    } = req.body || {};

    if (title !== undefined) block.title = cleanOcrText(String(title).trim().slice(0, 220));
    if (learningObjective !== undefined) block.learningObjective = cleanOcrText(String(learningObjective).trim());
    if (explanation !== undefined) block.explanation = cleanOcrText(String(explanation).trim());
    if (audioReadyScript !== undefined) block.audioReadyScript = cleanOcrText(String(audioReadyScript).trim());
    if (Array.isArray(stepByStepExplanation)) {
      block.stepByStepExplanation = stepByStepExplanation.map((s) => cleanOcrText(String(s).trim())).filter(Boolean);
    }
    if (teacherNotes !== undefined) block.teacherNotes = String(teacherNotes).trim().slice(0, 1000);
    if (comparisonTable && typeof comparisonTable === 'object') block.comparisonTable = comparisonTable;
    if (Array.isArray(structuredSections)) block.structuredSections = structuredSections;
    if (conciseSummary && typeof conciseSummary === 'object') block.conciseSummary = conciseSummary;

    if (!block.personalization?.scope?.length || !block.personalization?.context?.supportedCNVs?.length) {
      const pPack = buildBlockPersonalization({
        format: block.format || 'detailed_explanation',
        block: block.toObject ? block.toObject() : block,
        concepts: (block.linkedConceptIds || []).map((id) => ({ stableConceptId: id })),
        gradeRange: block.gradeRange || block.gradeOrLevel || 'all',
        language: block.language || 'en',
        prereqs: block.prerequisites || []
      });
      block.personalization = pPack.personalization;
      if (!block.supportedCnvs?.length) block.supportedCnvs = pPack.supportedCnvs;
    }

    const wantsPublish = action === 'approve_publish' || publicationState === 'published';
    let validationWarnings = [];
    if (wantsPublish) {
      const validation = validateLearningBlockForPublish(block.toObject ? block.toObject() : block);
      if (!validation.valid) {
        throw new AppError(`Block failed publish validation: ${validation.errors.join(' ')}`, 400, 'BLOCK_VALIDATION_FAILED');
      }
      validationWarnings = validation.warnings || [];
    }

    if (action === 'approve_publish') {
      block.reviewStatus = reviewStatus && ['verified', 'corrected'].includes(reviewStatus) ? reviewStatus : 'verified';
      block.publicationState = 'published';
      block.teacherApproved = true;
      block.approvedBy = req.auth.user._id;
      block.approvedAt = new Date();
    } else {
      if (reviewStatus && ['unreviewed', 'verified', 'corrected', 'rejected'].includes(reviewStatus)) {
        block.reviewStatus = reviewStatus;
      }
      if (publicationState && ['draft', 'approved', 'published', 'archived'].includes(publicationState)) {
        block.publicationState = publicationState;
        if (['approved', 'published'].includes(publicationState)) {
          block.teacherApproved = true;
          if (!block.approvedAt) {
            block.approvedBy = req.auth.user._id;
            block.approvedAt = new Date();
          }
        }
      }
    }

    await block.save();

    await logAudit({
      userId: req.auth.user._id,
      eventType: 'LEARNING_BLOCK_REVIEWED',
      actorRole: req.auth.activeRole,
      req,
      details: { documentId: String(doc._id), blockId, publicationState: block.publicationState, reviewStatus: block.reviewStatus }
    });

    return sendSuccess(res, 200, { block, validationWarnings }, 'Learning block updated.');
  } catch (err) {
    next(err);
  }
}

async function approveDocumentLearningBlocks(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId, { requireManage: true });
    const { subtopicId = null, blockIds = null } = req.body || {};
    const filter = {
      documentId: doc._id,
      reviewStatus: { $ne: 'rejected' },
      publicationState: { $ne: 'archived' }
    };
    if (subtopicId) filter.subtopicId = String(subtopicId);
    if (Array.isArray(blockIds) && blockIds.length > 0) filter.blockId = { $in: blockIds.map(String) };

    const candidates = await LearningBlock.find(filter);
    const validIds = [];
    const skippedInvalid = [];

    for (const candidate of candidates) {
      let candidateDirty = false;
      if (!(candidate.linkedConceptIds || []).length && candidate.subtopicId) {
        candidate.linkedConceptIds = [`concept_${candidate.subtopicId}`];
        if (!(candidate.linkedConceptNames || []).length && candidate.subtopic) {
          candidate.linkedConceptNames = [candidate.subtopic];
        }
        candidateDirty = true;
      }
      if (!candidate.personalization?.scope?.length || !candidate.personalization?.context?.supportedCNVs?.length || !(candidate.personalization?.context?.sourceConceptIds || []).length) {
        const pPack = buildBlockPersonalization({
          format: candidate.format || 'detailed_explanation',
          block: candidate.toObject ? candidate.toObject() : candidate,
          concepts: (candidate.linkedConceptIds || []).map((id) => ({ stableConceptId: id })),
          gradeRange: candidate.gradeRange || candidate.gradeOrLevel || 'all',
          language: candidate.language || 'en',
          prereqs: candidate.prerequisites || []
        });
        candidate.personalization = pPack.personalization;
        if (!candidate.supportedCnvs?.length) candidate.supportedCnvs = pPack.supportedCnvs;
        candidateDirty = true;
      }
      if (candidateDirty) await candidate.save();
      const check = validateLearningBlockForPublish(candidate.toObject ? candidate.toObject() : candidate);
      if (check.valid) {
        validIds.push(candidate._id);
      } else {
        skippedInvalid.push({
          blockId: candidate.blockId,
          title: candidate.title,
          errors: check.errors
        });
      }
    }

    if (candidates.length > 0 && validIds.length === 0) {
      throw new AppError(
        `No candidate blocks passed publish validation: ${skippedInvalid.map((s) => `${s.blockId}: ${s.errors.join(', ')}`).join(' | ')}`,
        400,
        'BLOCK_VALIDATION_FAILED'
      );
    }

    let modifiedCount = 0;
    if (validIds.length > 0) {
      const result = await LearningBlock.updateMany(
        { _id: { $in: validIds } },
        {
          $set: {
            reviewStatus: 'verified',
            publicationState: 'published',
            teacherApproved: true,
            approvedBy: req.auth.user._id,
            approvedAt: new Date()
          }
        }
      );
      modifiedCount = result.modifiedCount || 0;
    }

    return sendSuccess(res, 200, {
      modifiedCount,
      validatedCount: validIds.length,
      skippedCount: skippedInvalid.length,
      skippedInvalid,
      subtopicId: subtopicId || 'all'
    }, 'Validated learning blocks verified and published for students.');
  } catch (err) {
    next(err);
  }
}

async function regenerateDocumentLearningBlocks(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId, { requireManage: true });
    const template = await MasterLearningTemplate.findOne({ documentId: doc._id });
    if (!template) {
      throw new AppError('Master learning template not found for this document.', 404, 'TEMPLATE_NOT_READY');
    }

    const [kgNodes, kgEdges] = await Promise.all([
      KnowledgeGraphNode.find({ documentId: doc._id }).lean(),
      KnowledgeGraphEdge.find({ documentId: doc._id }).lean()
    ]);

    // Zero paid LLM calls unless explicitly requested with { useLlm: true }
    const fakeNoBudget = { remaining: () => 0 };
    const stats = await generateLearningBlocksFromTemplate(
      doc,
      template,
      req.body?.useLlm === true ? null : fakeNoBudget,
      { kgNodes, kgEdges }
    );

    return sendSuccess(res, 200, stats, `Regenerated ${stats.blockCount} structured learning block(s) with diagrams, comparison tables, and topic Mermaid graphs.`);
  } catch (err) {
    next(err);
  }
}

async function generateLearningBlockAudio(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId, { requireManage: true });
    const { blockId } = req.params;
    const block = await LearningBlock.findOne({ documentId: doc._id, blockId });
    if (!block) {
      throw new AppError('Learning block not found.', 404, 'BLOCK_NOT_FOUND');
    }

    const language = String(req.body?.language || block.language || 'en').trim() || 'en';
    const allowExternalApi = req.body?.allowExternalApi !== false;
    const result = await generateBlockAudioAsset(block.toObject ? block.toObject() : block, {
      language,
      allowExternalApi
    });

    block.audioAsset = result.audioAsset;
    if (Array.isArray(result.transcriptSegments) && result.transcriptSegments.length > 0) {
      block.audioTranscriptSegments = result.transcriptSegments;
    }
    await block.save();

    return sendSuccess(
      res,
      200,
      { block, audioAsset: block.audioAsset },
      block.audioAsset.status === 'ready'
        ? 'Audio lesson asset generated and cached cleanly.'
        : `Audio synthesis did not produce a ready asset (${block.audioAsset.status}); transcript fallback retained.`
    );
  } catch (err) {
    next(err);
  }
}

async function serveLearningBlockAudio(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const { blockId } = req.params;
    const block = await LearningBlock.findOne({ documentId: doc._id, blockId }).lean();
    if (!block) {
      throw new AppError('Learning block not found.', 404, 'BLOCK_NOT_FOUND');
    }
    const config = require('../config/env');
    if (block.audioAsset?.status !== 'ready' && config.nodeEnv !== 'test' && config.sarvam.isConfigured) {
      const fullBlock = await LearningBlock.findOne({ documentId: doc._id, blockId });
      if (fullBlock) {
        const audioRes = await generateBlockAudioAsset(fullBlock.toObject(), {
          language: fullBlock.language || 'en',
          allowExternalApi: true
        }).catch(() => null);
        if (audioRes?.audioAsset?.status === 'ready') {
          fullBlock.audioAsset = audioRes.audioAsset;
          if (audioRes.transcriptSegments?.length) fullBlock.audioTranscriptSegments = audioRes.transcriptSegments;
          await fullBlock.save().catch(() => {});
          block.audioAsset = audioRes.audioAsset;
        }
      }
    }
    if (block.audioAsset?.status !== 'ready' || !block.audioAsset?.storageFilename) {
      throw new AppError('Audio asset has not been generated yet for this block.', 404, 'AUDIO_NOT_READY');
    }
    const safePath = getSafeBlockAudioPath(block.audioAsset.storageFilename);
    if (!safePath) {
      throw new AppError('Invalid audio storage reference.', 404, 'AUDIO_NOT_FOUND');
    }
    try {
      await fs.access(safePath);
    } catch (_) {
      throw new AppError('Cached audio asset missing from disk.', 404, 'AUDIO_FILE_MISSING');
    }

    res.setHeader('Content-Type', block.audioAsset.mimeType || 'audio/wav');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.sendFile(safePath);
  } catch (err) {
    next(err);
  }
}

async function recordSubtopicEffectiveness(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const { subtopicId } = req.params;
    const outcome = await recordBlockEffectivenessAndAdapt({
      studentId: req.auth.user._id,
      documentId: doc._id,
      subtopicId,
      payload: req.body || {}
    });
    return sendSuccess(res, 200, outcome, 'Learning outcome recorded.');
  } catch (err) {
    next(err);
  }
}

async function updateStudentSubtopicProgress(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const { subtopicId } = req.params;
    const { action, blockId = null, lessonStatus = null, passed = null } = req.body || {};

    if (lessonStatus === 'completed' || passed === true || action === 'complete') {
      throw new AppError('Subtopic completion requires passing the mandatory subtopic quiz.', 400, 'QUIZ_REQUIRED_FOR_COMPLETION');
    }

    const template = await MasterLearningTemplate.findOne({ documentId: doc._id });
    if (!template) {
      throw new AppError('Template not found for document.', 404, 'TEMPLATE_NOT_READY');
    }
    const subtopic = buildBackwardCompatibleSubtopics(doc, template).find((s) => s.subtopicId === subtopicId);
    if (!subtopic) {
      throw new AppError('Subtopic not found.', 404, 'SUBTOPIC_NOT_FOUND');
    }

    let plan = await PersonalizedLessonPlan.findOne({ studentId: req.auth.user._id, documentId: doc._id, subtopicId });
    if (!plan) {
      plan = new PersonalizedLessonPlan({
        studentId: req.auth.user._id,
        documentId: doc._id,
        subtopicId,
        lessonStatus: 'in_progress'
      });
    }

    if (action === 'switch_block' && blockId) {
      const targetBlk = await LearningBlock.findOne({ documentId: doc._id, subtopicId, blockId: String(blockId), publicationState: 'published' });
      if (!targetBlk) {
        throw new AppError('Requested published learning block not found.', 404, 'BLOCK_NOT_FOUND');
      }
      plan.activeBlockId = targetBlk.blockId;
      if (!(plan.viewedBlockIds || []).includes(targetBlk.blockId)) {
        plan.viewedBlockIds = [...(plan.viewedBlockIds || []), targetBlk.blockId];
      }
      if (plan.lessonStatus === 'not_started') plan.lessonStatus = 'in_progress';
    } else if (action === 'ready_for_quiz') {
      if (!plan.quizState?.passed) {
        plan.lessonStatus = 'quiz_ready';
      }
    }

    await plan.save();
    return sendSuccess(res, 200, {
      subtopicId,
      activeBlockId: plan.activeBlockId,
      lessonStatus: plan.lessonStatus,
      quizPassed: Boolean(plan.quizState?.passed)
    }, 'Subtopic lesson progress saved.');
  } catch (err) {
    next(err);
  }
}

async function getSubtopicQuiz(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const { subtopicId } = req.params;
    const template = await MasterLearningTemplate.findOne({ documentId: doc._id });
    if (!template) {
      throw new AppError('Template not found for document.', 404, 'TEMPLATE_NOT_READY');
    }
    const subtopic = buildBackwardCompatibleSubtopics(doc, template).find((s) => s.subtopicId === subtopicId);
    if (!subtopic) {
      throw new AppError('Subtopic not found.', 404, 'SUBTOPIC_NOT_FOUND');
    }
    const plainSub = subtopic.toObject ? subtopic.toObject() : { ...subtopic };
    const pStart = plainSub.pageStart || 1;
    const pEnd = plainSub.pageEnd || pStart;

    let concepts = (template.concepts || []).filter(
      (c) => c.primarySubtopicId === subtopicId || (c.subtopicIds || []).includes(subtopicId) || (plainSub.canonicalConceptIds || []).includes(c.stableConceptId || c.id)
    );
    if (concepts.length === 0) {
      concepts = (template.concepts || []).filter((c) => (c.pageStart >= pStart && c.pageStart <= pEnd));
    }

    const subBlocks = await LearningBlock.find({ documentId: doc._id, subtopicId, publicationState: 'published' }).lean();
    const rawItems = buildSubtopicQuizItems(template, plainSub, subBlocks, concepts);
    const plan = await PersonalizedLessonPlan.findOne({ studentId: req.auth.user._id, documentId: doc._id, subtopicId }).lean();

    const safeQuestions = rawItems.map((q) => ({
      questionIndex: q.questionIndex,
      questionText: q.questionText,
      questionType: q.questionType,
      options: q.options,
      hint: q.hint
    }));

    return sendSuccess(res, 200, {
      subtopicId,
      subtopicTitle: plainSub.title,
      passingThreshold: plan?.quizState?.passingThreshold || 60,
      passed: Boolean(plan?.quizState?.passed),
      bestScorePct: plan?.quizState?.bestScorePct || 0,
      attemptsCount: plan?.quizState?.attemptsCount || 0,
      questions: safeQuestions
    });
  } catch (err) {
    next(err);
  }
}

async function submitSubtopicQuizHandler(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const { subtopicId } = req.params;
    const template = await MasterLearningTemplate.findOne({ documentId: doc._id });
    if (!template) {
      throw new AppError('Template not found for document.', 404, 'TEMPLATE_NOT_READY');
    }
    const subtopic = buildBackwardCompatibleSubtopics(doc, template).find((s) => s.subtopicId === subtopicId);
    if (!subtopic) {
      throw new AppError('Subtopic not found.', 404, 'SUBTOPIC_NOT_FOUND');
    }
    const plainSub = subtopic.toObject ? subtopic.toObject() : { ...subtopic };
    const pStart = plainSub.pageStart || 1;
    const pEnd = plainSub.pageEnd || pStart;

    let concepts = (template.concepts || []).filter(
      (c) => c.primarySubtopicId === subtopicId || (c.subtopicIds || []).includes(subtopicId) || (plainSub.canonicalConceptIds || []).includes(c.stableConceptId || c.id)
    );
    if (concepts.length === 0) {
      concepts = (template.concepts || []).filter((c) => (c.pageStart >= pStart && c.pageStart <= pEnd));
    }

    const [subBlocks, cnvProfile] = await Promise.all([
      LearningBlock.find({ documentId: doc._id, subtopicId, publicationState: 'published' }).lean(),
      getStudentCNVProfile(req.auth.user._id)
    ]);

    const answers = Array.isArray(req.body?.answers) ? req.body.answers : [];
    const result = await submitSubtopicQuiz({
      studentId: req.auth.user._id,
      document: doc,
      template,
      subtopic: plainSub,
      subBlocks,
      concepts,
      answers,
      cnvProfile
    });

    return sendSuccess(res, 200, result, result.passed ? 'Subtopic quiz passed and progress updated.' : 'Review recommended explanation and retry quiz.');
  } catch (err) {
    next(err);
  }
}

async function askSubtopicAiTutor(req, res, next) {
  try {
    const doc = await authorizeDocumentAccess(req, req.params.documentId);
    const { subtopicId } = req.params;
    const template = await MasterLearningTemplate.findOne({ documentId: doc._id });
    if (!template) {
      throw new AppError('Template not found for document.', 404, 'TEMPLATE_NOT_READY');
    }
    const subtopic = buildBackwardCompatibleSubtopics(doc, template).find((s) => s.subtopicId === subtopicId);
    if (!subtopic) {
      throw new AppError('Subtopic not found.', 404, 'SUBTOPIC_NOT_FOUND');
    }

    const question = String(req.body?.question || '').trim().slice(0, 2000);
    if (!question) {
      throw new AppError('Question is required for AI Tutor.', 400, 'EMPTY_TUTOR_QUESTION');
    }

    const context = await buildTutorTurnContext({
      studentUserId: req.auth.user._id,
      documentId: String(doc._id),
      subtopicId,
      blockId: req.body?.blockId || null,
      conceptId: req.body?.conceptId || null,
      question,
      explicitLanguage: req.body?.language || 'auto'
    });

    const conversation = await createOrResumeConversation({
      studentContext: context.studentContext,
      documentId: String(doc._id),
      subtopicId,
      blockId: context.grounded.activeBlock?.blockId || null,
      blockFormat: context.grounded.activeBlock?.format || null,
      chapterTitle: context.grounded.targetDocument?.title || null,
      subtopicTitle: context.grounded.activeSubtopic?.title || null,
      subject: context.grounded.targetDocument?.subject || null,
      reuseLatestForSubtopic: true
    });

    const reply = await generateTutorReply({
      context,
      question,
      allowExternalApi: req.body?.allowExternalApi !== false
    });

    await recordTutorTurn({
      conversation,
      studentText: question,
      inputModality: 'text',
      tutorReply: reply,
      context
    });

    return sendSuccess(res, 200, {
      conversationId: conversation.conversationId,
      answer: reply.message,
      keySteps: reply.steps,
      cnvFocusUsed: context.cnvSummary.activeSupports.slice(0, 2).map((d) => `${d.name} (${d.score}/100)`),
      source: reply.fallback_used ? 'deterministic_cnv_tutor' : 'groq_qwen_tutor',
      reply
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  authorizeDocumentAccess,
  buildBackwardCompatibleSubtopics,
  uploadDocument,
  listAccessibleDocuments,
  getDocumentDetail,
  getDocumentStatus,
  getDocumentPages,
  getDocumentStructure,
  getDocumentGraph,
  getDocumentTemplate,
  getChapterWorkspace,
  getSubtopicWorkspace,
  getDocumentPedagogicalViews,
  getDocumentLearningBlocks,
  serveDiagramImage,
  getDocumentTopics,
  getDocumentChunks,
  reviewDocumentMappings,
  updateOrReviewLearningBlock,
  approveDocumentLearningBlocks,
  regenerateDocumentLearningBlocks,
  generateLearningBlockAudio,
  serveLearningBlockAudio,
  recordSubtopicEffectiveness,
  updateStudentSubtopicProgress,
  getSubtopicQuiz,
  submitSubtopicQuizHandler,
  askSubtopicAiTutor,
  retryDocumentProcessing,
  deleteDocument
};
