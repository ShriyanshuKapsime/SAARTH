const express = require('express');
const resourceController = require('../controllers/resourceController');
const { requireAuth, requireCsrf, requireRole } = require('../middleware/auth');
const { uploadResourceMiddleware } = require('../middleware/upload');

const router = express.Router();

router.get('/my', requireAuth, resourceController.listMyResources);
router.post('/independent', requireAuth, requireCsrf, requireRole('student'), uploadResourceMiddleware.single('attachment'), resourceController.createIndependentResource);
router.post('/class/:classId', requireAuth, requireCsrf, requireRole('teacher', 'school_admin'), uploadResourceMiddleware.single('attachment'), resourceController.publishClassResource);
router.get('/:resourceId/attachment', requireAuth, resourceController.downloadResourceAttachment);
router.delete('/:resourceId', requireAuth, requireCsrf, resourceController.archiveResource);

module.exports = router;
