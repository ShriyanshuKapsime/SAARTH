const express = require('express');
const assessmentController = require('../controllers/assessmentController');
const { requireAuth, requireCsrf, requireRole } = require('../middleware/auth');
const { uploadAudioClipMiddleware } = require('../middleware/upload');

const router = express.Router();

router.get('/status', requireAuth, requireRole('student'), assessmentController.getAssessmentStatus);
router.post('/start', requireAuth, requireCsrf, requireRole('student'), assessmentController.startOrResumeAssessment);
router.post('/:sessionId/respond', requireAuth, requireCsrf, requireRole('student'), assessmentController.submitAssessmentResponse);
router.post('/:sessionId/pause', requireAuth, requireCsrf, requireRole('student'), assessmentController.pauseAssessment);
router.post('/:sessionId/resume', requireAuth, requireCsrf, requireRole('student'), assessmentController.resumeAssessment);

// Clean Personalization Integration Contract & Educator/Guardian Profile Read + Review
router.get('/profile/me', requireAuth, requireRole('student'), assessmentController.getPersonalizationProfile);
router.get('/profile/:studentId', requireAuth, requireRole('student', 'teacher', 'school_admin', 'parent'), assessmentController.getPersonalizationProfile);
router.patch('/profile/:studentId/review', requireAuth, requireCsrf, requireRole('teacher', 'parent'), assessmentController.reviewStudentProfile);

// Explicit Sarvam Multilingual Voice Endpoints & Google Translation Endpoint
router.post('/translate', requireAuth, requireCsrf, assessmentController.translateAssessmentContent);
router.post('/voice/tts', requireAuth, requireCsrf, requireRole('student', 'teacher', 'school_admin'), assessmentController.voiceTextToSpeech);
router.post(
  '/voice/stt',
  requireAuth,
  requireCsrf,
  requireRole('student'),
  uploadAudioClipMiddleware.single('audio'),
  assessmentController.voiceSpeechToText
);

module.exports = router;
