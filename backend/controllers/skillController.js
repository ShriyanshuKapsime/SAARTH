const skillProgression = require('../services/skill/skillProgressionService');
const skillExecution = require('../services/skill/skillCodeExecutionService');
const skillFinance = require('../services/skill/skillFinanceEngineService');
const skillMentor = require('../services/skill/skillMentorService');
const { getCodingExerciseById } = require('../services/skill/skillCatalogDefinitions');
const SkillFinanceSnapshot = require('../models/SkillFinanceSnapshot');
const { AppError } = require('../utils/errors');

exports.getHome = async (req, res, next) => {
  try {
    const data = await skillProgression.getSkillLabHome(req.auth.user._id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.getCodingPath = async (req, res, next) => {
  try {
    const data = await skillProgression.getCodingPathDetail(req.auth.user._id, req.params.pathId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.submitActivity = async (req, res, next) => {
  try {
    const result = await skillProgression.submitInteractiveActivity({
      studentUserId: req.auth.user._id,
      domain: req.body.domain,
      pathId: req.body.pathId,
      moduleId: req.body.moduleId,
      lessonId: req.body.lessonId,
      activityId: req.body.activityId,
      answer: req.body.answer
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
};

exports.toggleDevSetup = async (req, res, next) => {
  try {
    const data = await skillProgression.toggleDevSetupItem({
      studentUserId: req.auth.user._id,
      stepId: req.body.stepId
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.createProject = async (req, res, next) => {
  try {
    const project = await skillProgression.createCodeProject({
      studentUserId: req.auth.user._id,
      ...req.body
    });
    res.status(201).json({ success: true, data: { project } });
  } catch (err) {
    next(err);
  }
};

exports.getProject = async (req, res, next) => {
  try {
    const proj = await skillProgression.getOwnedCodeProject(req.auth.user._id, req.params.projectId);
    res.json({ success: true, data: { project: proj.toObject() } });
  } catch (err) {
    next(err);
  }
};

exports.updateProject = async (req, res, next) => {
  try {
    const project = await skillProgression.updateCodeProject({
      studentUserId: req.auth.user._id,
      projectId: req.params.projectId,
      updates: req.body
    });
    res.json({ success: true, data: { project } });
  } catch (err) {
    next(err);
  }
};

exports.deleteProject = async (req, res, next) => {
  try {
    const result = await skillProgression.deleteCodeProject({
      studentUserId: req.auth.user._id,
      projectId: req.params.projectId
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
};

exports.exportProject = async (req, res, next) => {
  try {
    const proj = await skillProgression.getOwnedCodeProject(req.auth.user._id, req.params.projectId);
    res.setHeader('Content-Disposition', `attachment; filename="${proj.projectId}.json"`);
    res.json({
      success: true,
      data: {
        projectId: proj.projectId,
        title: proj.title,
        language: proj.language,
        files: proj.files,
        exportedAt: new Date().toISOString()
      }
    });
  } catch (err) {
    next(err);
  }
};

exports.executeCode = async (req, res, next) => {
  try {
    const { language, files, stdin = '', projectId = null } = req.body;
    const execution = await skillExecution.executeInSandbox({ language, files, stdin });

    if (projectId) {
      const proj = await skillProgression.getOwnedCodeProject(req.auth.user._id, projectId);
      proj.lastStdin = String(stdin).slice(0, 8192);
      proj.lastRunSummary = {
        status: execution.status,
        exitCode: execution.exitCode,
        provider: execution.provider,
        stdoutPreview: String(execution.stdout || '').slice(0, 400),
        stderrPreview: String(execution.compileStderr || execution.stderr || '').slice(0, 400),
        ranAt: new Date()
      };
      await proj.save();
    }

    res.json({ success: true, data: { execution } });
  } catch (err) {
    next(err);
  }
};

exports.evaluateExercise = async (req, res, next) => {
  try {
    const { exerciseId, files, projectId = null } = req.body;
    const exercise = getCodingExerciseById(exerciseId);
    if (!exercise) throw new AppError('Coding exercise not found.', 404, 'EXERCISE_NOT_FOUND');

    const evaluation = await skillExecution.evaluateExerciseWithSandbox({ exercise, files });
    const progression = await skillProgression.recordCodingExerciseResult({
      studentUserId: req.auth.user._id,
      exercise,
      evalResult: evaluation,
      projectId
    });

    res.json({ success: true, data: { evaluation, currentLevel: progression.currentLevel } });
  } catch (err) {
    next(err);
  }
};

exports.submitCodingProject = async (req, res, next) => {
  try {
    const result = await skillProgression.submitCodingProject({
      studentUserId: req.auth.user._id,
      projectSpecId: req.body.projectSpecId,
      projectId: req.body.projectId,
      verificationNote: req.body.verificationNote
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
};

exports.runSipSimulator = async (req, res, next) => {
  try {
    const projection = skillFinance.calculateSipProjection(req.body || {});
    let saved = null;
    if (req.body.saveSnapshot) {
      saved = await skillProgression.saveFinanceSimulationResult({
        studentUserId: req.auth.user._id,
        simulatorType: 'sip',
        title: `SIP Illustration: ₹${projection.inputs.monthlyAmountInr}/mo for ${projection.inputs.years}y @ ${projection.inputs.annualReturnPct}%`,
        inputs: projection.inputs,
        deterministicOutputs: projection.summary,
        studentReasoning: req.body.studentReasoning || '',
        feedback: `Estimated value ₹${projection.summary.estimatedValueInr} (hypothetical); Real inflation-adjusted purchasing power ₹${projection.summary.realPurchasingPowerInr}.`,
        scorePct: 90
      });
    }
    res.json({ success: true, data: { projection, saved } });
  } catch (err) {
    next(err);
  }
};

exports.runInterestInflation = async (req, res, next) => {
  try {
    const result = skillFinance.calculateInterestAndInflation(req.body || {});
    let saved = null;
    if (req.body.saveSnapshot) {
      saved = await skillProgression.saveFinanceSimulationResult({
        studentUserId: req.auth.user._id,
        simulatorType: 'interest_inflation',
        title: `Interest vs Inflation: ₹${result.inputs.principalInr} for ${result.inputs.years}y`,
        inputs: result.inputs,
        deterministicOutputs: result.summary,
        studentReasoning: req.body.studentReasoning || '',
        feedback: `Compound value ₹${result.summary.finalCompoundInr} vs idle cash real power ₹${result.summary.idleCashRealPowerInr}.`,
        scorePct: 90
      });
    }
    res.json({ success: true, data: { result, saved } });
  } catch (err) {
    next(err);
  }
};

exports.evaluateMutualFundChoice = async (req, res, next) => {
  try {
    const evaluation = skillFinance.evaluateMutualFundComparison(req.body || {});
    const saved = await skillProgression.saveFinanceSimulationResult({
      studentUserId: req.auth.user._id,
      simulatorType: 'mutual_funds',
      title: `Educational Mutual Fund Comparison (${evaluation.goalHorizon})`,
      inputs: { goalHorizon: evaluation.goalHorizon, riskTolerance: evaluation.riskTolerance, exploredFunds: evaluation.exploredFunds },
      deterministicOutputs: { mentionedConcepts: evaluation.mentionedConcepts },
      studentReasoning: req.body.rationale || '',
      feedback: evaluation.feedback,
      scorePct: evaluation.scorePct
    });
    res.json({ success: true, data: { evaluation, saved } });
  } catch (err) {
    next(err);
  }
};

exports.runPortfolioSimulation = async (req, res, next) => {
  try {
    const simulation = skillFinance.simulatePortfolioAllocation(req.body || {});
    let saved = null;
    if (req.body.saveSnapshot) {
      saved = await skillProgression.saveFinanceSimulationResult({
        studentUserId: req.auth.user._id,
        simulatorType: 'portfolio',
        title: `₹1,00,000 Portfolio under ${simulation.scenario.label}`,
        inputs: { allocation: req.body.allocation, scenarioId: simulation.scenario.id },
        deterministicOutputs: simulation.summary,
        studentReasoning: req.body.studentReasoning || '',
        feedback: `${simulation.summary.concentrationWarning} Diversification score: ${simulation.summary.diversificationScore}/100.`,
        scorePct: simulation.summary.diversificationScore
      });
    }
    res.json({ success: true, data: { simulation, saved } });
  } catch (err) {
    next(err);
  }
};

exports.runDecisionGame = async (req, res, next) => {
  try {
    const outcome = skillFinance.evaluateFinancialDecisionGame({
      gameType: req.body.gameType,
      payload: req.body
    });
    const saved = await skillProgression.saveFinanceSimulationResult({
      studentUserId: req.auth.user._id,
      simulatorType: outcome.gameType,
      title: `${outcome.gameType.replace('_', ' ')} simulation`,
      inputs: req.body,
      deterministicOutputs: outcome,
      studentReasoning: req.body.studentReasoning || '',
      feedback: outcome.feedback,
      scorePct: outcome.scorePct
    });
    res.json({ success: true, data: { outcome, saved } });
  } catch (err) {
    next(err);
  }
};

exports.getFinanceHistory = async (req, res, next) => {
  try {
    const snapshots = await SkillFinanceSnapshot.find({ studentId: req.auth.user._id })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();
    res.json({ success: true, data: { snapshots } });
  } catch (err) {
    next(err);
  }
};

exports.askSkillMentor = async (req, res, next) => {
  try {
    const { domain, question, contextPayload, hintTier = 1, conversationId = null, allowExternalApi = true, language = 'auto' } = req.body;
    if (!['coding', 'finance'].includes(domain)) {
      throw new AppError('Mentor domain must be coding or finance.', 400, 'INVALID_DOMAIN');
    }
    if (!question || String(question).trim().length < 2) {
      throw new AppError('Ask a clear coding or financial question.', 400, 'QUESTION_REQUIRED');
    }
    const result = await skillMentor.askSkillLabMentor({
      studentUserId: req.auth.user._id,
      domain,
      question: String(question).trim(),
      contextPayload: contextPayload || {},
      hintTier,
      conversationId,
      allowExternalApi: allowExternalApi !== false,
      explicitLanguage: language
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
};

exports.getTeacherSkillOverview = async (req, res, next) => {
  try {
    const data = await skillProgression.getTeacherSkillOverview(req.auth.user._id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
