function detectLanguageAndScript(text) {
  if (!text || typeof text !== 'string' || !text.trim()) {
    return { language: 'unknown', script: 'unknown' };
  }

  const scripts = [
    { name: 'Kannada', lang: 'kn', regex: /[\u0C80-\u0CFF]/g },
    { name: 'Devanagari', lang: 'hi', regex: /[\u0900-\u097F]/g },
    { name: 'Tamil', lang: 'ta', regex: /[\u0B80-\u0BFF]/g },
    { name: 'Telugu', lang: 'te', regex: /[\u0C00-\u0C7F]/g },
    { name: 'Bengali', lang: 'bn', regex: /[\u0980-\u09FF]/g },
    { name: 'Malayalam', lang: 'ml', regex: /[\u0D00-\u0D7F]/g },
    { name: 'Gujarati', lang: 'gu', regex: /[\u0A80-\u0AFF]/g },
    { name: 'Gurmukhi', lang: 'pa', regex: /[\u0A00-\u0A7F]/g },
    { name: 'Latin', lang: 'en', regex: /[A-Za-z]/g }
  ];

  let best = { language: 'unknown', script: 'unknown', count: 0 };
  for (const s of scripts) {
    const matches = text.match(s.regex);
    const count = matches ? matches.length : 0;
    if (count > best.count) {
      best = { language: s.lang, script: s.name, count };
    }
  }

  return { language: best.language, script: best.script };
}

module.exports = { detectLanguageAndScript };
