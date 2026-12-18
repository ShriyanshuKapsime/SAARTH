const express = require('express');
const authController = require('../controllers/authController');
const { requireAuth, requireCsrf } = require('../middleware/auth');
const { authRateLimiter, strictRecoveryLimiter } = require('../middleware/rateLimit');
const { uploadAvatarMiddleware } = require('../middleware/upload');

const router = express.Router();

router.post('/register/student', authRateLimiter, uploadAvatarMiddleware.single('avatar'), authController.registerStudent);
router.post('/register/teacher', authRateLimiter, uploadAvatarMiddleware.single('avatar'), authController.registerTeacher);
router.post('/register/parent', authRateLimiter, authController.registerParent);
router.post('/register/institution-admin', authRateLimiter, authController.registerInstitutionAdmin);

router.post('/login', authRateLimiter, authController.login);
router.post('/refresh', authController.refreshSession);
router.post('/verify', authRateLimiter, authController.verifyAccount);
router.post('/forgot-password', strictRecoveryLimiter, authController.forgotPassword);
router.post('/reset-password', strictRecoveryLimiter, authController.resetPassword);

router.get('/me', requireAuth, authController.getCurrentUser);
router.post('/switch-role', requireAuth, requireCsrf, authController.switchRole);
router.post('/add-role', requireAuth, requireCsrf, authController.addRoleContext);
router.post('/logout', requireAuth, requireCsrf, authController.logout);
router.post('/revoke-all', requireAuth, requireCsrf, authController.revokeAllSessions);

module.exports = router;
