const crypto = require('crypto');
const fs = require('fs/promises');
const EducationalDocument = require('../../models/EducationalDocument');
const MasterLearningTemplate = require('../../models/MasterLearningTemplate');
const KnowledgeGraphNode = require('../../models/KnowledgeGraphNode');
const KnowledgeGraphEdge = require('../../models/KnowledgeGraphEdge');
const LearningBlock = require('../../models/LearningBlock');
const PersonalizedLessonPlan = require('../../models/PersonalizedLessonPlan');
const LabSession = require('../../models/LabSession');
const SkillProgress = require('../../models/SkillProgress');
const SkillCodeProject = require('../../models/SkillCodeProject');
const { buildPedagogicalViews } = require('../ingestion/pedagogicalViewsService');
const { getStudentCNVProfile } = require('../personalization/cnvContentAdapterService');
const {
  selectAndAdaptSubtopicBlocks,
  buildSubtopicQuizItems,
  computeChapterProgress
} = require('../personalization/adaptiveBlockSelectorService');
const { LAB_EXPERIMENTS, getExperimentById } = require('../lab/labExperimentDefinitions');
const { getStudentLabCatalog } = require('../lab/labContextService');
const { buildClientSessionView } = require('../lab/labProgressService');
const { CODING_PATHS, FINANCE_MODULES, CODING_EXERCISES, WEB_CODING_PROJECTS, DEV_SETUP_MODULE } = require('../skill/skillCatalogDefinitions');
const { authorizeDocumentAccess, buildBackwardCompatibleSubtopics } = require('../../controllers/documentController');
const { AppError } = require('../../utils/errors');

function sha256String(str) {
  return crypto.createHash('sha256').update(String(str || ''), 'utf8').digest('hex');
}

function buildChapterContentVersion(doc, template, blocks = []) {
  const docTs = doc?.updatedAt ? new Date(doc.updatedAt).getTime() : 0;
  const tplTs = template?.updatedAt ? new Date(template.updatedAt).getTime() : 0;
  const blkSig = blocks
    .map((b) => `${b.blockId}:${b.updatedAt ? new Date(b.updatedAt).getTime() : 0}`)
    .sort()
    .join('|');
  const raw = `${doc?._id}:${docTs}:${tplTs}:${blocks.length}:${blkSig}`;
  return `ch_v_${sha256String(raw).slice(0, 12)}`;
}

/**
 * Exports a complete, self-contained, integrity-hashed Chapter Learning Package
 * for Device Offline (Level 1) or School Hub (Level 2) consumption.
 */
async function buildChapterOfflinePackage({ req, documentId, subtopicIdFilter = null }) {
  const doc = await authorizeDocumentAccess(req, documentId);
  if (doc.processingStatus !== 'completed') {
    throw new AppError('Chapter processing is not complete yet and cannot be packaged for offline use.', 400, 'CHAPTER_NOT_READY');
  }

  const template = await MasterLearningTemplate.findOne({ documentId: doc._id });
  if (!template) {
    throw new AppError('Master learning template not found for this chapter.', 404, 'TEMPLATE_NOT_READY');
  }

  const isStudent = req.auth.activeRole === 'student';
  const [nodes, edges, allPublishedBlocks, cnvProfile] = await Promise.all([
    KnowledgeGraphNode.find({ 'sources.documentId': doc._id }).sort({ nodeType: 1, label: 1 }).lean(),
    KnowledgeGraphEdge.find({ documentId: doc._id })
      .populate('fromNodeId', 'label nodeType stableId')
      .populate('toNodeId', 'label nodeType stableId')
      .lean(),
    LearningBlock.find({ documentId: doc._id, publicationState: 'published' }).lean(),
    isStudent ? getStudentCNVProfile(req.auth.user._id) : null
  ]);

  let subtopics = buildBackwardCompatibleSubtopics(doc, template).map((s) => (s.toObject ? s.toObject() : { ...s }));
  if (subtopicIdFilter) {
    subtopics = subtopics.filter((s) => s.subtopicId === subtopicIdFilter);
    if (!subtopics.length) {
      throw new AppError('Requested subtopic not found in chapter.', 404, 'SUBTOPIC_NOT_FOUND');
    }
  }

  const existingPlans = isStudent
    ? await PersonalizedLessonPlan.find({ studentId: req.auth.user._id, documentId: doc._id }).lean()
    : [];
  const planMap = new Map(existingPlans.map((p) => [p.subtopicId, p]));

  const packagedSubtopics = [];
  for (const sub of subtopics) {
    const subBlocks = allPublishedBlocks.filter((b) => b.subtopicId === sub.subtopicId);
    const pStart = sub.pageStart || 1;
    const pEnd = sub.pageEnd || pStart;
    let concepts = (template.concepts || []).filter(
      (c) => c.primarySubtopicId === sub.subtopicId || (c.subtopicIds || []).includes(sub.subtopicId) || (sub.canonicalConceptIds || []).includes(c.stableConceptId || c.id)
    );
    if (!concepts.length) {
      concepts = (template.concepts || []).filter((c) => c.pageStart >= pStart && c.pageStart <= pEnd);
    }

    let adaptedResult = null;
    if (isStudent && subBlocks.length > 0) {
      adaptedResult = await selectAndAdaptSubtopicBlocks({
        studentId: req.auth.user._id,
        document: doc,
        template,
        subtopic: sub,
        subBlocks,
        concepts,
        cnvProfile,
        requestedBlockId: planMap.get(sub.subtopicId)?.activeBlockId || null
      }).catch(() => null);
    }

    const quizItems = buildSubtopicQuizItems(template, sub, subBlocks, concepts);
    const plan = planMap.get(sub.subtopicId) || null;
    const primaryBlock = adaptedResult?.selectedBlocks?.[0] || subBlocks[0] || null;
    const pedagogicalViews = buildPedagogicalViews(nodes, edges, template, { subtopicId: sub.subtopicId });

    // Strip excessive binary audio buffers cleanly — attach download URLs only for ready cached assets
    const sanitizedBlocks = subBlocks.map((blk) => ({
      blockId: blk.blockId,
      subtopicId: blk.subtopicId,
      format: blk.format,
      title: blk.title,
      learningObjective: blk.learningObjective || '',
      summary: blk.summary || '',
      explanation: blk.explanation || '',
      keyTakeaways: blk.keyTakeaways || [],
      comparisonTable: blk.comparisonTable || null,
      diagramSpec: blk.diagramSpec || null,
      mermaidGraph: blk.mermaidGraph || '',
      workedExamples: blk.workedExamples || [],
      formulas: blk.formulas || [],
      storyNarrative: blk.storyNarrative || '',
      guidedPractice: blk.guidedPractice || [],
      audioReadyScript: blk.audioReadyScript || '',
      audioTranscriptSegments: blk.audioTranscriptSegments || [],
      audioAsset: blk.audioAsset?.status === 'ready'
        ? {
            status: 'ready',
            mimeType: blk.audioAsset.mimeType || 'audio/wav',
            audioUrl: `/api/documents/${doc._id}/learning-blocks/${encodeURIComponent(blk.blockId)}/audio`
          }
        : { status: blk.audioAsset?.status || 'unavailable' },
      conceptIds: blk.conceptIds || [],
      pageStart: blk.pageStart || sub.pageStart || 1,
      pageEnd: blk.pageEnd || sub.pageEnd || 1
    }));

    packagedSubtopics.push({
      subtopicId: sub.subtopicId,
      sectionCode: sub.sectionCode || '',
      title: sub.title,
      overview: sub.overview || '',
      pageStart: sub.pageStart || 1,
      pageEnd: sub.pageEnd || 1,
      learningObjectives: sub.learningObjectives || [],
      primaryBlockId: primaryBlock?.blockId || null,
      primaryFormat: primaryBlock?.format || null,
      cnvPersonalization: adaptedResult?.cnvPersonalization || plan?.cnvPersonalization || null,
      blocks: sanitizedBlocks,
      pedagogicalViews,
      concepts: concepts.map((c) => ({
        conceptId: c.stableConceptId || c.id,
        title: c.title,
        summary: c.summary || c.explanation || '',
        definitions: c.definitions || [],
        examples: c.examples || []
      })),
      formulas: (template.formulas || []).filter((f) => !f.subtopicId || f.subtopicId === sub.subtopicId),
      workedExamples: (template.workedExamples || []).filter((w) => !w.subtopicId || w.subtopicId === sub.subtopicId),
      quizDefinition: {
        subtopicId: sub.subtopicId,
        subtopicTitle: sub.title,
        passingThreshold: plan?.quizState?.passingThreshold || 60,
        questions: quizItems.map((q) => ({
          questionIndex: q.questionIndex,
          questionText: q.questionText,
          questionType: q.questionType || 'mcq',
          options: q.options || [],
          correctOption: q.correctOption,
          hint: q.hint || '',
          explanation: q.explanation || ''
        }))
      },
      progressSnapshot: plan ? {
        activeBlockId: plan.activeBlockId,
        viewedBlockIds: plan.viewedBlockIds || [],
        lessonStatus: plan.lessonStatus,
        quizState: {
          passed: Boolean(plan.quizState?.passed),
          bestScorePct: plan.quizState?.bestScorePct || 0,
          attemptsCount: plan.quizState?.attemptsCount || 0
        }
      } : {
        activeBlockId: primaryBlock?.blockId || null,
        viewedBlockIds: [],
        lessonStatus: 'not_started',
        quizState: { passed: false, bestScorePct: 0, attemptsCount: 0 }
      }
    });
  }

  const chapterProgress = isStudent
    ? await computeChapterProgress(req.auth.user._id, doc._id, template).catch(() => null)
    : null;

  const contentVersion = buildChapterContentVersion(doc, template, allPublishedBlocks);
  const packageId = `pkg_ch_${doc._id}${subtopicIdFilter ? `_${subtopicIdFilter}` : ''}`;

  const corePayload = {
    packageId,
    packageType: 'chapter',
    contentId: String(doc._id),
    subtopicScope: subtopicIdFilter || 'all',
    contentVersion,
    ownerUserId: String(req.auth.user._id),
    title: template.chapters?.[0]?.title || doc.title,
    subject: doc.educationalMetadata?.subject || 'General',
    gradeOrLevel: doc.educationalMetadata?.gradeOrLevel || '',
    curriculumOrSyllabus: doc.educationalMetadata?.curriculumOrSyllabus || '',
    language: doc.educationalMetadata?.language || 'en',
    subtopics: packagedSubtopics,
    chapterProgress,
    knowledgeGraph: {
      nodeCount: nodes.length,
      edgeCount: edges.length,
      nodes: nodes.slice(0, 120).map((n) => ({
        stableId: n.stableId,
        label: n.label,
        nodeType: n.nodeType,
        description: n.description || '',
        primarySubtopicId: n.primarySubtopicId || null
      })),
      edges: edges.slice(0, 180).map((e) => ({
        relationType: e.relationType,
        fromStableId: e.fromNodeId?.stableId || null,
        fromLabel: e.fromNodeId?.label || '',
        toStableId: e.toNodeId?.stableId || null,
        toLabel: e.toNodeId?.label || '',
        explanation: e.explanation || ''
      })),
      pedagogicalViews: buildPedagogicalViews(nodes, edges, template)
    },
    downloadedAt: new Date().toISOString()
  };

  const serialized = JSON.stringify(corePayload);
  return {
    ...corePayload,
    byteSize: Buffer.byteLength(serialized, 'utf8'),
    integritySha256: sha256String(serialized)
  };
}

/**
 * Exports a downloadable Digital Laboratory experiment package including apparatus,
 * simulation parameters, formulas, and student progress snapshot.
 */
async function buildDigitalLabOfflinePackage({ user, experimentId }) {
  const exp = getExperimentById(experimentId);
  if (!exp) {
    throw new AppError('Experiment not found.', 404, 'EXPERIMENT_NOT_FOUND');
  }
  const latestSession = await LabSession.findOne({ studentId: user._id, experimentId })
    .sort({ updatedAt: -1 })
    .lean();

  const contentVersion = `lab_v_${sha256String(JSON.stringify({ id: exp.experimentId, q: (exp.assessmentQuestions || []).length, p: exp.principle })).slice(0, 10)}`;
  const corePayload = {
    packageId: `pkg_lab_${exp.experimentId}`,
    packageType: 'digital_lab',
    contentId: exp.experimentId,
    contentVersion,
    ownerUserId: String(user._id),
    title: exp.title,
    subject: exp.subject,
    gradeOrLevel: exp.gradeRange || '',
    experiment: {
      experimentId: exp.experimentId,
      subject: exp.subject,
      title: exp.title,
      chapterTopic: exp.chapterTopic,
      gradeRange: exp.gradeRange,
      estimatedMinutes: exp.estimatedMinutes,
      difficulty: exp.difficulty,
      objective: exp.objective,
      principle: exp.principle,
      safetyPrecautions: exp.safetyPrecautions || [],
      apparatus: exp.apparatus || [],
      procedureSteps: exp.procedureSteps || [],
      minTrials: exp.minTrials || 3,
      observationSchema: exp.observationSchema,
      calculationSpec: exp.calculationSpec,
      assessmentQuestions: exp.assessmentQuestions || []
    },
    sessionSnapshot: latestSession ? buildClientSessionView(latestSession, exp) : null,
    downloadedAt: new Date().toISOString()
  };
  const serialized = JSON.stringify(corePayload);
  return {
    ...corePayload,
    byteSize: Buffer.byteLength(serialized, 'utf8'),
    integritySha256: sha256String(serialized)
  };
}

/**
 * Exports Coding Paths (with HTML/CSS/JS offline sandbox note) & Finance Studio
 * deterministic curriculum + user progress snapshot.
 */
async function buildSkillLabOfflinePackage({ user }) {
  const [progressList, projects] = await Promise.all([
    SkillProgress.find({ studentId: user._id }).lean(),
    SkillCodeProject.find({ studentId: user._id }).sort({ updatedAt: -1 }).limit(15).lean()
  ]);

  const versionSeed = `skill_v_${CODING_PATHS.length}_${FINANCE_MODULES.length}_${Object.keys(CODING_EXERCISES).length}`;
  const corePayload = {
    packageId: 'pkg_skill_lab_core',
    packageType: 'skill_lab',
    contentId: 'skill_lab_core',
    contentVersion: `skill_v_${sha256String(versionSeed).slice(0, 10)}`,
    ownerUserId: String(user._id),
    title: 'SAARTH Skill Lab (Coding & Finance Offline Pack)',
    subject: 'Skill Lab',
    gradeOrLevel: 'All Grades',
    codingPaths: CODING_PATHS,
    codingExercises: CODING_EXERCISES,
    webProjects: WEB_CODING_PROJECTS,
    devSetupModule: DEV_SETUP_MODULE,
    financeModules: FINANCE_MODULES,
    savedProjects: projects.map((p) => ({
      projectId: p.projectId,
      title: p.title,
      language: p.language,
      files: p.files || [],
      updatedAt: p.updatedAt
    })),
    progress: progressList,
    downloadedAt: new Date().toISOString()
  };
  const serialized = JSON.stringify(corePayload);
  return {
    ...corePayload,
    byteSize: Buffer.byteLength(serialized, 'utf8'),
    integritySha256: sha256String(serialized)
  };
}

/**
 * Lists downloadable offline packages & checks whether updates exist vs client versions.
 */
async function listDownloadablePackagesForUser({ req, knownVersions = {} }) {
  const userId = req.auth.user._id;
  const activeRole = req.auth.activeRole;
  const packages = [];

  // Chapters accessible to user (reusing class/owner query logic)
  const docQuery = { publicationStatus: 'published', processingStatus: 'completed' };
  if (activeRole === 'student') {
    const StudentClassEnrolment = require('../../models/StudentClassEnrolment');
    const enrolments = await StudentClassEnrolment.find({ studentId: userId, status: 'active' }).select('classId').lean();
    const classIds = enrolments.map((e) => e.classId);
    docQuery.$or = [
      { scope: 'private', ownerUserId: userId },
      { scope: 'class', targetClassIds: { $in: classIds } }
    ];
  } else if (activeRole === 'teacher') {
    docQuery.$or = [{ uploadedBy: userId }, { ownerUserId: userId }];
  }

  const docs = activeRole === 'parent'
    ? []
    : await EducationalDocument.find(docQuery).select('title educationalMetadata updatedAt').sort({ updatedAt: -1 }).limit(30).lean();

  if (docs.length) {
    const docIds = docs.map((d) => d._id);
    const [templates, blocks] = await Promise.all([
      MasterLearningTemplate.find({ documentId: { $in: docIds } }).select('documentId chapters subtopics updatedAt').lean(),
      LearningBlock.find({ documentId: { $in: docIds }, publicationState: 'published' }).select('documentId blockId updatedAt').lean()
    ]);

    for (const d of docs) {
      const tpl = templates.find((t) => String(t.documentId) === String(d._id));
      if (!tpl) continue;
      const dBlocks = blocks.filter((b) => String(b.documentId) === String(d._id));
      const pkgId = `pkg_ch_${d._id}`;
      const contentVersion = buildChapterContentVersion(d, tpl, dBlocks);
      const clientVer = knownVersions[pkgId] || null;
      packages.push({
        packageId: pkgId,
        packageType: 'chapter',
        contentId: String(d._id),
        title: tpl.chapters?.[0]?.title || d.title,
        subject: d.educationalMetadata?.subject || 'General',
        gradeOrLevel: d.educationalMetadata?.gradeOrLevel || '',
        subtopicCount: (tpl.subtopics || []).length,
        blockCount: dBlocks.length,
        contentVersion,
        updateAvailable: Boolean(clientVer && clientVer !== contentVersion),
        downloadUrl: `/api/offline/packages/chapter/${d._id}`
      });
    }
  }

  if (activeRole === 'student') {
    const labCat = await getStudentLabCatalog(userId, {}).catch(() => ({ experiments: LAB_EXPERIMENTS }));
    for (const exp of (labCat.experiments || LAB_EXPERIMENTS)) {
      const pkgId = `pkg_lab_${exp.experimentId}`;
      const contentVersion = `lab_v_${sha256String(JSON.stringify({ id: exp.experimentId, q: (exp.assessmentQuestions || []).length, p: exp.principle })).slice(0, 10)}`;
      const clientVer = knownVersions[pkgId] || null;
      packages.push({
        packageId: pkgId,
        packageType: 'digital_lab',
        contentId: exp.experimentId,
        title: exp.title,
        subject: exp.subject,
        gradeOrLevel: exp.gradeRange || '',
        contentVersion,
        updateAvailable: Boolean(clientVer && clientVer !== contentVersion),
        downloadUrl: `/api/offline/packages/lab/${encodeURIComponent(exp.experimentId)}`
      });
    }

    const skillVer = `skill_v_${sha256String(`skill_v_${CODING_PATHS.length}_${FINANCE_MODULES.length}_${Object.keys(CODING_EXERCISES).length}`).slice(0, 10)}`;
    const skillClientVer = knownVersions.pkg_skill_lab_core || null;
    packages.push({
      packageId: 'pkg_skill_lab_core',
      packageType: 'skill_lab',
      contentId: 'skill_lab_core',
      title: 'Coding & Finance Skill Lab Pack',
      subject: 'Coding & Finance',
      gradeOrLevel: 'All Grades',
      contentVersion: skillVer,
      updateAvailable: Boolean(skillClientVer && skillClientVer !== skillVer),
      downloadUrl: '/api/offline/packages/skill-lab'
    });
  }

  return packages;
}

module.exports = {
  buildChapterContentVersion,
  buildChapterOfflinePackage,
  buildDigitalLabOfflinePackage,
  buildSkillLabOfflinePackage,
  listDownloadablePackagesForUser
};
