const { AppError, sendSuccess } = require('../utils/errors');
const {
  INDIAN_LANGUAGES,
  translateBatchContextually
} = require('../services/translation/contextualTranslatorService');

async function getSupportedLanguages(req, res) {
  return sendSuccess(res, 200, {
    defaultLanguage: 'en',
    languages: INDIAN_LANGUAGES
  });
}

async function translateBatch(req, res, next) {
  try {
    const {
      texts = [],
      targetLanguage = 'en',
      sourceLanguage = 'en',
      pageContext = 'site'
    } = req.body || {};

    if (!Array.isArray(texts) || texts.length === 0) {
      throw new AppError('Texts array is required for translation.', 400, 'EMPTY_TRANSLATION_INPUT');
    }

    const result = await translateBatchContextually({
      texts,
      targetLanguage,
      sourceLanguage,
      pageContext
    });

    return sendSuccess(res, 200, result);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getSupportedLanguages,
  translateBatch
};
