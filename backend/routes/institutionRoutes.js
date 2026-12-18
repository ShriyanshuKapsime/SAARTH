const express = require('express');
const institutionController = require('../controllers/institutionController');
const { requireAuth, requireCsrf, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/', institutionController.listInstitutions);
router.post('/', requireAuth, requireCsrf, requireRole('school_admin'), institutionController.createInstitution);
router.get('/mine', requireAuth, institutionController.getMyInstitutions);
router.post('/join', requireAuth, requireCsrf, requireRole('teacher', 'student'), institutionController.joinInstitutionByCode);

router.get('/:institutionId/profile', requireAuth, requireRole('school_admin'), institutionController.getInstitutionProfile);
router.patch('/:institutionId/profile', requireAuth, requireCsrf, requireRole('school_admin'), institutionController.updateInstitutionProfile);
router.post('/:institutionId/academic-years', requireAuth, requireCsrf, requireRole('school_admin'), institutionController.addAcademicYear);

router.get('/:institutionId/memberships', requireAuth, requireRole('school_admin'), institutionController.listInstitutionMemberships);
router.patch('/:institutionId/memberships/:membershipId', requireAuth, requireCsrf, requireRole('school_admin'), institutionController.reviewMembership);

router.get('/:institutionId/enrolments', requireAuth, requireRole('school_admin'), institutionController.listInstitutionEnrolments);
router.patch('/:institutionId/enrolments/:enrolmentId', requireAuth, requireCsrf, requireRole('school_admin'), institutionController.reviewEnrolment);

router.get('/:institutionId/students/:studentId', requireAuth, requireRole('school_admin'), institutionController.getStudentInstitutionalProfile);
router.post('/:institutionId/students/:studentId/transfer', requireAuth, requireCsrf, requireRole('school_admin'), institutionController.transferStudentClass);

router.get('/:institutionId/guardians', requireAuth, requireRole('school_admin'), institutionController.listInstitutionGuardians);
router.patch('/:institutionId/guardians/:relationshipId', requireAuth, requireCsrf, requireRole('school_admin'), institutionController.reviewInstitutionGuardian);

router.get('/:institutionId/resources', requireAuth, requireRole('school_admin'), institutionController.getInstitutionResources);
router.get('/:institutionId/reports', requireAuth, requireRole('school_admin'), institutionController.getInstitutionReports);

module.exports = router;
