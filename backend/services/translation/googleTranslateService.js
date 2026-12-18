const fs = require('fs');
const path = require('path');
const config = require('../../config/env');
const { AppError } = require('../../utils/errors');

const LANG_NAME_TO_ISO = {
  en: 'en', english: 'en', 'en-in': 'en',
  hi: 'hi', hindi: 'hi', 'hi-in': 'hi', 'हिन्दी': 'hi', 'हिंदी': 'hi',
  kn: 'kn', kannada: 'kn', 'kn-in': 'kn', 'ಕನ್ನಡ': 'kn',
  ta: 'ta', tamil: 'ta', 'ta-in': 'ta', 'தமிழ்': 'ta',
  te: 'te', telugu: 'te', 'te-in': 'te', 'తెలుగు': 'te',
  mr: 'mr', marathi: 'mr', 'mr-in': 'mr', 'मराठी': 'mr',
  bn: 'bn', bengali: 'bn', bangla: 'bn', 'bn-in': 'bn', 'বাংলা': 'bn',
  gu: 'gu', gujarati: 'gu', 'gu-in': 'gu', 'ગુજરાતી': 'gu',
  pa: 'pa', punjabi: 'pa', 'pa-in': 'pa', 'ਪੰਜਾਬੀ': 'pa',
  ml: 'ml', malayalam: 'ml', 'ml-in': 'ml', 'മലയാളം': 'ml',
  or: 'or', odia: 'or', oriya: 'or', 'od-in': 'or', 'or-in': 'or',
  ur: 'ur', urdu: 'ur', 'ur-in': 'ur',
  as: 'as', assamese: 'as',
  fr: 'fr', french: 'fr',
  es: 'es', spanish: 'es',
  de: 'de', german: 'de'
};

// Bounded in-memory + disk-persisted translation cache to prevent repeat external calls & 429s
const translationCache = new Map();
const MAX_CACHE_ENTRIES = 8000;
const CACHE_FILE_PATH = path.resolve(__dirname, '../../../storage/cache/google_translate_cache.json');
let cacheLoaded = false;
let saveTimer = null;

function ensureCacheLoaded() {
  if (cacheLoaded) return;
  cacheLoaded = true;
  try {
    if (fs.existsSync(CACHE_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(CACHE_FILE_PATH, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        Object.entries(parsed).slice(0, MAX_CACHE_ENTRIES).forEach(([k, v]) => {
          if (typeof v === 'string' && v.trim()) translationCache.set(k, v);
        });
      }
    }
  } catch {
    // Ignore corrupt cache file cleanly
  }
}

function scheduleCacheSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(path.dirname(CACHE_FILE_PATH), { recursive: true });
      const obj = Object.fromEntries(translationCache.entries());
      fs.writeFileSync(CACHE_FILE_PATH, JSON.stringify(obj), 'utf8');
    } catch {
      // Ignore write failures silently
    }
  }, 600);
  if (typeof saveTimer.unref === 'function') saveTimer.unref();
}

function normalizeGoogleLangCode(lang) {
  const raw = String(lang || 'en').trim().toLowerCase();
  if (!raw) return 'en';
  if (LANG_NAME_TO_ISO[raw]) return LANG_NAME_TO_ISO[raw];
  const base = raw.split(/[-_\s(]/)[0];
  if (LANG_NAME_TO_ISO[base]) return LANG_NAME_TO_ISO[base];
  if (/^[a-z]{2,3}$/.test(base)) return base;
  return 'en';
}

function getCached(targetLang, sourceLang, text) {
  ensureCacheLoaded();
  return translationCache.get(`${sourceLang}:${targetLang}::${text}`);
}

function setCached(targetLang, sourceLang, text, translated) {
  if (!translated || (targetLang !== sourceLang && translated === text && /[a-zA-Z]{4,}/.test(text))) {
    return;
  }
  ensureCacheLoaded();
  if (translationCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = translationCache.keys().next().value;
    if (firstKey) translationCache.delete(firstKey);
  }
  translationCache.set(`${sourceLang}:${targetLang}::${text}`, translated);
  scheduleCacheSave();
}

async function translateViaMyMemory({ text, target, source = 'en' }) {
  const input = String(text || '').trim();
  if (!input || input.length > 480) return null;
  const src = source === 'auto' ? 'en' : source;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(input)}&langpair=${encodeURIComponent(`${src}|${target}`)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) return null;
  const data = await res.json();
  const tr = String(data?.responseData?.translatedText || '').trim();
  if (!tr || /^MYMEMORY WARNING/i.test(tr)) return null;
  return tr;
}

async function translateSingleGoogle({ text, targetLanguage, sourceLanguage = 'en' }) {
  const target = normalizeGoogleLangCode(targetLanguage);
  const source = sourceLanguage === 'auto' ? 'auto' : normalizeGoogleLangCode(sourceLanguage);
  const input = String(text ?? '');
  if (!input.trim() || (source !== 'auto' && target === source)) {
    return input;
  }

  const cached = getCached(target, source, input);
  if (cached !== undefined) return cached;

  // Prefer official Google Cloud Translation v2 if key configured
  if (config.google.hasTranslateKey) {
    const url = `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(config.google.translateApiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        q: input,
        target,
        ...(source !== 'auto' ? { source } : {}),
        format: 'text'
      }),
      signal: AbortSignal.timeout(12000)
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new AppError(`Google Cloud Translation failed (${res.status}): ${errBody.slice(0, 160)}`, 502, 'GOOGLE_TRANSLATE_ERROR');
    }
    const data = await res.json();
    const out = data?.data?.translations?.[0]?.translatedText || input;
    setCached(target, source, input, out);
    return out;
  }

  // Standard Google Translation API (client=gtx via POST)
  try {
    const formBody = new URLSearchParams({ sl: source, tl: target, q: input });
    const res = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&dt=t', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        Accept: 'application/json'
      },
      body: formBody,
      signal: AbortSignal.timeout(12000)
    });
    if (res.ok) {
      const data = await res.json();
      const segments = Array.isArray(data?.[0]) ? data[0] : [];
      const translated = segments.map((seg) => (Array.isArray(seg) ? seg[0] || '' : '')).join('').trim();
      if (translated) {
        setCached(target, source, input, translated);
        return translated;
      }
    }
  } catch {
    // Fall through to MyMemory fallback cleanly
  }

  // Resilient fallback if Google gtx throttles (HTTP 429)
  try {
    const mm = await translateViaMyMemory({ text: input, target, source });
    if (mm) {
      setCached(target, source, input, mm);
      return mm;
    }
  } catch {
    // Throw clean 502 below if both failed
  }

  throw new AppError('Translation providers temporarily unavailable.', 502, 'GOOGLE_TRANSLATE_ERROR');
}

const GTX_BATCH_MARKER = '@@SAARTH_B@@';

async function translateSliceViaGtxPost({ slice, target, source }) {
  const joined = slice.map((s) => String(s).replace(/\r?\n/g, ' ')).join(`\n${GTX_BATCH_MARKER}\n`);
  const formBody = new URLSearchParams({ sl: source, tl: target, q: joined });
  const res = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&dt=t', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      Accept: 'application/json'
    },
    body: formBody,
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) return null;
  const data = await res.json();
  const segments = Array.isArray(data?.[0]) ? data[0] : [];
  const full = segments.map((seg) => (Array.isArray(seg) ? seg[0] || '' : '')).join('');
  const parts = full.split(/\s*@@\s*SAARTH_B\s*@@\s*/i).map((p) => p.trim());
  if (parts.length !== slice.length) return null;
  return parts;
}

/**
 * Translates an array of UI/assessment strings via Google Translation API with true HTTP batching,
 * automatic MyMemory fallback on HTTP 429, deduplication & persistent caching.
 */
async function translateBatch({ texts = [], targetLanguage = 'en', sourceLanguage = 'en' }) {
  const target = normalizeGoogleLangCode(targetLanguage);
  const source = sourceLanguage === 'auto' ? 'auto' : normalizeGoogleLangCode(sourceLanguage);
  const list = Array.isArray(texts) ? texts.slice(0, 80).map((t) => String(t ?? '')) : [];

  if (!list.length || (source !== 'auto' && target === source)) {
    return { targetLanguage: target, translations: list };
  }

  // If Cloud Translation key is present, support true single-HTTP-call array batching
  if (config.google.hasTranslateKey) {
    const uncachedIndices = [];
    const out = new Array(list.length);
    list.forEach((t, idx) => {
      if (!t.trim()) {
        out[idx] = t;
        return;
      }
      const c = getCached(target, source, t);
      if (c !== undefined) out[idx] = c;
      else uncachedIndices.push(idx);
    });

    if (uncachedIndices.length > 0) {
      const url = `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(config.google.translateApiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          q: uncachedIndices.map((i) => list[i]),
          target,
          ...(source !== 'auto' ? { source } : {}),
          format: 'text'
        }),
        signal: AbortSignal.timeout(15000)
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new AppError(`Google Cloud Translation failed (${res.status}): ${errBody.slice(0, 160)}`, 502, 'GOOGLE_TRANSLATE_ERROR');
      }
      const data = await res.json();
      const translatedArr = data?.data?.translations || [];
      uncachedIndices.forEach((origIdx, arrIdx) => {
        const tr = translatedArr[arrIdx]?.translatedText || list[origIdx];
        setCached(target, source, list[origIdx], tr);
        out[origIdx] = tr;
      });
    }
    return { targetLanguage: target, translations: out };
  }

  const resolvedMap = new Map();
  const uncachedUnique = [];
  for (const raw of list) {
    if (!raw.trim() || resolvedMap.has(raw)) continue;
    const hit = getCached(target, source, raw);
    if (hit !== undefined) {
      resolvedMap.set(raw, hit);
    } else if (!uncachedUnique.includes(raw)) {
      uncachedUnique.push(raw);
    }
  }

  const SLICE_SIZE = 20;
  for (let i = 0; i < uncachedUnique.length; i += SLICE_SIZE) {
    const slice = uncachedUnique.slice(i, i + SLICE_SIZE);
    let batchParts = null;
    try {
      batchParts = await translateSliceViaGtxPost({ slice, target, source });
    } catch {
      batchParts = null;
    }

    if (batchParts) {
      slice.forEach((orig, idx) => {
        const tr = batchParts[idx] || orig;
        setCached(target, source, orig, tr);
        resolvedMap.set(orig, tr);
      });
      continue;
    }

    // Per-item settled fallback (uses MyMemory automatically if gtx returns 429)
    const ITEM_CONCURRENCY = 4;
    for (let j = 0; j < slice.length; j += ITEM_CONCURRENCY) {
      const sub = slice.slice(j, j + ITEM_CONCURRENCY);
      const settled = await Promise.allSettled(
        sub.map((t) => translateSingleGoogle({ text: t, targetLanguage: target, sourceLanguage: source }))
      );
      sub.forEach((orig, idx) => {
        const itemRes = settled[idx];
        const tr = itemRes.status === 'fulfilled' && itemRes.value ? itemRes.value : orig;
        resolvedMap.set(orig, tr);
      });
    }
  }

  const translations = list.map((t) => (t.trim() ? (resolvedMap.get(t) ?? t) : t));
  return { targetLanguage: target, translations };
}

module.exports = {
  normalizeGoogleLangCode,
  translateSingleGoogle,
  translateBatch
};
