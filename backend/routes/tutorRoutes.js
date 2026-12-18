const express = require('express');
const tutorController = require('../controllers/tutorController');
const { requireAuth, requireCsrf, requireRole } = require('../middleware/auth');
const { uploadAudioClipMiddleware } = require('../middleware/upload');
const { tutorChatLimiter, tutorVoiceLimiter } = require('../middleware/rateLimit');

const router = express.Router();

// Student-only grounded tutor & voice endpoints (identity derived strictly from req.auth.user)
router.get('/context', requireAuth, requireRole('student'), tutorController.getTutorContextOverview);

router.get('/conversations', requireAuth, requireRole('student'), tutorController.listConversations);
router.post('/conversations', requireAuth, requireCsrf, requireRole('student'), tutorController.createConversation);
router.get('/conversations/:conversationId', requireAuth, requireRole('student'), tutorController.getConversation);
router.delete('/conversations/:conversationId', requireAuth, requireCsrf, requireRole('student'), tutorController.deleteConversation);
router.post('/conversations/:conversationId/feedback', requireAuth, requireCsrf, requireRole('student'), tutorController.submitComprehensionFeedback);

router.post('/chat', requireAuth, requireCsrf, requireRole('student'), tutorChatLimiter, tutorController.chatWithTutor);
router.post('/chat/stream', requireAuth, requireCsrf, requireRole('student'), tutorChatLimiter, tutorController.streamChatWithTutor);

router.post(
  '/voice/transcribe',
  requireAuth,
  requireCsrf,
  requireRole('student'),
  tutorVoiceLimiter,
  uploadAudioClipMiddleware.single('audio'),
  tutorController.transcribeVoice
);
router.post(
  '/voice/synthesize',
  requireAuth,
  requireCsrf,
  requireRole('student'),
  tutorVoiceLimiter,
  tutorController.synthesizeVoice
);

// Phase 4 read-only concept-support analytics summary (strict RBAC via authorizeStudentProfileAccess; excludes private transcripts)
router.get('/analytics/summary', requireAuth, requireRole('student'), tutorController.getAnalyticsSummary);
router.get('/analytics/student/:studentId', requireAuth, requireRole('student', 'teacher', 'parent', 'school_admin'), tutorController.getAnalyticsSummary);

module.exports = router;
