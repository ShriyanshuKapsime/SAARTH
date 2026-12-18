const express = require('express');
const classController = require('../controllers/classController');
const { requireAuth, requireCsrf, requireRole } = require('../middleware/auth');

const router = express.Router();

router.post('/', requireAuth, requireCsrf, requireRole('school_admin'), classController.createClass);
router.get('/my', requireAuth, requireRole('teacher', 'student'), classController.getMyClasses);
router.post('/enrol', requireAuth, requireCsrf, requireRole('student'), classController.enrolByCode);
router.post('/teacher-join', requireAuth, requireCsrf, requireRole('teacher'), classController.teacherJoinClassByCode);

router.get('/institution/:institutionId', requireAuth, requireRole('school_admin', 'teacher'), classController.listInstitutionClasses);
router.get('/institution/:institutionId/assignments', requireAuth, requireRole('school_admin'), classController.listClassTeacherAssignments);
router.get('/:classId', requireAuth, classController.getClassDetail);
router.patch('/:classId', requireAuth, requireCsrf, requireRole('school_admin'), classController.updateClass);
router.post('/:classId/teachers', requireAuth, requireCsrf, requireRole('school_admin'), classController.assignTeacher);
router.delete('/:classId/teachers/:assignmentId', requireAuth, requireCsrf, requireRole('school_admin'), classController.removeTeacherAssignment);
router.post('/:classId/students', requireAuth, requireCsrf, requireRole('school_admin'), classController.adminEnrolStudent);

module.exports = router;
