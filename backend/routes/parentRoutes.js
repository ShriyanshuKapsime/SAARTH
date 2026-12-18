const express = require('express');
const portalController = require('../controllers/portalController');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/dashboard', requireAuth, requireRole('parent'), portalController.getParentDashboard);
router.get('/children/:studentId', requireAuth, requireRole('parent'), portalController.getLinkedChildDetail);

module.exports = router;
