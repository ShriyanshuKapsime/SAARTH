const express = require('express');
const translateController = require('../controllers/translateController');
const { translateLimiter } = require('../middleware/rateLimit');

const router = express.Router();

router.get('/languages', translateController.getSupportedLanguages);
router.post('/batch', translateLimiter, translateController.translateBatch);

module.exports = router;
