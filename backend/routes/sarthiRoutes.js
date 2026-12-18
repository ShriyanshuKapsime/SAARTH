const express = require('express');
const sarthiController = require('../controllers/sarthiController');
const { requireAuth, requireCsrf, requireRole } = require('../middleware/auth');
const { uploadAudioClipMiddleware } = require('../middleware/upload');
const { tutorChatLimiter, tutorVoiceLimiter } = require('../middleware/rateLimit');

const router = express.Router();
const ALL_PORTAL_ROLES = requireRole('student', 'teacher', 'school_admin', 'parent');

// Dedicated Sarthi Voice (Saaras STT & Bulbul TTS using SARVAM_VOICE_AGENT_API_KEY)
router.post(
  '/voice/transcribe',
  requireAuth,
  requireCsrf,
  ALL_PORTAL_ROLES,
  tutorVoiceLimiter,
  uploadAudioClipMiddleware.single('audio'),
  sarthiController.transcribeVoice
);
router.post('/voice/speak', requireAuth, requireCsrf, ALL_PORTAL_ROLES, tutorVoiceLimiter, sarthiController.speakResponse);

// Screen Context & Persistent Sarthi Session
router.post('/context/screen', requireAuth, requireCsrf, ALL_PORTAL_ROLES, sarthiController.syncScreenContext);
router.get('/session', requireAuth, ALL_PORTAL_ROLES, sarthiController.getSession);
router.delete('/session', requireAuth, requireCsrf, ALL_PORTAL_ROLES, sarthiController.clearSession);

// Agent Orchestrator, Direct Authorized Tool Execution & Category 3 Confirmations
router.post('/agent/message', requireAuth, requireCsrf, ALL_PORTAL_ROLES, tutorChatLimiter, sarthiController.sendAgentMessage);
router.post('/agent/execute', requireAuth, requireCsrf, ALL_PORTAL_ROLES, tutorChatLimiter, sarthiController.executeToolDirect);
router.post('/agent/confirm', requireAuth, requireCsrf, ALL_PORTAL_ROLES, tutorChatLimiter, sarthiController.confirmAgentAction);

module.exports = router;
