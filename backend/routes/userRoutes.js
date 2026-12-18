const express = require('express');
const portalController = require('../controllers/portalController');
const { requireAuth, requireCsrf } = require('../middleware/auth');

const router = express.Router();

router.patch('/profile', requireAuth, requireCsrf, portalController.updateProfile);

module.exports = router;
