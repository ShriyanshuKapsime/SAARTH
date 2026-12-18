const mongoose = require('mongoose');
const KnowledgeGraphNode = require('../../models/KnowledgeGraphNode');
const LabAssignment = require('../../models/LabAssignment');
const LabSession = require('../../models/LabSession');
const { resolveStudentAcademicContext } = require('../tutor/tutorRetrievalService');
const { interpretCnvProfileForTutor } = require('../tutor/tutorPersonalizationService');
const { buildTutorTurnContext } = require('../tutor/tutorContextService');
const { LAB_EXPERIMENTS, getExperimentById } = require('./labExperimentDefinitions');
const { sanitizeBenchStateForClient } = require('./labSimulationService');

/**
 * Translates EF-CSE CNV profile into UI/pedagogical lab supports.
 * Never alters scientific precision, reduces syllabus rigor, or exposes raw CNV numeric scores.
 */
function buildCnvLabAdaptations(cnvProfile) {
  const cnvSummary = interpretCnvProfileForTutor(cnvProfile);
  const supportSet = new Set(cnvSummary.activeSupports.map((s) => s.dimensionKey));
  const accSet = new Set(cnvSummary.accessibilityPreferences || []);

  const flags = {
    stepRecapPinned: supportSet.has('workingMemory') || supportSet.has('executiveFunction'),
    glossaryTooltips: supportSet.has('languageComprehension'),
    visualTargetHighlight: supportSet.has('visualSpatialProcessing'),
    audioStepNarration: supportSet.has('readingAndDecoding') || supportSet.has('phonologicalProcessing') || accSet.has('benefited_from_audio_narration'),
    focusedCalmBench: supportSet.has('attentionRegulation'),
    numericalFormulaScaffolds: supportSet.has('numericalProcessing'),
    orderedActionChecklist: supportSet.has('executiveFunction'),
    untimedUnlimitedTrials: true, // Always untimed in SAARTH Digital Lab
    comfortableText: accSet.has('preferred_larger_text_during_tasks') || supportSet.has('sensoryAndAccessSupport'),
    highContrast: accSet.has('preferred_high_contrast_during_tasks')
  };

  const activeGuidanceNotes = [];
  if (flags.stepRecapPinned) activeGuidanceNotes.push('Current & previous lab steps stay pinned for memory clarity.');
  if (flags.visualTargetHighlight) activeGuidanceNotes.push('Interactive terminal and reagent positions highlight directly on the bench.');
  if (flags.numericalFormulaScaffolds) activeGuidanceNotes.push('Formula structure and units are displayed clearly during analysis.');
  if (flags.audioStepNarration) activeGuidanceNotes.push('Spoken step instructions are ready via Sarvam Voice.');

  return {
    assessmentCompleted: cnvSummary.available,
    preferredLanguage: cnvSummary.languageContext?.preferredLanguage || 'en',
    flags,
    activeGuidanceNotes
  };
}

/**
 * Finds genuine KnowledgeGraphNode links inside student's accessible documents for an experiment.
 * Never invents concept IDs or syllabus mappings when none exist.
 */
async function findGenuineKgLinksForExperiment(exp, accessibleDocIds) {
  if (!accessibleDocIds.length) return [];
  const docObjIds = accessibleDocIds.filter((id) => mongoose.Types.ObjectId.isValid(id)).map((id) => new mongoose.Types.ObjectId(id));
  if (!docObjIds.length) return [];

  const nodes = await KnowledgeGraphNode.find({
    $or: [{ primaryDocumentId: { $in: docObjIds } }, { 'sources.documentId': { $in: docObjIds } }],
    nodeType: { $in: ['CONCEPT', 'SUBCONCEPT', 'FORMULA', 'EXPERIMENT'] }
  })
    .select('stableId label nodeType primaryDocumentId primarySubtopicId sources')
    .limit(120)
    .lean();

  const terms = (exp.kgSearchTerms || []).map((t) => t.toLowerCase());
  const matched = [];
  const seen = new Set();
  for (const n of nodes) {
    const lbl = `${n.label || ''}`.toLowerCase();
    if (terms.some((t) => lbl.includes(t)) && !seen.has(n.stableId)) {
      seen.add(n.stableId);
      matched.push({
        conceptId: n.stableId,
        label: n.label,
        nodeType: n.nodeType,
        documentId: String(n.primaryDocumentId),
        subtopicId: n.primarySubtopicId || null
      });
    }
  }
  return matched.slice(0, 8);
}

/**
 * Discovers Digital Lab catalog filtered strictly by student's grade, enrolled classes,
 * teacher assignments, uploaded chapters, and authentic Knowledge Graph links.
 */
async function getStudentLabCatalog(studentUserId, filters = {}) {
  const studentContext = await resolveStudentAcademicContext(studentUserId);
  const numericGrade = studentContext.numericGrade || 9;
  const studentSubjectsLower = studentContext.subjects.map((s) => s.toLowerCase());

  const [assignments, sessions] = await Promise.all([
    studentContext.enrolledClassIds.length
      ? LabAssignment.find({ classId: { $in: studentContext.enrolledClassIds }, status: 'active' }).lean()
      : [],
    LabSession.find({ studentId: studentUserId })
      .select('sessionId experimentId currentStage status assessmentState.passed assessmentState.bestScorePct updatedAt')
      .sort({ updatedAt: -1 })
      .lean()
  ]);

  const assignByExp = new Map(assignments.map((a) => [a.experimentId, a]));
  const sessionByExp = new Map();
  for (const s of sessions) {
    if (!sessionByExp.has(s.experimentId)) sessionByExp.set(s.experimentId, s);
  }

  const catalogItems = [];
  for (const exp of LAB_EXPERIMENTS) {
    if (filters.subject && exp.subject !== String(filters.subject).toLowerCase()) continue;

    // Strict grade boundary eligibility check
    const gradeEligible = numericGrade >= exp.minGrade && numericGrade <= exp.maxGrade;
    if (!gradeEligible) continue;

    const teacherAssignment = assignByExp.get(exp.experimentId) || null;
    const kgMatches = await findGenuineKgLinksForExperiment(exp, studentContext.accessibleDocumentIds);
    const subjectMatched = studentSubjectsLower.some((sub) =>
      exp.subjectAliases.some((alias) => sub.includes(alias) || alias.includes(sub))
    );

    let syllabusStatus = 'requires_teacher_config';
    if (teacherAssignment) syllabusStatus = 'teacher_assigned';
    else if (kgMatches.length > 0) syllabusStatus = 'syllabus_kg_linked';
    else if (subjectMatched) syllabusStatus = 'subject_aligned';

    // Link real chapter if KG matched or subject matches an uploaded doc
    const matchedDoc = kgMatches[0]
      ? studentContext.chapters.find((c) => c.documentId === kgMatches[0].documentId)
      : studentContext.chapters.find((c) => exp.subjectAliases.some((a) => String(c.subject || '').toLowerCase().includes(a)));

    const latestSess = sessionByExp.get(exp.experimentId) || null;
    const item = {
      experimentId: exp.experimentId,
      subject: exp.subject,
      title: exp.title,
      chapterTopic: exp.chapterTopic,
      linkedChapterTitle: matchedDoc?.title || null,
      linkedDocumentId: matchedDoc?.documentId || null,
      gradeRange: `Classes ${exp.minGrade}–${exp.maxGrade}`,
      difficulty: exp.difficulty,
      estimatedMinutes: exp.estimatedMinutes,
      objective: exp.objective,
      apparatusSummary: exp.apparatus.map((a) => a.name),
      linkedKgConcepts: kgMatches,
      prerequisiteTopics: exp.prerequisiteTopicHints,
      teacherAssigned: Boolean(teacherAssignment),
      teacherInstructions: teacherAssignment?.instructions || null,
      syllabusStatus,
      requiresTeacherConfiguration: syllabusStatus === 'requires_teacher_config',
      progress: latestSess ? {
        sessionId: latestSess.sessionId,
        currentStage: latestSess.currentStage,
        status: latestSess.status,
        passed: Boolean(latestSess.assessmentState?.passed),
        bestScorePct: latestSess.assessmentState?.bestScorePct || 0
      } : null
    };

    if (filters.assignedOnly && !item.teacherAssigned) continue;
    if (filters.completedOnly && item.progress?.status !== 'completed') continue;
    if (filters.search) {
      const needle = String(filters.search).toLowerCase();
      const hay = `${item.title} ${item.chapterTopic} ${item.linkedChapterTitle || ''} ${item.subject}`.toLowerCase();
      if (!hay.includes(needle)) continue;
    }

    catalogItems.push(item);
  }

  return {
    student: {
      fullName: studentContext.fullName,
      gradeOrLevel: studentContext.gradeOrLevel,
      boardOrCurriculum: studentContext.boardOrCurriculum,
      subjects: studentContext.subjects,
      preferredLanguage: studentContext.preferredLanguage
    },
    cnvAdaptations: buildCnvLabAdaptations(studentContext.cnvProfile),
    experiments: catalogItems
  };
}

/**
 * Constructs full contextual experiment payload for the integrated AI Tutor.
 * Gives the tutor live apparatus, current stage, faults, and recorded observations
 * without leaking unseen answer keys or automatically performing actions.
 */
async function buildLabAiTutorContext({ studentUserId, session, question, explicitLanguage = 'auto' }) {
  const exp = getExperimentById(session.experimentId);
  const studentContext = await resolveStudentAcademicContext(studentUserId);
  const linkedDoc = exp ? (await findGenuineKgLinksForExperiment(exp, studentContext.accessibleDocumentIds))[0]?.documentId : null;

  const baseCtx = await buildTutorTurnContext({
    studentUserId,
    documentId: linkedDoc || null,
    question,
    explicitLanguage
  });

  const safeBench = sanitizeBenchStateForClient(session.experimentId, session.benchState, false);
  const recentFaults = (session.actionHistory || []).filter((a) => a.isError).slice(-3).map((a) => a.feedback);

  const isGuidedReflectionStage = ['calculations', 'conclusion', 'assessment'].includes(session.currentStage);
  const socraticHint = isGuidedReflectionStage
    ? `Student is currently on Stage "${session.currentStage}". NEVER write out their Result/Conclusion summary, never give exact numerical answers for Stage 5 calculations, and never answer Stage 7 quiz questions for them! Instead, point them to patterns in their recorded trials (e.g., ask how the dependent reading changed as they varied the input) so the student formulates the answer themselves.`
    : 'Guide the student on WHY connections, formulas, or color changes happen using their observations and warnings. Never auto-fill measurements or reveal secret targets.';

  const labSnippet = {
    experiment_title: exp?.title || session.experimentId,
    subject: session.subject,
    objective: exp?.objective || '',
    scientific_principle: exp?.principle || '',
    current_stage: session.currentStage,
    apparatus_identified: session.identifiedApparatus || [],
    current_bench_state: safeBench,
    recent_bench_warnings: recentFaults,
    recorded_trials_count: (session.trials || []).length,
    recorded_trials: (session.trials || []).slice(-5),
    tutor_pedagogy_constraint: socraticHint
  };

  baseCtx.grounded.isLabContext = true;
  baseCtx.grounded.socraticPromptHint = socraticHint;

  baseCtx.grounded.activeSubtopic = {
    subtopicId: session.experimentId,
    title: `${exp?.title || session.experimentId} (Digital Lab — Stage: ${session.currentStage})`,
    overview: `${exp?.objective || ''} Principle: ${exp?.principle || ''}`,
    learningObjectives: [exp?.objective || ''],
    terminology: (exp?.apparatus || []).map((a) => ({ term: a.name, definition: a.purpose })),
    pageStart: 1,
    pageEnd: 1
  };
  baseCtx.grounded.relevantExamples = [
    ...(baseCtx.grounded.relevantExamples || []),
    {
      title: `Current Live Lab Context (${session.currentStage})`,
      problemStatement: JSON.stringify(labSnippet).slice(0, 1200),
      steps: [],
      finalAnswer: ''
    }
  ];

  return {
    tutorContext: baseCtx,
    labSnippet
  };
}

module.exports = {
  buildCnvLabAdaptations,
  findGenuineKgLinksForExperiment,
  getStudentLabCatalog,
  buildLabAiTutorContext
};
