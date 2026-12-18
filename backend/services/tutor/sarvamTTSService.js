const config = require('../../config/env');
const { AppError } = require('../../utils/errors');
const { toSarvamTtsLanguageCode } = require('../voice/sarvamVoiceService');
const { toNaturalVoiceText } = require('./groqTutorService');

function mapTutorLanguageForTts(lang) {
  const key = String(lang || 'en').trim().toLowerCase();
  if (key === 'hinglish') return 'hi-IN';
  return toSarvamTtsLanguageCode(key);
}

/**
 * Backend-only Sarvam Bulbul TTS proxy with clean natural-speech sanitization,
 * configurable pace, timeout handling, and strict non-exposure of SARVAM_API_KEY.
 */
async function synthesizeTutorSpeech({ text, language = 'en', pace = 1.0 }) {
  if (!config.sarvam.isConfigured) {
    throw new AppError('Sarvam Text-to-Speech is not configured. Text explanation remains available.', 503, 'SARVAM_NOT_CONFIGURED');
  }

  const cleanText = toNaturalVoiceText(text).slice(0, 2400);
  if (!cleanText) {
    throw new AppError('Text is required for tutor speech synthesis.', 400, 'EMPTY_TTS_TEXT');
  }

  const languageCode = mapTutorLanguageForTts(language);
  const safePace = Math.min(1.5, Math.max(0.7, Number(pace) || 1.0));
  const model = config.sarvam.ttsModel || 'bulbul:v4-flash';
  const speaker = config.sarvam.ttsSpeaker || 'aparna_hi_customer';

  let res;
  try {
    res = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: {
        'api-subscription-key': config.sarvam.apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        text: cleanText,
        language_code: languageCode,
        model,
        speaker,
        pace: safePace
      }),
      signal: AbortSignal.timeout(config.sarvam.timeoutMs || 25000)
    });
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    throw new AppError(
      isTimeout ? 'Sarvam TTS timed out. Read the text explanation while audio recovers.' : 'Sarvam TTS service unreachable. Text explanation remains available.',
      isTimeout ? 504 : 502,
      isTimeout ? 'SARVAM_TTS_TIMEOUT' : 'SARVAM_TTS_ERROR'
    );
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new AppError(`Sarvam TTS failed (${res.status}). ${errText.slice(0, 160)}`, 502, 'SARVAM_TTS_ERROR');
  }

  const data = await res.json();
  const audioBase64 = Array.isArray(data.audios) ? data.audios[0] : (data.audio || null);
  if (!audioBase64) {
    throw new AppError('Sarvam TTS returned no audio payload.', 502, 'SARVAM_EMPTY_AUDIO');
  }

  return {
    audioBase64,
    mimeType: 'audio/wav',
    model,
    speaker,
    languageCode,
    voiceTextUsed: cleanText
  };
}

module.exports = {
  synthesizeTutorSpeech,
  mapTutorLanguageForTts
};
