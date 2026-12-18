const express = require('express');
const guardianController = require('../controllers/guardianController');
const { requireAuth, requireCsrf, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/', requireAuth, requireRole('parent', 'student'), guardianController.listMyGuardianLinks);
router.post('/link-request', requireAuth, requireCsrf, requireRole('parent'), guardianController.requestGuardianLink);
router.patch('/:relationshipId/respond', requireAuth, requireCsrf, requireRole('student'), guardianController.respondToGuardianLink);
router.delete('/:relationshipId', requireAuth, requireCsrf, requireRole('parent', 'student'), guardianController.revokeGuardianLink);

module.exports = router;
