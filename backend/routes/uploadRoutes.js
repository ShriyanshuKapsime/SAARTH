const express = require('express');
const portalController = require('../controllers/portalController');
const { requireAuth, requireCsrf } = require('../middleware/auth');
const { uploadAvatarMiddleware } = require('../middleware/upload');

const router = express.Router();

router.post('/avatar', requireAuth, requireCsrf, uploadAvatarMiddleware.single('avatar'), portalController.uploadAvatar);
router.delete('/avatar', requireAuth, requireCsrf, portalController.removeAvatar);
router.get('/avatars/:filename', requireAuth, portalController.serveAvatar);

module.exports = router;
