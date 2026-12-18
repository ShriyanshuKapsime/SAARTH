const express = require('express');
const offlineController = require('../controllers/offlineController');
const { requireAuth, requireCsrf, requireRole } = require('../middleware/auth');

const router = express.Router();
const ANY_PORTAL = requireRole('student', 'teacher', 'school_admin', 'parent');

// Capability & School Hub Discovery (safe public health/capability status, no secrets)
router.get('/capabilities', offlineController.getCapabilities);
router.get('/hub/info', offlineController.getHubInfo);
router.get('/info', offlineController.getHubInfo);

// Versioned Downloadable Learning Packages (Auth & Role-Scoped RBAC preserved)
router.get('/packages', requireAuth, ANY_PORTAL, offlineController.listPackages);
router.get('/packages/chapter/:documentId', requireAuth, ANY_PORTAL, offlineController.downloadChapterPackage);
router.get('/packages/lab/:experimentId', requireAuth, requireRole('student'), offlineController.downloadLabPackage);
router.get('/packages/skill-lab', requireAuth, requireRole('student'), offlineController.downloadSkillLabPackage);

// Common Synchronization Engine Endpoints
router.post('/sync', requireAuth, requireCsrf, ANY_PORTAL, offlineController.syncBatch);
router.get('/sync/history', requireAuth, ANY_PORTAL, offlineController.getSyncHistory);

module.exports = router;
