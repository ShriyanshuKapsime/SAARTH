const express = require('express');
const portalController = require('../controllers/portalController');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/dashboard', requireAuth, requireRole('student'), portalController.getStudentDashboard);

module.exports = router;
