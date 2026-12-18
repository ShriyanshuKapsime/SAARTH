const config = require('../../config/env');
const { AppError } = require('../../utils/errors');
const { toSarvamLanguageCode, toSarvamTtsLanguageCode } = require('../voice/sarvamVoiceService');
const { normalizeDetectedLang, validateUploadedAudio } = require('../tutor/sarvamSTTService');
const { toNaturalVoiceText } = require('../tutor/groqTutorService');

function mapSarthiTtsLang(lang) {
  const key = String(lang || 'en').trim().toLowerCase();
  if (key === 'hinglish') return 'hi-IN';
  return toSarvamTtsLanguageCode(key);
}

/**
 * Sarthi's dedicated Sarvam Saaras STT proxy.
 * Strictly uses SARVAM_VOICE_AGENT_API_KEY and NEVER falls back to SARVAM_API_KEY.
 */
async function transcribeAgentSpeech({
  fileBuffer,
  filename = 'sarthi_voice.webm',
  mimeType = 'audio/webm',
  language = 'unknown',
  durationSec = null
}) {
  const cleanMime = validateUploadedAudio({ fileBuffer, mimeType, durationSec });

  const agentKey = String(config.sarthi.sarvamApiKey || '').trim();
  if (!agentKey) {
    throw new AppError(
      'Sarthi voice credential (SARVAM_VOICE_AGENT_API_KEY) is not configured. Please use text input or ask an admin to configure the key.',
      503,
      'SARTHI_SARVAM_NOT_CONFIGURED'
    );
  }

  const form = new FormData();
  const blob = new Blob([fileBuffer], { type: cleanMime });
  form.append('file', blob, filename);
  form.append('model', config.sarthi.sttModel || 'saaras:v4');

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
        'api-subscription-key': agentKey
      },
      body: form,
      signal: AbortSignal.timeout(config.sarvam.timeoutMs || 25000)
    });
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    throw new AppError(
      isTimeout ? 'Sarthi speech recognition timed out. Please try a shorter clip or type your command.' : 'Sarthi speech service unreachable. Typed commands remain available.',
      isTimeout ? 504 : 502,
      isTimeout ? 'SARTHI_STT_TIMEOUT' : 'SARTHI_STT_ERROR'
    );
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new AppError(`Sarthi Saaras STT failed (${res.status}). ${errText.slice(0, 140)}`, 502, 'SARTHI_STT_ERROR');
  }

  const data = await res.json();
  const transcript = String(data.transcript || '').trim();
  const detectedLanguage = normalizeDetectedLang(data.language_code, transcript, reqLang);

  return {
    transcript,
    detectedLanguage,
    sarvamLanguageCode: data.language_code || null,
    model: config.sarthi.sttModel || 'saaras:v4'
  };
}

/**
 * Sarthi's dedicated Sarvam Bulbul TTS proxy.
 * Strictly uses SARVAM_VOICE_AGENT_API_KEY and NEVER reads internal JSON or tool identifiers aloud.
 */
async function synthesizeAgentSpeech({ text, language = 'en', pace = 1.0 }) {
  const agentKey = String(config.sarthi.sarvamApiKey || '').trim();
  if (!agentKey) {
    throw new AppError(
      'Sarthi voice credential (SARVAM_VOICE_AGENT_API_KEY) is not configured. Textual responses remain available.',
      503,
      'SARTHI_SARVAM_NOT_CONFIGURED'
    );
  }

  const cleanText = toNaturalVoiceText(String(text || '').replace(/\{[\s\S]*\}/g, '')).slice(0, 2200);
  if (!cleanText) {
    throw new AppError('Spoken response text is empty.', 400, 'EMPTY_TTS_TEXT');
  }

  const languageCode = mapSarthiTtsLang(language);
  const safePace = Math.min(1.45, Math.max(0.75, Number(pace) || 1.0));
  const model = config.sarthi.ttsModel || 'bulbul:v4-flash';
  const speaker = config.sarthi.ttsSpeaker || 'aparna_hi_customer';

  let res;
  try {
    res = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: {
        'api-subscription-key': agentKey,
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
      isTimeout ? 'Sarthi speech synthesis timed out. Read text response instead.' : 'Sarthi TTS unreachable. Read text response instead.',
      isTimeout ? 504 : 502,
      isTimeout ? 'SARTHI_TTS_TIMEOUT' : 'SARTHI_TTS_ERROR'
    );
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new AppError(`Sarthi Bulbul TTS failed (${res.status}). ${errText.slice(0, 140)}`, 502, 'SARTHI_TTS_ERROR');
  }

  const data = await res.json();
  const audioBase64 = Array.isArray(data.audios) ? data.audios[0] : (data.audio || null);
  if (!audioBase64) {
    throw new AppError('Sarthi TTS returned no audio payload.', 502, 'SARTHI_EMPTY_AUDIO');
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
  transcribeAgentSpeech,
  synthesizeAgentSpeech
};
