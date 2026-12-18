const express = require('express');
const labController = require('../controllers/labController');
const { requireAuth, requireCsrf, requireRole } = require('../middleware/auth');
const { tutorChatLimiter } = require('../middleware/rateLimit');

const router = express.Router();

// Student Digital Lab discovery, interactive simulation & assessment routes
router.get('/catalog', requireAuth, requireRole('student'), labController.getLabCatalog);
router.post('/sessions', requireAuth, requireCsrf, requireRole('student'), labController.startOrResumeExperiment);
router.get('/sessions/:sessionId', requireAuth, requireRole('student'), labController.getLabSession);
router.post('/sessions/:sessionId/apparatus', requireAuth, requireCsrf, requireRole('student'), labController.identifyApparatus);
router.post('/sessions/:sessionId/stage', requireAuth, requireCsrf, requireRole('student'), labController.advanceStage);
router.post('/sessions/:sessionId/action', requireAuth, requireCsrf, requireRole('student'), labController.runSimulationAction);
router.post('/sessions/:sessionId/trials', requireAuth, requireCsrf, requireRole('student'), labController.recordTrial);
router.post('/sessions/:sessionId/calculate', requireAuth, requireCsrf, requireRole('student'), labController.submitCalculation);
router.post('/sessions/:sessionId/conclusion', requireAuth, requireCsrf, requireRole('student'), labController.submitConclusion);
router.post('/sessions/:sessionId/assessment', requireAuth, requireCsrf, requireRole('student'), labController.submitAssessment);
router.post('/sessions/:sessionId/tutor', requireAuth, requireCsrf, requireRole('student'), tutorChatLimiter, labController.askLabAiTutor);

// Teacher class lab configuration & student lab completion overview (strict assigned-class RBAC)
router.get('/teacher/overview', requireAuth, requireRole('teacher'), labController.getTeacherLabSummary);
router.post('/teacher/assignments', requireAuth, requireCsrf, requireRole('teacher'), labController.assignTeacherLab);

module.exports = router;
