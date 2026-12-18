const express = require('express');
const skillController = require('../controllers/skillController');
const { requireAuth, requireCsrf, requireRole } = require('../middleware/auth');
const { tutorChatLimiter, codeExecLimiter } = require('../middleware/rateLimit');

const router = express.Router();

// Skill Lab Home & Path Discovery (Student-only)
router.get('/home', requireAuth, requireRole('student'), skillController.getHome);
router.get('/paths/coding/:pathId', requireAuth, requireRole('student'), skillController.getCodingPath);
router.post('/lessons/complete-activity', requireAuth, requireCsrf, requireRole('student'), skillController.submitActivity);
router.post('/dev-setup/toggle', requireAuth, requireCsrf, requireRole('student'), skillController.toggleDevSetup);

// Coding IDE Workspaces (strict student ownership) & Sandboxed Execution
router.post('/projects', requireAuth, requireCsrf, requireRole('student'), skillController.createProject);
router.get('/projects/:projectId', requireAuth, requireRole('student'), skillController.getProject);
router.patch('/projects/:projectId', requireAuth, requireCsrf, requireRole('student'), skillController.updateProject);
router.delete('/projects/:projectId', requireAuth, requireCsrf, requireRole('student'), skillController.deleteProject);
router.get('/projects/:projectId/export', requireAuth, requireRole('student'), skillController.exportProject);

router.post('/coding/execute', requireAuth, requireCsrf, requireRole('student'), codeExecLimiter, skillController.executeCode);
router.post('/coding/evaluate', requireAuth, requireCsrf, requireRole('student'), codeExecLimiter, skillController.evaluateExercise);
router.post('/coding/submit-project', requireAuth, requireCsrf, requireRole('student'), skillController.submitCodingProject);

// Finance Studio Simulators (100% deterministic, educational-only)
router.post('/finance/sip', requireAuth, requireCsrf, requireRole('student'), skillController.runSipSimulator);
router.post('/finance/interest-inflation', requireAuth, requireCsrf, requireRole('student'), skillController.runInterestInflation);
router.post('/finance/mutual-funds/evaluate', requireAuth, requireCsrf, requireRole('student'), skillController.evaluateMutualFundChoice);
router.post('/finance/portfolio', requireAuth, requireCsrf, requireRole('student'), skillController.runPortfolioSimulation);
router.post('/finance/decision-game', requireAuth, requireCsrf, requireRole('student'), skillController.runDecisionGame);
router.get('/finance/history', requireAuth, requireRole('student'), skillController.getFinanceHistory);

// Contextual CNV-Aware AI Mentor (Coding & Finance)
router.post('/mentor', requireAuth, requireCsrf, requireRole('student'), tutorChatLimiter, skillController.askSkillMentor);

// Teacher Class-Scoped Skill Lab Progress Overview
router.get('/teacher/overview', requireAuth, requireRole('teacher'), skillController.getTeacherSkillOverview);

module.exports = router;
