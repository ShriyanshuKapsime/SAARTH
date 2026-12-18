const crypto = require('crypto');
const mongoose = require('mongoose');
const LabSession = require('../../models/LabSession');
const { LAB_STAGES } = require('../../models/LabSession');
const LabAssignment = require('../../models/LabAssignment');
const TeacherClassAssignment = require('../../models/TeacherClassAssignment');
const StudentClassEnrolment = require('../../models/StudentClassEnrolment');
const UserProfile = require('../../models/UserProfile');
const TutorLearningEvent = require('../../models/TutorLearningEvent');
const { AppError } = require('../../utils/errors');
const { getExperimentById } = require('./labExperimentDefinitions');
const {
  createInitialBenchState,
  sanitizeBenchStateForClient,
  executeBenchAction,
  buildValidatedTrial,
  verifyStudentCalculation
} = require('./labSimulationService');
const { buildCnvLabAdaptations, findGenuineKgLinksForExperiment } = require('./labContextService');
const { resolveStudentAcademicContext } = require('../tutor/tutorRetrievalService');

function makeLabSessionId() {
  return `lab_${crypto.randomBytes(6).toString('hex')}`;
}

function markStageComplete(session, stageName) {
  if (!session.completedStages.includes(stageName)) {
    session.completedStages.push(stageName);
  }
}

function deterministicShuffleOptions(options = [], seedStr = '') {
  const arr = [...(options || [])];
  for (let i = arr.length - 1; i > 0; i--) {
    const h = crypto.createHash('sha1').update(`${seedStr}:${i}`).digest();
    const j = h[0] % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function buildClientSessionView(session, exp, cnvAdaptations = null) {
  const revealTargets = session.status === 'completed' || session.assessmentState?.passed;
  return {
    sessionId: session.sessionId,
    experimentId: session.experimentId,
    subject: session.subject,
    gradeOrLevel: session.gradeOrLevel,
    currentStage: session.currentStage,
    completedStages: session.completedStages || [],
    stageOrder: LAB_STAGES,
    identifiedApparatus: session.identifiedApparatus || [],
    benchState: sanitizeBenchStateForClient(session.experimentId, session.benchState, revealTargets),
    actionHistory: (session.actionHistory || []).slice(-10),
    trials: session.trials || [],
    calculationWork: session.calculationWork || {},
    conclusion: session.conclusion || {},
    assessmentState: {
      passingThreshold: session.assessmentState?.passingThreshold ?? 60,
      attemptsCount: session.assessmentState?.attemptsCount ?? 0,
      bestScorePct: session.assessmentState?.bestScorePct ?? 0,
      passed: Boolean(session.assessmentState?.passed),
      completedAt: session.assessmentState?.completedAt || null,
      lastAnswers: session.assessmentState?.lastAnswers || []
    },
    linkedConceptIds: session.linkedConceptIds || [],
    report: session.report || null,
    status: session.status,
    experiment: exp ? {
      experimentId: exp.experimentId,
      subject: exp.subject,
      title: exp.title,
      chapterTopic: exp.chapterTopic,
      objective: exp.objective,
      principle: exp.principle,
      safetyPrecautions: exp.safetyPrecautions,
      apparatus: exp.apparatus,
      procedureSteps: exp.procedureSteps,
      minTrials: exp.minTrials,
      observationSchema: exp.observationSchema,
      calculationSpec: exp.calculationSpec,
      assessmentQuestions: (exp.assessmentQuestions || []).map((q) => ({
        questionId: q.questionId,
        category: q.category,
        questionText: q.questionText,
        options: deterministicShuffleOptions(q.options, `${session.sessionId}:${q.questionId}`)
      }))
    } : null,
    cnvAdaptations
  };
}

async function getOwnedLabSession(studentUserId, sessionId) {
  const session = await LabSession.findOne({ sessionId });
  if (!session) {
    throw new AppError('Lab session not found.', 404, 'LAB_SESSION_NOT_FOUND');
  }
  if (String(session.studentId) !== String(studentUserId)) {
    throw new AppError('Access denied to another student’s lab record.', 403, 'LAB_SESSION_FORBIDDEN');
  }
  return session;
}

async function startOrResumeLabSession({ studentUserId, experimentId, forceNew = false }) {
  const exp = getExperimentById(experimentId);
  if (!exp) {
    throw new AppError('Experiment not found in SAARTH Digital Lab.', 404, 'EXPERIMENT_NOT_FOUND');
  }

  const studentContext = await resolveStudentAcademicContext(studentUserId);
  const cnvAdaptations = buildCnvLabAdaptations(studentContext.cnvProfile);

  if (!forceNew) {
    const existing = await LabSession.findOne({
      studentId: studentUserId,
      experimentId
    }).sort({ updatedAt: -1 });
    if (existing) {
      return buildClientSessionView(existing, exp, cnvAdaptations);
    }
  }

  const kgLinks = await findGenuineKgLinksForExperiment(exp, studentContext.accessibleDocumentIds);
  const sessionId = makeLabSessionId();
  const initialBench = createInitialBenchState(experimentId, `${studentUserId}:${sessionId}`);

  const session = await LabSession.create({
    sessionId,
    studentId: studentUserId,
    institutionId: studentContext.primaryInstitutionId || null,
    experimentId,
    subject: exp.subject,
    gradeOrLevel: studentContext.gradeOrLevel,
    currentStage: 'introduction',
    completedStages: [],
    identifiedApparatus: [],
    benchState: initialBench,
    linkedConceptIds: kgLinks.map((k) => k.conceptId),
    status: 'in_progress'
  });

  return buildClientSessionView(session, exp, cnvAdaptations);
}

async function advanceLabStage({ studentUserId, sessionId, targetStage }) {
  if (!LAB_STAGES.includes(targetStage)) {
    throw new AppError('Invalid laboratory workflow stage.', 400, 'INVALID_LAB_STAGE');
  }
  const session = await getOwnedLabSession(studentUserId, sessionId);
  const exp = getExperimentById(session.experimentId);

  // Enforce meaningful gates before unlocking advanced stages
  if (targetStage === 'calculations' && (session.trials || []).length < (exp?.minTrials || 2)) {
    throw new AppError(`Record at least ${exp?.minTrials || 2} valid observation trials before moving to Calculations.`, 400, 'TRIALS_REQUIRED');
  }
  if (targetStage === 'conclusion' && !session.calculationWork?.submittedAt) {
    throw new AppError('Complete and submit your experimental calculation/analysis before writing your conclusion.', 400, 'CALCULATION_REQUIRED');
  }
  if (targetStage === 'assessment' && !session.conclusion?.submittedAt) {
    throw new AppError('Submit your Result & Conclusion before starting the Lab Assessment.', 400, 'CONCLUSION_REQUIRED');
  }

  const curIdx = LAB_STAGES.indexOf(session.currentStage);
  const targetIdx = LAB_STAGES.indexOf(targetStage);
  if (targetIdx > curIdx && session.currentStage !== 'completed') {
    markStageComplete(session, session.currentStage);
  }
  session.currentStage = targetStage;
  await session.save();
  return buildClientSessionView(session, exp);
}

async function identifyApparatusItem({ studentUserId, sessionId, apparatusId }) {
  const session = await getOwnedLabSession(studentUserId, sessionId);
  const exp = getExperimentById(session.experimentId);
  const validIds = new Set((exp?.apparatus || []).map((a) => a.id));
  if (!validIds.has(apparatusId)) {
    throw new AppError('Apparatus item does not belong to this experiment.', 400, 'INVALID_APPARATUS');
  }
  if (!session.identifiedApparatus.includes(apparatusId)) {
    session.identifiedApparatus.push(apparatusId);
  }
  if (session.identifiedApparatus.length >= exp.apparatus.length) {
    markStageComplete(session, 'apparatus');
  }
  await session.save();
  return buildClientSessionView(session, exp);
}

async function performBenchAction({ studentUserId, sessionId, action, payload = {} }) {
  const session = await getOwnedLabSession(studentUserId, sessionId);
  const exp = getExperimentById(session.experimentId);
  const result = executeBenchAction(session.experimentId, session.benchState, action, payload);

  session.benchState = result.state;
  session.markModified('benchState');
  session.actionHistory = [
    ...(session.actionHistory || []).slice(-18),
    { action, feedback: result.feedback, isError: Boolean(result.isError), at: new Date() }
  ];
  if (session.currentStage === 'introduction' || session.currentStage === 'apparatus') {
    markStageComplete(session, 'introduction');
    session.currentStage = 'perform';
  }
  await session.save();

  return {
    feedback: result.feedback,
    isError: Boolean(result.isError),
    session: buildClientSessionView(session, exp)
  };
}

async function recordObservationTrial({ studentUserId, sessionId, notes = '' }) {
  const session = await getOwnedLabSession(studentUserId, sessionId);
  const exp = getExperimentById(session.experimentId);
  const nextTrialNum = (session.trials || []).length + 1;
  const built = buildValidatedTrial(session.experimentId, session.benchState, nextTrialNum, notes, session.trials || []);
  if (!built.ok) {
    throw new AppError(built.message, 400, 'INVALID_TRIAL_STATE');
  }
  session.trials.push(built.trial);
  if (session.trials.length >= (exp?.minTrials || 2)) {
    markStageComplete(session, 'perform');
    markStageComplete(session, 'observations');
  }
  await session.save();
  return {
    trialRecorded: built.trial,
    session: buildClientSessionView(session, exp)
  };
}

async function submitLabCalculation({ studentUserId, sessionId, body = {} }) {
  const session = await getOwnedLabSession(studentUserId, sessionId);
  const exp = getExperimentById(session.experimentId);
  const check = verifyStudentCalculation(session.experimentId, session, body);
  if (!check.ok) {
    throw new AppError(check.message, 400, 'CALCULATION_INVALID');
  }

  session.calculationWork = {
    formulaUsed: check.formulaUsed,
    substitutionText: check.substitutionText || String(body.substitutionText || '').slice(0, 400),
    submittedResult: check.submittedResult,
    submittedSecondaryMap: check.submittedSecondaryMap || {},
    unit: check.unit,
    expectedResult: check.expectedResult,
    percentError: check.percentError,
    isWithinTolerance: check.isWithinTolerance,
    feedback: check.feedback,
    submittedAt: new Date()
  };

  if (check.isWithinTolerance) {
    markStageComplete(session, 'calculations');
    if (session.currentStage === 'calculations') session.currentStage = 'conclusion';
  }
  await session.save();

  return {
    calculationResult: session.calculationWork,
    session: buildClientSessionView(session, exp)
  };
}

async function submitLabConclusion({ studentUserId, sessionId, body = {} }) {
  const session = await getOwnedLabSession(studentUserId, sessionId);
  const exp = getExperimentById(session.experimentId);
  if (!session.calculationWork?.submittedAt) {
    throw new AppError('Complete experimental calculations before submitting conclusion.', 400, 'CALCULATION_REQUIRED');
  }
  const obs = String(body.observationSummary || '').trim();
  const rel = String(body.relationshipEstablished || '').trim();
  const fin = String(body.finalResultStatement || '').trim();
  if (obs.length < 10 || rel.length < 8) {
    throw new AppError('Please state both your observation summary and scientific relationship clearly.', 400, 'CONCLUSION_INCOMPLETE');
  }

  session.conclusion = {
    observationSummary: obs.slice(0, 600),
    relationshipEstablished: rel.slice(0, 500),
    finalResultStatement: fin.slice(0, 400),
    objectiveAchieved: body.objectiveAchieved !== false,
    feedback: 'Conclusion recorded and linked to your experimental observations.',
    submittedAt: new Date()
  };
  markStageComplete(session, 'conclusion');
  if (session.currentStage === 'conclusion') session.currentStage = 'assessment';
  await session.save();

  return buildClientSessionView(session, exp);
}

/**
 * Teacher assigns or updates a Digital Lab experiment for one of their assigned classes.
 */
async function assignLabToClass({ teacherId, classId, experimentId, instructions = '', documentId = null, subtopicId = null }) {
  const exp = getExperimentById(experimentId);
  if (!exp) throw new AppError('Invalid experiment ID.', 400, 'INVALID_EXPERIMENT');
  if (!mongoose.Types.ObjectId.isValid(classId)) throw new AppError('Invalid class ID.', 400, 'INVALID_CLASS_ID');

  const teacherAssign = await TeacherClassAssignment.findOne({ teacherId, classId, status: 'active' });
  if (!teacherAssign) {
    throw new AppError('Teachers can only configure Digital Labs for their assigned active classes.', 403, 'TEACHER_CLASS_FORBIDDEN');
  }

  const assignment = await LabAssignment.findOneAndUpdate(
    { classId, experimentId },
    {
      $set: {
        institutionId: teacherAssign.institutionId,
        teacherId,
        subject: exp.subject,
        documentId: documentId && mongoose.Types.ObjectId.isValid(documentId) ? documentId : null,
        subtopicId: subtopicId || null,
        instructions: String(instructions || '').slice(0, 500),
        status: 'active'
      }
    },
    { upsert: true, new: true }
  );

  return assignment;
}

/**
 * Teacher view of Digital Lab assignments & student completion/performance across their assigned classes.
 */
async function getTeacherLabOverview(teacherId) {
  const teacherAssigns = await TeacherClassAssignment.find({ teacherId, status: 'active' })
    .populate('classId', 'className section subjects academicYear')
    .lean();
  const classIds = teacherAssigns.map((a) => a.classId?._id).filter(Boolean);
  if (!classIds.length) {
    return { classes: [], assignments: [], studentProgress: [] };
  }

  const [labAssignments, enrolments] = await Promise.all([
    LabAssignment.find({ classId: { $in: classIds }, status: 'active' }).lean(),
    StudentClassEnrolment.find({ classId: { $in: classIds }, status: 'active' }).lean()
  ]);

  const studentIds = [...new Set(enrolments.map((e) => e.studentId))];
  const [profiles, sessions] = studentIds.length
    ? await Promise.all([
        UserProfile.find({ userId: { $in: studentIds } }).select('userId fullName studentProfile').lean(),
        LabSession.find({ studentId: { $in: studentIds } })
          .select('sessionId studentId experimentId subject currentStage status trials calculationWork assessmentState updatedAt')
          .sort({ updatedAt: -1 })
          .lean()
      ])
    : [[], []];

  const profileMap = new Map(profiles.map((p) => [String(p.userId), p]));
  const classMap = new Map(teacherAssigns.map((a) => [String(a.classId._id), `${a.classId.className}${a.classId.section ? '-' + a.classId.section : ''}`]));

  return {
    classes: teacherAssigns.map((a) => ({
      classId: String(a.classId._id),
      label: classMap.get(String(a.classId._id)),
      subjects: a.classId.subjects || []
    })),
    assignments: labAssignments.map((la) => ({
      assignmentId: String(la._id),
      classId: String(la.classId),
      classLabel: classMap.get(String(la.classId)) || 'Class',
      experimentId: la.experimentId,
      experimentTitle: getExperimentById(la.experimentId)?.title || la.experimentId,
      subject: la.subject,
      instructions: la.instructions
    })),
    studentProgress: sessions.map((s) => {
      const p = profileMap.get(String(s.studentId));
      return {
        sessionId: s.sessionId,
        studentId: String(s.studentId),
        studentName: p?.fullName || 'Student',
        experimentId: s.experimentId,
        experimentTitle: getExperimentById(s.experimentId)?.title || s.experimentId,
        subject: s.subject,
        currentStage: s.currentStage,
        status: s.status,
        trialsCount: (s.trials || []).length,
        calculationAccurate: Boolean(s.calculationWork?.isWithinTolerance),
        assessmentPassed: Boolean(s.assessmentState?.passed),
        bestScorePct: s.assessmentState?.bestScorePct || 0,
        updatedAt: s.updatedAt
      };
    })
  };
}

module.exports = {
  buildClientSessionView,
  getOwnedLabSession,
  startOrResumeLabSession,
  advanceLabStage,
  identifyApparatusItem,
  performBenchAction,
  recordObservationTrial,
  submitLabCalculation,
  submitLabConclusion,
  assignLabToClass,
  getTeacherLabOverview
};
