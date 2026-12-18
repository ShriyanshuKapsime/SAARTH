const config = require('../../config/env');
const { AppError } = require('../../utils/errors');
const {
  toSarvamLanguageCode,
  normalizeLanguageCode,
  detectScriptLanguage
} = require('../voice/sarvamVoiceService');

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/opus',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/flac',
  'audio/aac'
]);

const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const MAX_AUDIO_DURATION_SEC = 35;

function normalizeDetectedLang(sarvamCode, transcript = '', requestedLang = 'unknown') {
  const hint = normalizeLanguageCode(sarvamCode || requestedLang, 'en');
  const scriptLang = detectScriptLanguage(transcript, hint);
  if (scriptLang) return scriptLang;

  const req = String(requestedLang || '').trim().toLowerCase();
  if (req === 'hinglish') return 'hinglish';

  const normalized = normalizeLanguageCode(sarvamCode || requestedLang, '');
  if (normalized) return normalized;
  return 'en';
}

function validateUploadedAudio({ fileBuffer, mimeType, durationSec = null }) {
  if (!fileBuffer || !Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
    throw new AppError('Audio recording buffer is required.', 400, 'EMPTY_AUDIO');
  }
  if (fileBuffer.length > MAX_AUDIO_BYTES) {
    throw new AppError('Audio clip exceeds 4 MB limit. Please keep voice turns concise.', 400, 'AUDIO_TOO_LARGE');
  }
  const cleanMime = String(mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
  if (!ALLOWED_AUDIO_MIMES.has(cleanMime)) {
    throw new AppError(`Unsupported audio format (${cleanMime}).`, 400, 'INVALID_AUDIO_FORMAT');
  }
  if (durationSec != null && Number.isFinite(Number(durationSec)) && Number(durationSec) > MAX_AUDIO_DURATION_SEC) {
    throw new AppError(`Voice clip exceeds ${MAX_AUDIO_DURATION_SEC}s Sarvam REST limit.`, 400, 'AUDIO_TOO_LONG');
  }
  return cleanMime;
}

/**
 * Backend-only Sarvam Saaras STT service with timeout, validation, and language preservation.
 * Raw audio buffers stay strictly in memory for the single request and are never stored on disk.
 */
async function transcribeTutorSpeech({
  fileBuffer,
  filename = 'tutor_voice.webm',
  mimeType = 'audio/webm',
  language = 'unknown',
  durationSec = null
}) {
  const cleanMime = validateUploadedAudio({ fileBuffer, mimeType, durationSec });

  if (!config.sarvam.isConfigured) {
    throw new AppError('Sarvam Speech-to-Text is not configured. Please use text input.', 503, 'SARVAM_NOT_CONFIGURED');
  }

  const form = new FormData();
  const blob = new Blob([fileBuffer], { type: cleanMime });
  form.append('file', blob, filename);
  form.append('model', config.sarvam.sttModel || 'saaras:v4');

  const reqLang = String(language || 'unknown').trim().toLowerCase();
  const useCodemix = reqLang === 'hinglish' || reqLang === 'unknown' || reqLang === 'auto';
  form.append('mode', useCodemix ? 'codemix' : 'transcribe');
  if (reqLang && reqLang !== 'unknown' && reqLang !== 'auto' && reqLang !== 'hinglish') {
    form.append('language_code', toSarvamLanguageCode(reqLang));
  }

  let res;
  try {
    res = await fetch('https://api.sarvam.ai/speech-to-text', {
      method: 'POST',
      headers: {
        'api-subscription-key': config.sarvam.apiKey
      },
      body: form,
      signal: AbortSignal.timeout(config.sarvam.timeoutMs || 25000)
    });
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    throw new AppError(
      isTimeout ? 'Sarvam STT timed out. Please retry or type your question.' : 'Sarvam STT service unreachable. Text mode remains active.',
      isTimeout ? 504 : 502,
      isTimeout ? 'SARVAM_STT_TIMEOUT' : 'SARVAM_STT_ERROR'
    );
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new AppError(`Sarvam STT failed (${res.status}). ${errText.slice(0, 160)}`, 502, 'SARVAM_STT_ERROR');
  }

  const data = await res.json();
  const transcript = String(data.transcript || data.text || '').trim();
  const detectedLanguage = normalizeDetectedLang(data.language_code, transcript, reqLang);

  return {
    transcript,
    detectedLanguage,
    languageCode: data.language_code || toSarvamLanguageCode(detectedLanguage),
    model: config.sarvam.sttModel || 'saaras:v4'
  };
}

module.exports = {
  ALLOWED_AUDIO_MIMES,
  MAX_AUDIO_BYTES,
  MAX_AUDIO_DURATION_SEC,
  normalizeDetectedLang,
  validateUploadedAudio,
  transcribeTutorSpeech
};
