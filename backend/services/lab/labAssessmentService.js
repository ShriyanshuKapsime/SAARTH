const TutorLearningEvent = require('../../models/TutorLearningEvent');
const { AppError } = require('../../utils/errors');
const { getExperimentById } = require('./labExperimentDefinitions');
const { getOwnedLabSession, buildClientSessionView } = require('./labProgressService');
const { sanitizeBenchStateForClient } = require('./labSimulationService');

/**
 * Evaluates Stage 7 Lab Assessment and generates Stage 8 Authoritative Completion Report.
 * Records concept-level learning events without altering CNV assessment scores.
 */
async function submitLabAssessment({ studentUserId, sessionId, answers = [] }) {
  const session = await getOwnedLabSession(studentUserId, sessionId);
  const exp = getExperimentById(session.experimentId);
  if (!exp) throw new AppError('Experiment definition not found.', 404, 'EXPERIMENT_NOT_FOUND');

  if ((session.trials || []).length < (exp.minTrials || 2)) {
    throw new AppError('Record required experimental trials before attempting the lab assessment.', 400, 'TRIALS_REQUIRED');
  }
  if (!session.conclusion?.submittedAt) {
    throw new AppError('Submit your conclusion before submitting the lab assessment.', 400, 'CONCLUSION_REQUIRED');
  }

  const questions = exp.assessmentQuestions || [];
  if (!Array.isArray(answers) || answers.length === 0) {
    throw new AppError('Provide answers for the lab assessment questions.', 400, 'EMPTY_ASSESSMENT_ANSWERS');
  }

  let correctCount = 0;
  const graded = questions.map((q, idx) => {
    const match = answers.find((a) => Number(a.questionIndex) === idx || a.questionId === q.questionId);
    const submitted = String(match?.answer || '').trim();
    const isCorrect = submitted.toLowerCase() === String(q.correctAnswer).trim().toLowerCase();
    if (isCorrect) correctCount += 1;
    return {
      questionIndex: idx,
      questionText: q.questionText,
      submittedAnswer: submitted,
      expectedAnswer: q.correctAnswer,
      isCorrect,
      feedback: isCorrect ? `Correct! ${q.explanation}` : `Review: ${q.explanation}`
    };
  });

  const scorePct = Math.round((correctCount / Math.max(1, questions.length)) * 100);
  const threshold = session.assessmentState?.passingThreshold ?? 60;
  const passed = scorePct >= threshold;

  session.assessmentState = {
    passingThreshold: threshold,
    attemptsCount: (session.assessmentState?.attemptsCount || 0) + 1,
    bestScorePct: Math.max(session.assessmentState?.bestScorePct || 0, scorePct),
    passed: Boolean(session.assessmentState?.passed || passed),
    completedAt: (session.assessmentState?.passed || passed) ? (session.assessmentState?.completedAt || new Date()) : null,
    lastAnswers: graded
  };

  if (passed) {
    if (!session.completedStages.includes('assessment')) session.completedStages.push('assessment');
    if (!session.completedStages.includes('completed')) session.completedStages.push('completed');
    session.currentStage = 'completed';
    session.status = 'completed';

    session.report = {
      generatedAt: new Date(),
      experimentTitle: exp.title,
      subject: exp.subject,
      gradeOrLevel: session.gradeOrLevel,
      objective: exp.objective,
      apparatusUsed: (session.identifiedApparatus?.length ? session.identifiedApparatus : exp.apparatus.map((a) => a.name)),
      trialsRecorded: (session.trials || []).length,
      observations: session.trials,
      calculationSummary: session.calculationWork,
      conclusionSummary: session.conclusion,
      assessmentScorePct: session.assessmentState.bestScorePct,
      conceptsPractised: session.linkedConceptIds?.length ? session.linkedConceptIds : exp.prerequisiteTopicHints,
      benchSnapshot: sanitizeBenchStateForClient(session.experimentId, session.benchState, true)
    };
  }

  await session.save();

  // Log concept-level digital lab learning event (keeps CNV scores untouched)
  await TutorLearningEvent.create({
    studentId: studentUserId,
    institutionId: session.institutionId || null,
    conversationId: `lab_${session.sessionId}`,
    conceptIds: session.linkedConceptIds || [],
    eventType: 'comprehension_check_response',
    adaptationStrategy: `digital_lab_${exp.subject}`,
    detectedDifficulty: !passed,
    comprehensionOutcome: passed ? 'understood' : 'needs_review',
    scopeLevel: 'level_1_current',
    metadata: {
      summary: `Digital Lab (${exp.title}): ${scorePct}% (${passed ? 'Passed' : 'Needs Review'})`
    }
  }).catch(() => {});

  return {
    scorePct,
    passed,
    passingThreshold: threshold,
    graded,
    report: session.report,
    session: buildClientSessionView(session, exp)
  };
}

module.exports = {
  submitLabAssessment
};
