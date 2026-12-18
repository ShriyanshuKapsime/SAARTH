const { normalizeGoogleLangCode, translateBatch: googleTranslateBatch } = require('./googleTranslateService');

const INDIAN_LANGUAGES = [
  { code: 'en', label: 'English', nativeLabel: 'English (Default)', isDefault: true },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी (Hindi)' },
  { code: 'bn', label: 'Bengali', nativeLabel: 'বাংলা (Bengali)' },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ் (Tamil)' },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు (Telugu)' },
  { code: 'mr', label: 'Marathi', nativeLabel: 'मराठी (Marathi)' },
  { code: 'kn', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ (Kannada)' },
  { code: 'gu', label: 'Gujarati', nativeLabel: 'ગુજરાતી (Gujarati)' },
  { code: 'ml', label: 'Malayalam', nativeLabel: 'മലയാളം (Malayalam)' },
  { code: 'pa', label: 'Punjabi', nativeLabel: 'ਪੰਜਾਬੀ (Punjabi)' },
  { code: 'or', label: 'Odia', nativeLabel: 'ଓଡ଼ିଆ (Odia)' },
  { code: 'as', label: 'Assamese', nativeLabel: 'অসমীয়া (Assamese)' },
  { code: 'ur', label: 'Urdu', nativeLabel: 'اردو (Urdu)' }
];

const LANG_META_BY_CODE = new Map(INDIAN_LANGUAGES.map((l) => [l.code, l]));

// Curated educational & UI domain glossary to preserve natural meaning on key labels alongside Google Translate
const CONTEXTUAL_UI_GLOSSARY = {
  hi: {
    'Menu': 'मेनू',
    'Hide Menu': 'मेनू छिपाएँ',
    'Sign In': 'लॉग इन',
    'Login': 'लॉग इन',
    'Sign Up': 'खाता बनाएँ',
    'Sign Out': 'लॉग आउट',
    'Create Account': 'खाता बनाएँ',
    'Back to Home': 'मुख्य पृष्ठ पर लौटें',
    'Continue Learning': 'अध्ययन जारी रखें',
    'Digital Lab': 'डिजिटल प्रयोगशाला',
    'Skill Lab': 'कौशल प्रयोगशाला',
    'AI Tutor': 'AI शिक्षक',
    'Classes & Resources': 'कक्षाएँ और संसाधन',
    'Personal Library': 'मेरा अध्ययन संग्रह',
    'Stage 1 Assessment': 'प्रारंभिक मूल्यांकन (चरण 1)',
    'Settings': 'सेटिंग्स',
    'Assigned Classes': 'निर्धारित कक्षाएँ',
    'Assigned Chapters': 'निर्धारित अध्याय',
    'Learning Resources': 'अध्ययन संसाधन',
    'Activities & Progress': 'गतिविधियाँ और प्रगति',
    'Overview & Reports': 'सारांश और रिपोर्ट',
    'Classes & Subjects': 'कक्षाएँ और विषय',
    'Linked Children': 'जुड़े हुए बच्चे',
    'Progress & Activities': 'प्रगति और गतिविधियाँ',
    'Guardian Linking': 'अभिभावक जुड़ाव',
    'Independent Learner': 'स्वतंत्र शिक्षार्थी',
    'Student Portal': 'छात्र पोर्टल',
    'Teacher Portal': 'शिक्षक पोर्टल',
    'Parent Portal': 'अभिभावक पोर्टल',
    'Institute Portal': 'संस्थान पोर्टल',
    'Towards the Light': 'प्रकाश की ओर',
    'Online': 'ऑनलाइन',
    'Offline': 'ऑफ़लाइन',
    'Minimal Support Needed': 'न्यूनतम सहायता पर्याप्त',
    'Mild Support Helpful': 'हल्की सहायता उपयोगी',
    'Resume Chapter →': 'अध्याय जारी रखें →',
    'Listen': 'सुनें',
    'Stop Audio': 'रोकें',
    'Play Voice': 'आवाज़ सुनें',
    'Pause Tutor': 'रोकें',
    'Resume Audio': 'जारी रखें',
    'Larger Text': 'बड़ा अक्षर',
    'Standard': 'सामान्य',
    'Contrast': 'कंट्रास्ट',
    'Normal': 'सामान्य',
    'Continue to Quiz →': 'क्विज़ शुरू करें →',
    'Retake Subtopic Quiz →': 'क्विज़ फिर से दें →'
  },
  kn: {
    'Menu': 'ಮೆನು',
    'Hide Menu': 'ಮೆನು ಮರೆಮಾಡಿ',
    'Sign In': 'ಲಾಗ್ ಇನ್',
    'Login': 'ಲಾಗ್ ಇನ್',
    'Sign Up': 'ಖಾತೆ ತೆರೆಯಿರಿ',
    'Sign Out': 'ಲಾಗ್ ಔಟ್',
    'Create Account': 'ಖಾತೆ ರಚಿಸಿ',
    'Back to Home': 'ಮುಖಪುಟಕ್ಕೆ ಹಿಂತಿರುಗಿ',
    'Continue Learning': 'ಕಲಿಕೆ ಮುಂದುವರಿಸಿ',
    'Digital Lab': 'ಡಿಜಿಟಲ್ ಪ್ರಯೋಗಾಲಯ',
    'Skill Lab': 'ಕೌಶಲ್ಯ ಪ್ರಯೋಗಾಲಯ',
    'AI Tutor': 'AI ಮಾರ್ಗದರ್ಶಕ',
    'Classes & Resources': 'ತರಗತಿಗಳು ಮತ್ತು ಸಂಪನ್ಮೂಲಗಳು',
    'Personal Library': 'ವೈಯಕ್ತಿಕ ಗ್ರಂಥಾಲಯ',
    'Stage 1 Assessment': 'ಹಂತ 1 ಮೌಲ್ಯಮಾಪನ',
    'Settings': 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
    'Assigned Classes': 'ನಿಯೋಜಿತ ತರಗತಿಗಳು',
    'Assigned Chapters': 'ನಿಯೋಜಿತ ಅಧ್ಯಾಯಗಳು',
    'Learning Resources': 'ಕಲಿಕೆಯ ಸಂಪನ್ಮೂಲಗಳು',
    'Activities & Progress': 'ಚಟುವಟಿಕೆಗಳು ಮತ್ತು ಪ್ರಗತಿ',
    'Overview & Reports': 'ಸಾರಾಂಶ ಮತ್ತು ವರದಿಗಳು',
    'Classes & Subjects': 'ತರಗತಿಗಳು ಮತ್ತು ವಿಷಯಗಳು',
    'Linked Children': 'ಜೋಡಿಸಲಾದ ಮಕ್ಕಳು',
    'Progress & Activities': 'ಪ್ರಗತಿ ಮತ್ತು ಚಟುವಟಿಕೆಗಳು',
    'Guardian Linking': 'ಪೋಷಕರ ಜೋಡಣೆ',
    'Independent Learner': 'ಸ್ವತಂತ್ರ ಕಲಿಯುವವರು',
    'Student Portal': 'ವಿದ್ಯಾರ್ಥಿ ಪೋರ್ಟಲ್',
    'Teacher Portal': 'ಶಿಕ್ಷಕರ ಪೋರ್ಟಲ್',
    'Parent Portal': 'ಪೋಷಕರ ಪೋರ್ಟಲ್',
    'Institute Portal': 'ಸಂಸ್ಥೆಯ ಪೋರ್ಟಲ್',
    'Online': 'ಆನ್‌ಲೈನ್',
    'Offline': 'ಆಫ್‌ಲೈನ್',
    'Towards the Light': 'ಬೆಳಕಿನತ್ತ',
    'Minimal Support Needed': 'ಕನಿಷ್ಠ ಬೆಂಬಲ ಸಾಕು',
    'Mild Support Helpful': 'ಸ್ವಲ್ಪ ಬೆಂಬಲ ಉಪಯುಕ್ತ',
    'Resume Chapter →': 'ಅಧ್ಯಾಯ ಮುಂದುವರಿಸಿ →',
    'Listen': 'ಆಲಿಸಿ',
    'Stop Audio': 'ನಿಲ್ಲಿಸಿ',
    'Play Voice': 'ಧ್ವನಿ ಕೇಳಿ',
    'Larger Text': 'ದೊಡ್ಡ ಅಕ್ಷರ',
    'Standard': 'ಸಾಮಾನ್ಯ',
    'Contrast': 'ಕಾಂಟ್ರಾಸ್ಟ್',
    'Normal': 'ಸಾಮಾನ್ಯ',
    'Continue to Quiz →': 'ರಸಪ್ರಶ್ನೆಗೆ ಮುಂದುವರಿಸಿ →',
    'Retake Subtopic Quiz →': 'ಮತ್ತೆ ರಸಪ್ರಶ್ನೆ ತೆಗೆದುಕೊಳ್ಳಿ →'
  },
  ta: {
    'Menu': 'பட்டியல்',
    'Hide Menu': 'பட்டியலை மறை',
    'Sign In': 'உள்நுழைக',
    'Login': 'உள்நுழைக',
    'Sign Up': 'கணக்கு தொடங்கு',
    'Sign Out': 'வெளியேறு',
    'Continue Learning': 'கற்றலைத் தொடரவும்',
    'Digital Lab': 'டிஜிட்டல் ஆய்வகம்',
    'Skill Lab': 'திறன் ஆய்வகம்',
    'AI Tutor': 'AI ஆசிரியர்',
    'Classes & Resources': 'வகுப்புகளும் வளங்களும்',
    'Personal Library': 'தனிப்பட்ட நூலகம்',
    'Towards the Light': 'ஒளியை நோக்கி',
    'Listen': 'கேளுங்கள்',
    'Stop Audio': 'நிறுத்து'
  },
  te: {
    'Menu': 'మెనూ',
    'Hide Menu': 'మెనూ దాచు',
    'Sign In': 'లాగిన్',
    'Login': 'లాగిన్',
    'Sign Up': 'ఖాతా తెరవండి',
    'Sign Out': 'లాగ్ అవుట్',
    'Continue Learning': 'అభ్యాసం కొనసాగించండి',
    'Digital Lab': 'డిజిటల్ ప్రయోగశాల',
    'Skill Lab': 'నైపుణ్య ప్రయోగశాల',
    'AI Tutor': 'AI గురువు',
    'Classes & Resources': 'తరగతులు మరియు వనరులు',
    'Personal Library': 'వ్యక్తిగత గ్రంథాలయం',
    'Towards the Light': 'వెలుగు వైపు',
    'Listen': 'వినండి',
    'Stop Audio': 'ఆపు'
  },
  mr: {
    'Menu': 'मेनू',
    'Hide Menu': 'मेनू लपवा',
    'Sign In': 'लॉग इन',
    'Login': 'लॉग इन',
    'Sign Up': 'नोंदणी करा',
    'Sign Out': 'बाहेर पडा',
    'Continue Learning': 'अभ्यास सुरू ठेवा',
    'Digital Lab': 'डिजिटल प्रयोगशाळा',
    'Skill Lab': 'कौशल्य प्रयोगशाळा',
    'AI Tutor': 'AI मार्गदर्शक',
    'Classes & Resources': 'वर्ग आणि साधने',
    'Personal Library': 'वैयक्तिक संग्रह',
    'Towards the Light': 'प्रकाशाकडे',
    'Listen': 'ऐका',
    'Stop Audio': 'थांबवा'
  },
  bn: {
    'Menu': 'মেনু',
    'Hide Menu': 'মেনু লুকান',
    'Sign In': 'লগ ইন',
    'Login': 'লগ ইন',
    'Sign Up': 'অ্যাকাউন্ট খুলুন',
    'Sign Out': 'লগ আউট',
    'Continue Learning': 'শেখা চালিয়ে যান',
    'Digital Lab': 'ডিজিটাল ল্যাব',
    'Skill Lab': 'দক্ষতা ল্যাব',
    'AI Tutor': 'AI শিক্ষক',
    'Classes & Resources': 'শ্রেণি ও উপকরণ',
    'Personal Library': 'ব্যক্তিগত সংগ্রহ',
    'Towards the Light': 'আলোর পথে',
    'Listen': 'শুনুন',
    'Stop Audio': 'থামুন'
  },
  gu: {
    'Menu': 'મેનુ',
    'Sign In': 'લૉગ ઇન',
    'Login': 'લૉગ ઇન',
    'Sign Up': 'ખાતું બનાવો',
    'Sign Out': 'લૉગ આઉટ',
    'Continue Learning': 'અભ્યાસ ચાલુ રાખો',
    'Digital Lab': 'ડિજિટલ પ્રયોગશાળા',
    'Skill Lab': 'કૌશલ્ય પ્રયોગશાળા',
    'Towards the Light': 'પ્રકાશ તરફ',
    'Listen': 'સાંભળો',
    'Stop Audio': 'રોકો'
  },
  ml: {
    'Menu': 'മെനു',
    'Sign In': 'ലോഗിൻ',
    'Login': 'ലോഗിൻ',
    'Sign Up': 'അക്കൗണ്ട് തുടങ്ങുക',
    'Sign Out': 'സൈൻ ഔട്ട്',
    'Continue Learning': 'പഠനം തുടരുക',
    'Digital Lab': 'ഡിജിറ്റൽ ലാബ്',
    'Skill Lab': 'സ്കിൽ ലാബ്',
    'Towards the Light': 'വെളിച്ചത്തിലേക്ക്',
    'Listen': 'കേൾക്കുക',
    'Stop Audio': 'നിർത്തുക'
  },
  pa: {
    'Menu': 'ਮੀਨੂ',
    'Sign In': 'ਲਾਗ ਇਨ',
    'Login': 'ਲਾਗ ਇਨ',
    'Sign Up': 'ਖਾਤਾ ਬਣਾਓ',
    'Sign Out': 'ਲਾਗ ਆਊਟ',
    'Continue Learning': 'ਸਿੱਖਣਾ ਜਾਰੀ ਰੱਖੋ',
    'Digital Lab': 'ਡਿਜੀਟਲ ਲੈਬ',
    'Skill Lab': 'ਹੁਨਰ ਲੈਬ',
    'Towards the Light': 'ਰੌਸ਼ਨੀ ਵੱਲ',
    'Listen': 'ਸੁਣੋ',
    'Stop Audio': 'ਰੋਕੋ'
  }
};

const contextualCache = new Map();
const MAX_CONTEXTUAL_CACHE = 8000;

function getContextBucket(pageContext = '') {
  const ctx = String(pageContext || 'site').toLowerCase();
  if (ctx.includes('student')) return 'student';
  if (ctx.includes('teacher')) return 'teacher';
  if (ctx.includes('institution') || ctx.includes('admin')) return 'institution';
  if (ctx.includes('parent') || ctx.includes('guardian')) return 'parent';
  if (ctx.includes('login') || ctx.includes('register') || ctx.includes('auth')) return 'auth';
  if (ctx.includes('landing') || ctx === '/' || ctx.includes('index')) return 'landing';
  return 'site';
}

function getCacheEntry(lang, bucket, text) {
  return contextualCache.get(`${lang}:${bucket}::${text}`);
}

function setCacheEntry(lang, bucket, text, translated) {
  if (contextualCache.size >= MAX_CONTEXTUAL_CACHE) {
    const oldest = contextualCache.keys().next().value;
    if (oldest) contextualCache.delete(oldest);
  }
  contextualCache.set(`${lang}:${bucket}::${text}`, translated);
}

/**
 * Protects brand names, join codes, emails, URLs, and LaTeX formulas
 * before sending strings to Google Translate.
 */
function protectTechnicalTokens(text) {
  const tokens = [];
  const mask = (match) => {
    const idx = tokens.length;
    tokens.push(match);
    return `[[STOK_${idx}]]`;
  };

  const masked = String(text ?? '')
    .replace(/\$\$[\s\S]*?\$\$|\$[^$\n]+\$/g, mask)
    .replace(/https?:\/\/[^\s]+/gi, mask)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, mask)
    .replace(/\b(?:INST|CLS|STU|DOC|TCH|PAR)-[A-Z0-9]{3,16}\b/g, mask)
    .replace(/\b(?:SAARTH|SAARTHI|Sarthi)\b/g, mask);

  return { masked, tokens };
}

function restoreTechnicalTokens(translated, tokens) {
  let out = String(translated ?? '');
  tokens.forEach((orig, idx) => {
    const re = new RegExp(`\\[\\[\\s*STOK_\\s*${idx}\\s*\\]\\]`, 'gi');
    out = out.replace(re, orig);
  });
  return out;
}

function getTargetLangInfo(code) {
  const iso = normalizeGoogleLangCode(code);
  return LANG_META_BY_CODE.get(iso) || {
    code: iso,
    label: iso.toUpperCase(),
    nativeLabel: iso.toUpperCase()
  };
}

async function translateBatchWithMaskedGoogle({ texts, langInfo, googleTranslateFn = googleTranslateBatch }) {
  const maskedItems = texts.map((t) => protectTechnicalTokens(t));
  const { translations } = await googleTranslateFn({
    texts: maskedItems.map((m) => m.masked),
    targetLanguage: langInfo.code,
    sourceLanguage: 'en'
  });
  return translations.map((tr, idx) => restoreTechnicalTokens(tr || texts[idx], maskedItems[idx].tokens));
}

/**
 * Site-wide multilingual translation powered strictly by Google Translate + curated educational glossary + cache.
 * Zero Groq or Sarvam API usage.
 */
async function translateBatchContextually({
  texts = [],
  targetLanguage = 'en',
  sourceLanguage = 'en',
  pageContext = 'site',
  googleTranslateFn = googleTranslateBatch
}) {
  const langInfo = getTargetLangInfo(targetLanguage);
  const srcIso = sourceLanguage === 'auto' ? 'auto' : normalizeGoogleLangCode(sourceLanguage);
  const list = Array.isArray(texts)
    ? texts.slice(0, 60).map((t) => String(t ?? '').slice(0, 2000))
    : [];

  if (!list.length || (srcIso !== 'auto' && langInfo.code === srcIso)) {
    return {
      targetLanguage: langInfo.code,
      languageLabel: langInfo.nativeLabel,
      engine: 'identity',
      contextual: true,
      translations: list
    };
  }

  const bucket = getContextBucket(pageContext);
  const glossary = CONTEXTUAL_UI_GLOSSARY[langInfo.code] || {};
  const out = new Array(list.length);
  const unresolvedSet = new Set();

  list.forEach((text, idx) => {
    const trimmed = text.trim();
    if (!trimmed) {
      out[idx] = text;
      return;
    }
    if (glossary[trimmed]) {
      out[idx] = glossary[trimmed];
      return;
    }
    const cached = getCacheEntry(langInfo.code, bucket, trimmed);
    if (cached !== undefined) {
      out[idx] = cached;
      return;
    }
    unresolvedSet.add(trimmed);
  });

  const unresolved = [...unresolvedSet];
  let engineUsed = unresolved.length === 0 ? 'glossary_cache' : 'google_translate';

  if (unresolved.length > 0) {
    const resolvedMap = new Map();
    const CHUNK_SIZE = 40;

    for (let i = 0; i < unresolved.length; i += CHUNK_SIZE) {
      const chunk = unresolved.slice(i, i + CHUNK_SIZE);
      let chunkResult = null;

      try {
        chunkResult = await translateBatchWithMaskedGoogle({
          texts: chunk,
          langInfo,
          googleTranslateFn
        });
        engineUsed = 'google_translate';
      } catch {
        chunkResult = chunk.slice();
        engineUsed = 'fallback_source';
      }

      chunk.forEach((orig, idx) => {
        const val = chunkResult[idx] || orig;
        resolvedMap.set(orig, val);
        if (engineUsed !== 'fallback_source' && (val !== orig || !/[a-zA-Z]{4,}/.test(orig))) {
          setCacheEntry(langInfo.code, bucket, orig, val);
        }
      });
    }

    list.forEach((text, idx) => {
      if (out[idx] !== undefined) return;
      const trimmed = text.trim();
      out[idx] = resolvedMap.get(trimmed) || text;
    });
  }

  return {
    targetLanguage: langInfo.code,
    languageLabel: langInfo.nativeLabel,
    engine: engineUsed,
    contextual: true,
    translations: out
  };
}

function resetContextualCacheForTests() {
  contextualCache.clear();
}

module.exports = {
  INDIAN_LANGUAGES,
  CONTEXTUAL_UI_GLOSSARY,
  getTargetLangInfo,
  getContextBucket,
  protectTechnicalTokens,
  restoreTechnicalTokens,
  translateBatchContextually,
  resetContextualCacheForTests
};
