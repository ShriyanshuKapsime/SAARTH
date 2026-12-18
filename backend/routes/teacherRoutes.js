const express = require('express');
const portalController = require('../controllers/portalController');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/dashboard', requireAuth, requireRole('teacher'), portalController.getTeacherDashboard);
router.get('/institutions/:institutionId/students', requireAuth, requireRole('teacher'), portalController.getTeacherInstitutionStudents);

module.exports = router;
