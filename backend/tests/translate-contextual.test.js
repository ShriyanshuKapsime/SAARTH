const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const app = require('../app');
const {
  INDIAN_LANGUAGES,
  protectTechnicalTokens,
  restoreTechnicalTokens,
  translateBatchContextually,
  resetContextualCacheForTests
} = require('../services/translation/contextualTranslatorService');

const {
  SARVAM_LANGUAGES,
  toSarvamLanguageCode,
  toSarvamTtsLanguageCode,
  normalizeLanguageCode,
  detectScriptLanguage
} = require('../services/voice/sarvamVoiceService');
const { normalizeDetectedLang } = require('../services/tutor/sarvamSTTService');
const { mapTutorLanguageForTts } = require('../services/tutor/sarvamTTSService');
const { detectTurnLanguage } = require('../services/tutor/tutorContextService');
const {
  buildSystemPrompt,
  buildFullTutorVoiceScript,
  ensureFullRegionalTutorOutput
} = require('../services/tutor/groqTutorService');
const { resolveReplyLanguage } = require('../services/sarthi/groqAgentService');

test('Site-Wide Google Translate: API Contract, Indian Languages, Token Protection, Glossary & Cache', async () => {
  resetContextualCacheForTests();

  // 1. Public languages catalog stays English-first by default and includes major Indian languages
  const langRes = await request(app).get('/api/translate/languages');
  assert.equal(langRes.status, 200);
  assert.equal(langRes.body.data.defaultLanguage, 'en');
  const codes = langRes.body.data.languages.map((l) => l.code);
  for (const expected of ['en', 'hi', 'bn', 'ta', 'te', 'mr', 'kn', 'gu', 'ml', 'pa', 'or', 'as', 'ur']) {
    assert.ok(codes.includes(expected), `Missing language ${expected}`);
  }
  assert.ok(INDIAN_LANGUAGES.length >= 13);

  // 2. Empty input validation
  const emptyRes = await request(app).post('/api/translate/batch').send({ texts: [], targetLanguage: 'hi' });
  assert.equal(emptyRes.status, 400);

  // 3. English target returns identity immediately
  const enRes = await request(app).post('/api/translate/batch').send({
    texts: ['Assigned Classes', 'Towards the Light'],
    targetLanguage: 'en',
    sourceLanguage: 'en'
  });
  assert.equal(enRes.status, 200);
  assert.equal(enRes.body.data.engine, 'identity');
  assert.deepEqual(enRes.body.data.translations, ['Assigned Classes', 'Towards the Light']);

  // 4. Glossary hits return accurate Indian-language UI labels without even hitting Google Translate
  const glossaryRes = await request(app).post('/api/translate/batch').send({
    texts: ['Menu', 'Continue Learning', 'Digital Lab', 'Towards the Light', 'Assigned Classes', 'Listen', 'Stop Audio'],
    targetLanguage: 'hi',
    pageContext: 'student.html:section-overview'
  });
  assert.equal(glossaryRes.status, 200);
  assert.equal(glossaryRes.body.data.engine, 'glossary_cache');
  assert.deepEqual(glossaryRes.body.data.translations, [
    'मेनू',
    'अध्ययन जारी रखें',
    'डिजिटल प्रयोगशाला',
    'प्रकाश की ओर',
    'निर्धारित कक्षाएँ',
    'सुनें',
    'रोकें'
  ]);

  // 5. Technical tokens (SAARTH, join codes, emails, LaTeX) are protected and restored cleanly
  const sample = 'Welcome to SAARTH! Join CLS-9A2026 via teacher@school.in for $V = IR$.';
  const { masked, tokens } = protectTechnicalTokens(sample);
  assert.ok(!masked.includes('CLS-9A2026'));
  assert.ok(!masked.includes('teacher@school.in'));
  assert.ok(!masked.includes('SAARTH'));
  assert.equal(restoreTechnicalTokens(masked, tokens), sample);

  // 6. Google Translate engine translates uncached strings and reuses cache on repeat calls (0 Groq/Sarvam calls)
  let googleCalls = 0;
  const mockGoogleBatch = async ({ texts, targetLanguage }) => {
    googleCalls += 1;
    assert.equal(targetLanguage, 'hi');
    return {
      targetLanguage,
      translations: texts.map((t) => `HI:${t}`)
    };
  };

  const gBatch1 = await translateBatchContextually({
    texts: ['Practice science experiments with SAARTH using CLS-9A2026.'],
    targetLanguage: 'hi',
    pageContext: 'landing',
    googleTranslateFn: mockGoogleBatch
  });
  assert.equal(googleCalls, 1);
  assert.equal(gBatch1.engine, 'google_translate');
  assert.match(gBatch1.translations[0], /SAARTH/);
  assert.match(gBatch1.translations[0], /CLS-9A2026/);

  const gBatch2 = await translateBatchContextually({
    texts: ['Practice science experiments with SAARTH using CLS-9A2026.'],
    targetLanguage: 'hi',
    pageContext: 'landing',
    googleTranslateFn: mockGoogleBatch
  });
  assert.equal(googleCalls, 1);
  assert.equal(gBatch2.engine, 'glossary_cache');
  assert.deepEqual(gBatch2.translations, gBatch1.translations);

  // 7. Live HTTP endpoint translates via Google Translate for general prose in Hindi
  const liveHiRes = await request(app).post('/api/translate/batch').send({
    texts: ['Practice science experiments safely every day.'],
    targetLanguage: 'hi',
    pageContext: 'landing'
  });
  assert.equal(liveHiRes.status, 200);
  assert.equal(liveHiRes.body.data.engine, 'google_translate');
  assert.match(liveHiRes.body.data.translations[0], /[\u0900-\u097F]/);
});

test('Sarvam, AI Tutor & Sarthi Multilingual Support: All Indian Languages STT/TTS Codes, Script Detection & Prompts', async () => {
  const expectedPairs = [
    ['en', 'en-IN', 'en-IN'],
    ['hi', 'hi-IN', 'hi-IN'],
    ['hinglish', 'hi-IN', 'hi-IN'],
    ['kn', 'kn-IN', 'kn-IN'],
    ['ta', 'ta-IN', 'ta-IN'],
    ['te', 'te-IN', 'te-IN'],
    ['ml', 'ml-IN', 'ml-IN'],
    ['mr', 'mr-IN', 'mr-IN'],
    ['bn', 'bn-IN', 'bn-IN'],
    ['gu', 'gu-IN', 'gu-IN'],
    ['pa', 'pa-IN', 'pa-IN'],
    ['or', 'od-IN', 'od-IN'],
    ['as', 'as-IN', 'bn-IN'],
    ['ur', 'ur-IN', 'hi-IN']
  ];

  assert.ok(SARVAM_LANGUAGES.length >= 14);
  for (const [code, sttCode, ttsCode] of expectedPairs) {
    assert.equal(toSarvamLanguageCode(code), sttCode, `STT mapping mismatch for ${code}`);
    assert.equal(toSarvamTtsLanguageCode(code), ttsCode, `TTS mapping mismatch for ${code}`);
    assert.equal(mapTutorLanguageForTts(code), ttsCode, `Tutor TTS mismatch for ${code}`);
  }

  // Script & explicit language detection for STT, Tutor, and Sarthi
  assert.equal(detectScriptLanguage('ಓಮ್ಸ್ ನಿಯಮವನ್ನು ವಿವರಿಸಿ'), 'kn');
  assert.equal(detectScriptLanguage('ஓம் விதியை விளக்கவும்'), 'ta');
  assert.equal(detectScriptLanguage('ఓం నియమాన్ని వివరించండి'), 'te');
  assert.equal(detectScriptLanguage('ഓം നിയമം വിശദീകരിക്കുക'), 'ml');
  assert.equal(detectScriptLanguage('ઓમનો નિયમ સમજાવો'), 'gu');
  assert.equal(detectScriptLanguage('ਓਮ ਦਾ ਨਿਯਮ ਸਮਝਾਓ'), 'pa');
  assert.equal(detectScriptLanguage('ଓମ୍ ନିୟମ ବୁଝାନ୍ତୁ'), 'or');
  assert.equal(detectScriptLanguage('ओम का नियम बताएं', 'mr'), 'mr');
  assert.equal(detectScriptLanguage('অসমীয়া পৰীক্ষা', 'as'), 'as');

  assert.equal(normalizeDetectedLang('gu-IN', 'ઓમનો નિયમ', 'auto'), 'gu');
  assert.equal(normalizeDetectedLang('ml-IN', 'ഓം നിയമം', 'auto'), 'ml');
  assert.equal(normalizeDetectedLang('pa-IN', 'ਓਮ ਦਾ ਨਿਯਮ', 'auto'), 'pa');
  assert.equal(normalizeDetectedLang('od-IN', 'ଓମ୍ ନିୟମ', 'auto'), 'or');
  assert.equal(normalizeDetectedLang('kn-IN', 'Open lab', 'kn'), 'kn');

  assert.equal(detectTurnLanguage({ text: 'Explain Ohm law', explicitLanguage: 'kn' }), 'kn');
  assert.equal(detectTurnLanguage({ text: 'ओम नियम सांगा', explicitLanguage: 'mr' }), 'mr');
  assert.equal(detectTurnLanguage({ text: 'ನನಗೆ ಡಿಜಿಟಲ್ ಲ್ಯಾಬ್ ತೆರೆಯಿರಿ', explicitLanguage: 'auto' }), 'kn');

  assert.equal(resolveReplyLanguage('Open Digital Lab', 'kn'), 'kn');
  assert.equal(resolveReplyLanguage('Open Digital Lab', 'ta-IN'), 'ta');
  assert.equal(resolveReplyLanguage('Open Digital Lab', 'or'), 'or');
  assert.equal(resolveReplyLanguage('डिजिटल लैब खोलो', 'auto'), 'hi');
  assert.equal(resolveReplyLanguage('ಡಿಜಿಟಲ್ ಲ್ಯಾಬ್ ತೆರೆಯಿರಿ', 'auto'), 'kn');
  assert.equal(normalizeLanguageCode('Kannada'), 'kn');

  // Tutor prompt instructs LLM to reply fluently in target Indian script across ALL fields
  const knPrompt = buildSystemPrompt({
    studentContext: { fullName: 'Aarav', gradeOrLevel: 'Class 9', subjects: ['Science'] },
    cnvSummary: { available: false, strengths: [], activeSupports: [], prioritySupports: [], instructionalDirectives: [] },
    grounded: { primaryConcepts: [], relatedConcepts: [], relevantFormulas: [], availableBlocks: [], canonicalConceptIdsSet: new Set(), knowledgeGraph: { byView: {} } },
    scopeDecision: { scopeLevel: 'level_1_current' },
    strategyDecision: { strategy: 'step_by_step' },
    targetLanguage: 'kn'
  });
  assert.match(knPrompt, /Kannada script \(ಕನ್ನಡ\)/);
  assert.match(knPrompt, /CRITICAL ALL-FIELDS LANGUAGE REQUIREMENT/);

  // Tutor voice script includes message AND every step, formula, example, and check question
  const fullScript = buildFullTutorVoiceScript({
    message: 'ಪರಮಾಣುವಿನ ರಚನೆಯನ್ನು ಹಂತ ಹಂತವಾಗಿ ನೋಡೋಣ.',
    steps: ['Step 1: Identify protons and neutrons.', 'Step 2: Calculate mass number.'],
    formulas: [{ title: 'Mass Number', expression: 'A = Z + N', explanation: 'Sum of nucleons' }],
    examples: ['Carbon has 6 protons and 6 neutrons.'],
    checkUnderstanding: 'What is atomic number?'
  });
  assert.match(fullScript, /ಪರಮಾಣುವಿನ/);
  assert.match(fullScript, /Step 1: Identify protons/);
  assert.match(fullScript, /Step 2: Calculate mass number/);
  assert.match(fullScript, /Carbon has 6 protons/);
  assert.match(fullScript, /What is atomic number\?/);

  // ensureFullRegionalTutorOutput repairs English steps/examples into Kannada and rebuilds voice_text
  const repaired = await ensureFullRegionalTutorOutput({
    message: 'ನಮಸ್ಕಾರ! ಹಂತ ಹಂತವಾಗಿ ಅರ್ಥಮಾಡಿಕೊಳ್ಳೋಣ.',
    language: 'kn',
    steps: ['Step 1: Protons have positive charge.', 'Step 2: Electrons revolve around the nucleus.'],
    formulas: [{ title: 'Mass Number', expression: 'A = Z + N', explanation: 'Total protons and neutrons' }],
    examples: ['Carbon atom has 6 protons.'],
    check_understanding: 'How many protons are in Carbon?',
    suggested_follow_up: null,
    voice_text: 'ನಮಸ್ಕಾರ!'
  }, 'kn', {
    allowExternalApi: true,
    translateFn: async ({ texts }) => ({
      translations: texts.map((t) => `ಕನ್ನಡ:${t}`)
    })
  });
  assert.match(repaired.steps[0], /^ಕನ್ನಡ:Step 1/);
  assert.match(repaired.steps[1], /^ಕನ್ನಡ:Step 2/);
  assert.match(repaired.examples[0], /^ಕನ್ನಡ:Carbon/);
  assert.match(repaired.check_understanding, /^ಕನ್ನಡ:How many/);
  assert.match(repaired.voice_text, /ಕನ್ನಡ:Step 1/);
  assert.match(repaired.voice_text, /ಕನ್ನಡ:Step 2/);
});
