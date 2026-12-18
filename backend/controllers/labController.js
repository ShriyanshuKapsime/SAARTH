const { AppError, sendSuccess } = require('../utils/errors');
const { LAB_EXPERIMENTS } = require('../services/lab/labExperimentDefinitions');
const { getStudentLabCatalog, buildLabAiTutorContext } = require('../services/lab/labContextService');
const {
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
} = require('../services/lab/labProgressService');
const { submitLabAssessment } = require('../services/lab/labAssessmentService');
const { generateTutorReply } = require('../services/tutor/groqTutorService');
const { createOrResumeConversation, getOwnedConversation, recordTutorTurn } = require('../services/tutor/tutorConversationService');
const { getExperimentById } = require('../services/lab/labExperimentDefinitions');

async function getLabCatalog(req, res, next) {
  try {
    const data = await getStudentLabCatalog(req.auth.user._id, {
      subject: req.query.subject || null,
      assignedOnly: req.query.assignedOnly === 'true',
      completedOnly: req.query.completedOnly === 'true',
      search: req.query.search || ''
    });
    return sendSuccess(res, 200, data);
  } catch (err) {
    next(err);
  }
}

async function startOrResumeExperiment(req, res, next) {
  try {
    const { experimentId, forceNew = false } = req.body || {};
    const session = await startOrResumeLabSession({
      studentUserId: req.auth.user._id,
      experimentId,
      forceNew: Boolean(forceNew)
    });
    return sendSuccess(res, 200, { session });
  } catch (err) {
    next(err);
  }
}

async function getLabSession(req, res, next) {
  try {
    const sess = await getOwnedLabSession(req.auth.user._id, req.params.sessionId);
    const exp = getExperimentById(sess.experimentId);
    return sendSuccess(res, 200, { session: buildClientSessionView(sess, exp) });
  } catch (err) {
    next(err);
  }
}

async function identifyApparatus(req, res, next) {
  try {
    const { apparatusId } = req.body || {};
    const session = await identifyApparatusItem({
      studentUserId: req.auth.user._id,
      sessionId: req.params.sessionId,
      apparatusId
    });
    return sendSuccess(res, 200, { session });
  } catch (err) {
    next(err);
  }
}

async function advanceStage(req, res, next) {
  try {
    const { targetStage } = req.body || {};
    const session = await advanceLabStage({
      studentUserId: req.auth.user._id,
      sessionId: req.params.sessionId,
      targetStage
    });
    return sendSuccess(res, 200, { session });
  } catch (err) {
    next(err);
  }
}

async function runSimulationAction(req, res, next) {
  try {
    const { action, payload = {} } = req.body || {};
    if (!action) throw new AppError('Simulation action is required.', 400, 'MISSING_ACTION');
    const out = await performBenchAction({
      studentUserId: req.auth.user._id,
      sessionId: req.params.sessionId,
      action,
      payload
    });
    return sendSuccess(res, 200, out);
  } catch (err) {
    next(err);
  }
}

async function recordTrial(req, res, next) {
  try {
    const out = await recordObservationTrial({
      studentUserId: req.auth.user._id,
      sessionId: req.params.sessionId,
      notes: req.body?.notes || ''
    });
    return sendSuccess(res, 200, out, `Trial ${out.trialRecorded.trialNumber} recorded.`);
  } catch (err) {
    next(err);
  }
}

async function submitCalculation(req, res, next) {
  try {
    const out = await submitLabCalculation({
      studentUserId: req.auth.user._id,
      sessionId: req.params.sessionId,
      body: req.body || {}
    });
    return sendSuccess(res, 200, out);
  } catch (err) {
    next(err);
  }
}

async function submitConclusion(req, res, next) {
  try {
    const session = await submitLabConclusion({
      studentUserId: req.auth.user._id,
      sessionId: req.params.sessionId,
      body: req.body || {}
    });
    return sendSuccess(res, 200, { session }, 'Result and conclusion saved.');
  } catch (err) {
    next(err);
  }
}

async function submitAssessment(req, res, next) {
  try {
    const out = await submitLabAssessment({
      studentUserId: req.auth.user._id,
      sessionId: req.params.sessionId,
      answers: req.body?.answers || []
    });
    return sendSuccess(res, 200, out, out.passed ? 'Experiment assessment passed! Completion report generated.' : 'Review feedback and retry.');
  } catch (err) {
    next(err);
  }
}

async function askLabAiTutor(req, res, next) {
  try {
    const sess = await getOwnedLabSession(req.auth.user._id, req.params.sessionId);
    const {
      question = '',
      conversationId = null,
      language = 'auto',
      inputModality = 'text',
      allowExternalApi = true
    } = req.body || {};

    const cleanQ = String(question || '').trim().slice(0, 1500);
    if (!cleanQ) throw new AppError('Please enter or speak your lab question.', 400, 'EMPTY_TUTOR_QUESTION');

    let conversation = conversationId
      ? await getOwnedConversation(req.auth.user._id, conversationId, { allowMissing: true })
      : null;

    const { tutorContext } = await buildLabAiTutorContext({
      studentUserId: req.auth.user._id,
      session: sess,
      question: cleanQ,
      explicitLanguage: language
    });

    if (!conversation) {
      const exp = getExperimentById(sess.experimentId);
      conversation = await createOrResumeConversation({
        studentContext: tutorContext.studentContext,
        subtopicId: sess.experimentId,
        subtopicTitle: `${exp?.title || sess.experimentId} (Digital Lab)`,
        subject: exp?.subject === 'physics' ? 'Physics' : 'Chemistry',
        title: `Lab Help: ${exp?.title || sess.experimentId}`,
        reuseLatestForSubtopic: true
      });
    }

    const reply = await generateTutorReply({
      context: tutorContext,
      question: cleanQ,
      allowExternalApi: allowExternalApi !== false
    });

    await recordTutorTurn({
      conversation,
      studentText: cleanQ,
      inputModality,
      tutorReply: reply,
      context: tutorContext
    });

    return sendSuccess(res, 200, {
      conversationId: conversation.conversationId,
      reply
    });
  } catch (err) {
    next(err);
  }
}

async function getTeacherLabSummary(req, res, next) {
  try {
    const overview = await getTeacherLabOverview(req.auth.user._id);
    return sendSuccess(res, 200, {
      availableExperiments: LAB_EXPERIMENTS.map((e) => ({
        experimentId: e.experimentId,
        title: e.title,
        subject: e.subject,
        gradeRange: `Classes ${e.minGrade}–${e.maxGrade}`,
        chapterTopic: e.chapterTopic
      })),
      ...overview
    });
  } catch (err) {
    next(err);
  }
}

async function assignTeacherLab(req, res, next) {
  try {
    const { classId, experimentId, instructions = '', documentId = null, subtopicId = null } = req.body || {};
    const assignment = await assignLabToClass({
      teacherId: req.auth.user._id,
      classId,
      experimentId,
      instructions,
      documentId,
      subtopicId
    });
    return sendSuccess(res, 201, { assignment }, 'Digital Lab experiment assigned to class.');
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getLabCatalog,
  startOrResumeExperiment,
  getLabSession,
  identifyApparatus,
  advanceStage,
  runSimulationAction,
  recordTrial,
  submitCalculation,
  submitConclusion,
  submitAssessment,
  askLabAiTutor,
  getTeacherLabSummary,
  assignTeacherLab
};
