const express = require('express');
const documentController = require('../controllers/documentController');
const { requireAuth, requireCsrf, requireRole } = require('../middleware/auth');
const { uploadDocumentPdfMiddleware } = require('../middleware/upload');

const router = express.Router();

router.post(
  '/upload',
  requireAuth,
  requireCsrf,
  requireRole('school_admin', 'teacher', 'student'),
  uploadDocumentPdfMiddleware.single('document'),
  documentController.uploadDocument
);

router.get('/', requireAuth, documentController.listAccessibleDocuments);
router.get('/:documentId', requireAuth, documentController.getDocumentDetail);
router.get('/:documentId/status', requireAuth, documentController.getDocumentStatus);
router.get('/:documentId/pages', requireAuth, documentController.getDocumentPages);
router.get('/:documentId/structure', requireAuth, documentController.getDocumentStructure);
router.get('/:documentId/graph', requireAuth, documentController.getDocumentGraph);
router.get('/:documentId/chapter-workspace', requireAuth, documentController.getChapterWorkspace);
router.get('/:documentId/subtopics/:subtopicId', requireAuth, documentController.getSubtopicWorkspace);
router.post('/:documentId/subtopics/:subtopicId/progress', requireAuth, requireCsrf, requireRole('student'), documentController.updateStudentSubtopicProgress);
router.get('/:documentId/subtopics/:subtopicId/quiz', requireAuth, requireRole('student'), documentController.getSubtopicQuiz);
router.post('/:documentId/subtopics/:subtopicId/quiz/submit', requireAuth, requireCsrf, requireRole('student'), documentController.submitSubtopicQuizHandler);
router.post('/:documentId/subtopics/:subtopicId/tutor', requireAuth, requireCsrf, requireRole('student'), documentController.askSubtopicAiTutor);
router.post('/:documentId/subtopics/:subtopicId/effectiveness', requireAuth, requireCsrf, requireRole('student'), documentController.recordSubtopicEffectiveness);
router.get('/:documentId/views', requireAuth, documentController.getDocumentPedagogicalViews);
router.get('/:documentId/learning-blocks', requireAuth, documentController.getDocumentLearningBlocks);
router.get('/:documentId/template', requireAuth, documentController.getDocumentTemplate);
router.get('/:documentId/diagrams/:filename', requireAuth, documentController.serveDiagramImage);
router.get('/:documentId/topics', requireAuth, documentController.getDocumentTopics);
router.get('/:documentId/chunks', requireAuth, documentController.getDocumentChunks);

router.patch('/:documentId/review', requireAuth, requireCsrf, documentController.reviewDocumentMappings);
router.patch('/:documentId/learning-blocks/:blockId', requireAuth, requireCsrf, requireRole('teacher', 'school_admin'), documentController.updateOrReviewLearningBlock);
router.post('/:documentId/learning-blocks/:blockId/audio', requireAuth, requireCsrf, requireRole('teacher', 'school_admin'), documentController.generateLearningBlockAudio);
router.get('/:documentId/learning-blocks/:blockId/audio', requireAuth, documentController.serveLearningBlockAudio);
router.post('/:documentId/learning-blocks/approve-all', requireAuth, requireCsrf, requireRole('teacher', 'school_admin'), documentController.approveDocumentLearningBlocks);
router.post('/:documentId/learning-blocks/regenerate', requireAuth, requireCsrf, requireRole('teacher', 'school_admin'), documentController.regenerateDocumentLearningBlocks);
router.post('/:documentId/retry', requireAuth, requireCsrf, documentController.retryDocumentProcessing);
router.delete('/:documentId', requireAuth, requireCsrf, documentController.deleteDocument);

module.exports = router;
