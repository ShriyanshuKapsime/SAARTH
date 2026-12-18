const config = require('../../config/env');
const { AppError } = require('../../utils/errors');

const SARVAM_LANGUAGES = [
  { code: 'en', sarvamCode: 'en-IN', ttsCode: 'en-IN', name: 'English', nativeLabel: 'English', scriptDesc: 'English', ttsSupported: true },
  { code: 'hi', sarvamCode: 'hi-IN', ttsCode: 'hi-IN', name: 'Hindi', nativeLabel: 'हिन्दी (Hindi)', scriptDesc: 'Hindi in Devanagari script (हिन्दी)', ttsSupported: true },
  { code: 'hinglish', sarvamCode: 'hi-IN', ttsCode: 'hi-IN', name: 'Hinglish', nativeLabel: 'Hinglish (Hindi + English)', scriptDesc: 'natural conversational Hinglish (Roman script Hindi + English academic terms)', ttsSupported: true },
  { code: 'kn', sarvamCode: 'kn-IN', ttsCode: 'kn-IN', name: 'Kannada', nativeLabel: 'ಕನ್ನಡ (Kannada)', scriptDesc: 'Kannada script (ಕನ್ನಡ)', ttsSupported: true },
  { code: 'ta', sarvamCode: 'ta-IN', ttsCode: 'ta-IN', name: 'Tamil', nativeLabel: 'தமிழ் (Tamil)', scriptDesc: 'Tamil script (தமிழ்)', ttsSupported: true },
  { code: 'te', sarvamCode: 'te-IN', ttsCode: 'te-IN', name: 'Telugu', nativeLabel: 'తెలుగు (Telugu)', scriptDesc: 'Telugu script (తెలుగు)', ttsSupported: true },
  { code: 'ml', sarvamCode: 'ml-IN', ttsCode: 'ml-IN', name: 'Malayalam', nativeLabel: 'മലയാളം (Malayalam)', scriptDesc: 'Malayalam script (മലയാളം)', ttsSupported: true },
  { code: 'mr', sarvamCode: 'mr-IN', ttsCode: 'mr-IN', name: 'Marathi', nativeLabel: 'मराठी (Marathi)', scriptDesc: 'Marathi in Devanagari script (मराठी)', ttsSupported: true },
  { code: 'bn', sarvamCode: 'bn-IN', ttsCode: 'bn-IN', name: 'Bengali', nativeLabel: 'বাংলা (Bengali)', scriptDesc: 'Bengali script (বাংলা)', ttsSupported: true },
  { code: 'gu', sarvamCode: 'gu-IN', ttsCode: 'gu-IN', name: 'Gujarati', nativeLabel: 'ગુજરાતી (Gujarati)', scriptDesc: 'Gujarati script (ગુજરાતી)', ttsSupported: true },
  { code: 'pa', sarvamCode: 'pa-IN', ttsCode: 'pa-IN', name: 'Punjabi', nativeLabel: 'ਪੰਜਾਬੀ (Punjabi)', scriptDesc: 'Punjabi in Gurmukhi script (ਪੰਜਾਬੀ)', ttsSupported: true },
  { code: 'or', sarvamCode: 'od-IN', ttsCode: 'od-IN', name: 'Odia', nativeLabel: 'ଓଡ଼ିଆ (Odia)', scriptDesc: 'Odia script (ଓଡ଼ିଆ)', ttsSupported: true },
  { code: 'as', sarvamCode: 'as-IN', ttsCode: 'bn-IN', name: 'Assamese', nativeLabel: 'অসমীয়া (Assamese)', scriptDesc: 'Assamese script (অসমীয়া)', ttsSupported: false },
  { code: 'ur', sarvamCode: 'ur-IN', ttsCode: 'hi-IN', name: 'Urdu', nativeLabel: 'اردو (Urdu)', scriptDesc: 'Urdu script (اردو)', ttsSupported: false },
  { code: 'ne', sarvamCode: 'ne-IN', ttsCode: 'hi-IN', name: 'Nepali', nativeLabel: 'नेपाली (Nepali)', scriptDesc: 'Nepali in Devanagari script', ttsSupported: false },
  { code: 'kok', sarvamCode: 'kok-IN', ttsCode: 'mr-IN', name: 'Konkani', nativeLabel: 'कोंकणी (Konkani)', scriptDesc: 'Konkani in Devanagari script', ttsSupported: false },
  { code: 'sa', sarvamCode: 'sa-IN', ttsCode: 'hi-IN', name: 'Sanskrit', nativeLabel: 'संस्कृतम् (Sanskrit)', scriptDesc: 'Sanskrit in Devanagari script', ttsSupported: false }
];

const LANG_META_BY_CODE = new Map(SARVAM_LANGUAGES.map((l) => [l.code, l]));

const ALIAS_TO_CODE = {
  en: 'en', english: 'en', 'en-in': 'en',
  hi: 'hi', hindi: 'hi', 'hi-in': 'hi', 'हिन्दी': 'hi', 'हिंदी': 'hi',
  hinglish: 'hinglish',
  kn: 'kn', kannada: 'kn', 'kn-in': 'kn', 'ಕನ್ನಡ': 'kn',
  ta: 'ta', tamil: 'ta', 'ta-in': 'ta', 'தமிழ்': 'ta',
  te: 'te', telugu: 'te', 'te-in': 'te', 'తెలుగు': 'te',
  ml: 'ml', malayalam: 'ml', 'ml-in': 'ml', 'മലയാളം': 'ml',
  mr: 'mr', marathi: 'mr', 'mr-in': 'mr', 'मराठी': 'mr',
  bn: 'bn', bengali: 'bn', bangla: 'bn', 'bn-in': 'bn', 'বাংলা': 'bn',
  gu: 'gu', gujarati: 'gu', 'gu-in': 'gu', 'ગુજરાતી': 'gu',
  pa: 'pa', punjabi: 'pa', 'pa-in': 'pa', 'ਪੰਜਾਬੀ': 'pa',
  or: 'or', od: 'or', odia: 'or', oriya: 'or', 'od-in': 'or', 'or-in': 'or', 'ଓଡ଼ିଆ': 'or',
  as: 'as', assamese: 'as', 'as-in': 'as', 'অসমীয়া': 'as',
  ur: 'ur', urdu: 'ur', 'ur-in': 'ur', 'اردو': 'ur',
  ne: 'ne', nepali: 'ne', 'ne-in': 'ne',
  kok: 'kok', konkani: 'kok', 'kok-in': 'kok',
  sa: 'sa', sanskrit: 'sa', 'sa-in': 'sa'
};

const LANG_BCP47_MAP = Object.fromEntries(
  SARVAM_LANGUAGES.flatMap((item) => [
    [item.code, item.sarvamCode],
    [item.name.toLowerCase(), item.sarvamCode],
    [item.sarvamCode.toLowerCase(), item.sarvamCode]
  ])
);
LANG_BCP47_MAP.bangla = 'bn-IN';
LANG_BCP47_MAP.oriya = 'od-IN';
LANG_BCP47_MAP.od = 'od-IN';
LANG_BCP47_MAP['or-in'] = 'od-IN';
LANG_BCP47_MAP['हिन्दी'] = 'hi-IN';
LANG_BCP47_MAP['हिंदी'] = 'hi-IN';
LANG_BCP47_MAP['ಕನ್ನಡ'] = 'kn-IN';

const DEVANAGARI_HINT_CODES = new Set(['mr', 'ne', 'kok', 'sa']);
const BENGALI_SCRIPT_HINT_CODES = new Set(['as']);

function normalizeLanguageCode(lang, fallback = 'en') {
  const key = String(lang || '').trim().toLowerCase();
  if (!key || key === 'auto' || key === 'unknown') return fallback;
  if (ALIAS_TO_CODE[key]) return ALIAS_TO_CODE[key];
  const base = key.split(/[-_\s(]/)[0];
  if (ALIAS_TO_CODE[base]) return ALIAS_TO_CODE[base];
  return fallback;
}

function getSarvamLanguageMeta(lang) {
  const code = normalizeLanguageCode(lang, 'en');
  return LANG_META_BY_CODE.get(code) || LANG_META_BY_CODE.get('en');
}

function detectScriptLanguage(text = '', hintLang = 'en') {
  const s = String(text || '');
  const normalizedHint = normalizeLanguageCode(hintLang, 'en');

  if (/[\u0C80-\u0CFF]/.test(s)) return 'kn';
  if (/[\u0B80-\u0BFF]/.test(s)) return 'ta';
  if (/[\u0C00-\u0C7F]/.test(s)) return 'te';
  if (/[\u0D00-\u0D7F]/.test(s)) return 'ml';
  if (/[\u0A80-\u0AFF]/.test(s)) return 'gu';
  if (/[\u0A00-\u0A7F]/.test(s)) return 'pa';
  if (/[\u0B00-\u0B7F]/.test(s)) return 'or';
  if (/[\u0600-\u06FF]/.test(s)) return 'ur';
  if (/[\u0980-\u09FF]/.test(s)) {
    return BENGALI_SCRIPT_HINT_CODES.has(normalizedHint) ? normalizedHint : 'bn';
  }
  if (/[\u0900-\u097F]/.test(s)) {
    return DEVANAGARI_HINT_CODES.has(normalizedHint) ? normalizedHint : 'hi';
  }
  return null;
}

const REQUESTED_LANG_PATTERNS = [
  ['hinglish', /\bhinglish\b/i],
  ['kn', /(?:(?:^|[\s,])(?:in|speak|reply|explain|teach|answer|talk|say|use|switch\s+to|change\s+to|write)\s+(?:me\s+|this\s+|it\s+|the\s+|answer\s+)?(?:in\s+)?|(?:में|mein|me|ನಲ್ಲಿ|ದಲ್ಲಿ|bhasha|language)\s+)(?:kannada|कन्न[डड़]़?ा?|ಕನ್ನಡ)(?:$|[\s.,?!]|ದಲ್ಲಿ|ನಲ್ಲಿ)|(?:^|[\s,])(?:kannada|कन्न[डड़]़?ा?|ಕನ್ನಡ)(?:\s*(?:mein|me|में|पर|bhasha|language|ದಲ್ಲಿ|ನಲ್ಲಿ|script|समझा)|ದಲ್ಲಿ|ನಲ್ಲಿ|ಕ್ಕೆ|ದಲ್ಲೇ)/i],
  ['ta', /(?:(?:^|[\s,])(?:in|speak|reply|explain|teach|answer|talk|say|use|switch\s+to|change\s+to|write)\s+(?:me\s+|this\s+|it\s+|the\s+|answer\s+)?(?:in\s+)?|(?:में|mein|me|il)\s+)(?:tamil|तमिल|தமிழ்)(?:$|[\s.,?!]|ில்)|(?:^|[\s,])(?:tamil|तमिल|தமிழ்)(?:\s*(?:mein|me|में|पर|bhasha|language|il)|ில்|ல)/i],
  ['te', /(?:(?:^|[\s,])(?:in|speak|reply|explain|teach|answer|talk|say|use|switch\s+to|change\s+to|write)\s+(?:me\s+|this\s+|it\s+|the\s+|answer\s+)?(?:in\s+)?|(?:में|mein|me|lo)\s+)(?:telugu|तेलुग[ुू]|తెలుగు)(?:$|[\s.,?!]|లో)|(?:^|[\s,])(?:telugu|तेलुग[ुू]|తెలుగు)(?:\s*(?:mein|me|में|पर|bhasha|language|lo)|లో)/i],
  ['ml', /(?:(?:^|[\s,])(?:in|speak|reply|explain|teach|answer|talk|say|use|switch\s+to|change\s+to|write)\s+(?:me\s+|this\s+|it\s+|the\s+|answer\s+)?(?:in\s+)?|(?:में|mein|me|il)\s+)(?:malayalam|मलयालम|മലയാളം)(?:$|[\s.,?!]|ത്തിൽ)|(?:^|[\s,])(?:malayalam|मलयालम|മലയാളം)(?:\s*(?:mein|me|में|bhasha|language|il)|ത്തിൽ)/i],
  ['mr', /(?:(?:^|[\s,])(?:in|speak|reply|explain|teach|answer|talk|say|use|switch\s+to|change\s+to|write)\s+(?:me\s+|this\s+|it\s+|the\s+|answer\s+)?(?:in\s+)?|(?:में|mein|me|madhe)\s+)(?:marathi|मराठी)(?:$|[\s.,?!]|त|मध्ये)|(?:^|[\s,])(?:marathi|मराठी)(?:\s*(?:mein|me|में|madhe|madhye|bhasha|language)|त|मध्ये)/i],
  ['bn', /(?:(?:^|[\s,])(?:in|speak|reply|explain|teach|answer|talk|say|use|switch\s+to|change\s+to|write)\s+(?:me\s+|this\s+|it\s+|the\s+|answer\s+)?(?:in\s+)?|(?:में|mein|me)\s+)(?:bengali|bangla|बंगाल[िी]|बंगला|बांग्ला|বাংলা)(?:$|[\s.,?!]|য়|তে)|(?:^|[\s,])(?:bengali|bangla|बंगाल[िी]|बंगला|बांग्ला|বাংলা)(?:\s*(?:mein|me|में|te|bhasha|language)|য়|তে)/i],
  ['gu', /(?:(?:^|[\s,])(?:in|speak|reply|explain|teach|answer|talk|say|use|switch\s+to|change\s+to|write)\s+(?:me\s+|this\s+|it\s+|the\s+|answer\s+)?(?:in\s+)?|(?:में|mein|me|ma)\s+)(?:gujarati|गुजरात[िी]|ગુજરાતી)(?:$|[\s.,?!]|માં)|(?:^|[\s,])(?:gujarati|गुजरात[िी]|ગુજરાતી)(?:\s*(?:mein|me|में|ma|bhasha|language)|માં)/i],
  ['pa', /(?:(?:^|[\s,])(?:in|speak|reply|explain|teach|answer|talk|say|use|switch\s+to|change\s+to|write)\s+(?:me\s+|this\s+|it\s+|the\s+|answer\s+)?(?:in\s+)?|(?:में|mein|me)\s+)(?:punjabi|पंजाब[िी]|ਪੰਜਾਬੀ)|(?:^|[\s,])(?:punjabi|पंजाब[िी]|ਪੰਜਾਬੀ)\s*(?:mein|me|में|vich|bhasha|language|ਵਿੱਚ)/i],
  ['or', /(?:(?:^|[\s,])(?:in|speak|reply|explain|teach|answer|talk|say|use|switch\s+to|change\s+to|write)\s+(?:me\s+|this\s+|it\s+|the\s+|answer\s+)?(?:in\s+)?|(?:में|mein|me)\s+)(?:odia|oriya|[ओउ][डड़]़िया|ଓଡ଼ିଆ)|(?:^|[\s,])(?:odia|oriya|[ओउ][डड़]़िया|ଓଡ଼ିଆ)(?:\s*(?:mein|me|में|re|bhasha|language)|ରେ)/i],
  ['hi', /(?:(?:^|[\s,])(?:in|speak|reply|explain|teach|answer|talk|say|use|switch\s+to|change\s+to|write)\s+(?:me\s+|this\s+|it\s+|the\s+|answer\s+)?(?:in\s+)?)(?:hindi|हिन्द[िी]|हिंदी)(?:$|[\s.,?!])|(?:^|[\s,])(?:hindi|हिन्द[िी]|हिंदी)\s*(?:mein|me|में|bhasha|language)/i],
  ['en', /(?:(?:^|[\s,])(?:in|speak|reply|explain|teach|answer|talk|say|use|switch\s+to|change\s+to|write)\s+(?:me\s+|this\s+|it\s+|the\s+|answer\s+)?(?:in\s+)?|(?:में|mein|me)\s+)(?:english|अंग्रेज[िी]|अँग्रेज[िी]|ಇಂಗ್ಲಿಷ್|इंग्लिश)(?:$|[\s.,?!])|(?:^|[\s,])(?:english|अंग्रेज[िी]|अँग्रेज[िी]|इंग्लिश|ಇಂಗ್ಲಿಷ್)\s*(?:mein|me|में|ನಲ್ಲಿ|bhasha|language)/i]
];

function detectRequestedLanguage(text = '') {
  const s = String(text || '').trim();
  if (!s) return null;
  for (const [code, re] of REQUESTED_LANG_PATTERNS) {
    if (re.test(s)) return code;
  }
  return null;
}

function toSarvamLanguageCode(lang) {
  const key = String(lang || 'en').trim().toLowerCase();
  if (key === 'hinglish') return 'hi-IN';
  const meta = getSarvamLanguageMeta(key);
  if (meta?.sarvamCode) return meta.sarvamCode;
  if (/^[a-z]{2,3}-in$/i.test(key)) return `${key.split('-')[0].toLowerCase()}-IN`;
  return LANG_BCP47_MAP[key] || 'en-IN';
}

function toSarvamTtsLanguageCode(lang) {
  const key = String(lang || 'en').trim().toLowerCase();
  if (key === 'hinglish') return 'hi-IN';
  const meta = getSarvamLanguageMeta(key);
  return meta?.ttsCode || 'en-IN';
}

/**
 * Generates spoken TTS audio using Sarvam Bulbul.
 * Only called on explicit student voice request (never automatically).
 */
async function synthesizeSpeech({ text, language = 'en' }) {
  if (!config.sarvam.isConfigured) {
    throw new AppError('Sarvam voice service is not configured.', 503, 'SARVAM_NOT_CONFIGURED');
  }
  const cleanText = String(text || '').trim().slice(0, 2400);
  if (!cleanText) {
    throw new AppError('Text is required for speech synthesis.', 400, 'EMPTY_TTS_TEXT');
  }

  const languageCode = toSarvamTtsLanguageCode(language);
  const res = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: {
      'api-subscription-key': config.sarvam.apiKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      text: cleanText,
      language_code: languageCode,
      model: config.sarvam.ttsModel,
      speaker: config.sarvam.ttsSpeaker
    })
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new AppError(`Sarvam TTS request failed (${res.status}). ${errText.slice(0, 180)}`, 502, 'SARVAM_TTS_ERROR');
  }

  const data = await res.json();
  const base64Audio = Array.isArray(data.audios) ? data.audios[0] : (data.audio || null);
  if (!base64Audio) {
    throw new AppError('Sarvam TTS returned no audio payload.', 502, 'SARVAM_EMPTY_AUDIO');
  }

  return {
    audioBase64: base64Audio,
    mimeType: 'audio/wav',
    model: config.sarvam.ttsModel,
    speaker: config.sarvam.ttsSpeaker,
    languageCode
  };
}

/**
 * Transcribes student voice audio clip using Sarvam Saaras.
 */
async function transcribeSpeech({ fileBuffer, filename = 'response.webm', mimeType = 'audio/webm', language = 'unknown' }) {
  if (!config.sarvam.isConfigured) {
    throw new AppError('Sarvam voice service is not configured.', 503, 'SARVAM_NOT_CONFIGURED');
  }
  if (!fileBuffer || !Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
    throw new AppError('Audio file buffer is required.', 400, 'EMPTY_AUDIO');
  }

  const form = new FormData();
  const blob = new Blob([fileBuffer], { type: mimeType || 'audio/webm' });
  form.append('file', blob, filename);
  form.append('model', config.sarvam.sttModel);
  const reqLang = String(language || 'unknown').trim().toLowerCase();
  const isAuto = !reqLang || reqLang === 'unknown' || reqLang === 'auto' || reqLang === 'hinglish';
  form.append('mode', isAuto ? 'codemix' : 'transcribe');
  if (!isAuto) {
    form.append('language_code', toSarvamLanguageCode(reqLang));
  }

  const res = await fetch('https://api.sarvam.ai/speech-to-text', {
    method: 'POST',
    headers: {
      'api-subscription-key': config.sarvam.apiKey
    },
    body: form
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new AppError(`Sarvam STT request failed (${res.status}). ${errText.slice(0, 180)}`, 502, 'SARVAM_STT_ERROR');
  }

  const data = await res.json();
  const transcript = String(data.transcript || data.text || '').trim();
  const scriptLang = detectScriptLanguage(transcript, reqLang);
  const detectedLanguage = scriptLang || normalizeLanguageCode(data.language_code || reqLang, 'en');

  return {
    transcript,
    detectedLanguage,
    languageCode: data.language_code || toSarvamLanguageCode(detectedLanguage),
    model: config.sarvam.sttModel
  };
}

module.exports = {
  SARVAM_LANGUAGES,
  normalizeLanguageCode,
  getSarvamLanguageMeta,
  detectScriptLanguage,
  detectRequestedLanguage,
  toSarvamLanguageCode,
  toSarvamTtsLanguageCode,
  synthesizeSpeech,
  transcribeSpeech
};
