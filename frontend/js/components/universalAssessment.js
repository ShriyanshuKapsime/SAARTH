import { apiRequest } from '../services/apiClient.js';
import { APP_CONFIG } from '../config/appConfig.js';
import { renderCnvProfilePanel } from './cnvProfileView.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const LANGUAGE_OPTIONS = [
  ['en', 'English'],
  ['hi', 'हिन्दी (Hindi)'],
  ['kn', 'ಕನ್ನಡ (Kannada)'],
  ['ta', 'தமிழ் (Tamil)'],
  ['te', 'తెలుగు (Telugu)'],
  ['mr', 'मराठी (Marathi)'],
  ['bn', 'বাংলা (Bengali)'],
  ['gu', 'ગુજરાતી (Gujarati)'],
  ['pa', 'ਪੰਜਾਬੀ (Punjabi)']
];

const GRADE_BAND_OPTIONS = [
  ['classes_1_2', 'Classes 1–2'],
  ['classes_3_5', 'Classes 3–5'],
  ['classes_6_8', 'Classes 6–8'],
  ['classes_9_10', 'Classes 9–10'],
  ['classes_11_12', 'Classes 11–12'],
  ['adults', 'College / Adult']
];

const BASE_RUNNER_UI = {
  activityLabel: 'Activity',
  largerText: 'Larger Text',
  standardText: 'Standard Text',
  highContrast: 'High Contrast',
  normalContrast: 'Normal Contrast',
  pause: 'Pause',
  listenQA: 'Listen (Question & Answers)',
  listenOption: 'Listen',
  listenMyAnswer: 'Listen to My Answer',
  speakAnswer: 'Speak Answer',
  stopRecording: 'Stop Recording',
  nextBtn: 'Next →',
  translating: 'Translating...',
  otherLang: 'Other language...',
  typeLangPlaceholder: 'Type language...',
  readCarefullyPartA: 'Read Carefully (Part A)',
  listenCarefullyPartB: 'Listen Carefully (Part B)',
  listenClip: 'Listen to Clip (Aparna Voice)',
  matchedAudioHint: 'Click Listen above to hear the second clue and its options from this topic, then choose below.',
  stepWord: 'Step',
  step1Prefix: 'Step 1 Rule:',
  step2Prefix: 'Step 2 Rule:',
  sliderHint: 'Drag the marker to your visual estimate on the line (numbers hidden).',
  memWatchHint: 'Watch closely — pattern will flash automatically...',
  memPickReversed: 'Now click those tiles in REVERSE order!',
  memSelectedPrefix: 'Selected order:',
  memNoneYet: '(none yet)',
  memClear: 'Clear Selection',
  memReplay: 'Replay Flash',
  writePlaceholder: 'Write or speak your answer in your preferred language...',
  enterPlaceholder: 'Enter your answer...',
  rooftopGardenSvg: 'Rooftop Garden',
  waterTankSvg: 'Water Tank',
  rotate90Svg: '90° Clockwise',
  optionPrefix: 'Option',
  answersPrefix: 'Answer options:',
  yourAnswerPrefix: 'Your current answer is:'
};

const BASE_INTAKE_UI = {
  continueTitle: 'Continue Your Learning Discovery',
  resumeNow: 'Resume Now →',
  restartFresh: 'Restart Fresh',
  intakeTitle: 'Stage 1 Interactive Learning Discovery',
  intakeDesc: 'Complete 12 short visual, sound, and everyday reasoning tasks calibrated to your grade level. You can switch languages or pause anytime.',
  learningLevel: 'Learning Level',
  classCourse: 'Class / Course (Optional)',
  ageLabel: 'Age (Optional)',
  beginBtn: 'Begin Activities →'
};

function renderSvgShape(shape, color, size = 40) {
  const fillMap = { red: '#dc2626', blue: '#2563eb', green: '#16a34a', amber: '#d97706' };
  const fill = fillMap[color] || '#475569';
  if (shape === 'circle') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="18" fill="${fill}" /></svg>`;
  }
  if (shape === 'square') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true"><rect x="8" y="8" width="32" height="32" rx="4" fill="${fill}" /></svg>`;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true"><polygon points="24,6 42,40 6,40" fill="${fill}" /></svg>`;
}

function renderVisualIllustration(stimulus = {}, uiT = BASE_RUNNER_UI) {
  const kind = stimulus.visualKind;
  if (!kind) return '';

  if (kind === 'phoneme_tiles') {
    const tiles = stimulus.tiles || [];
    return `
      <div class="visual-stage stack-sm">
        <div class="tile-row">
          ${tiles.map((t) => `<span class="sound-tile ${t === '/r/' || t === '/l/' ? 'sound-tile--drop' : ''}">${escapeHtml(t)}</span>`).join('')}
        </div>
        <div class="form-hint">${escapeHtml(stimulus.hintNote || '')}</div>
      </div>
    `;
  }

  if (kind === 'svg_rain_garden') {
    return `
      <div class="visual-stage" style="text-align:center;">
        <svg viewBox="0 0 460 190" style="max-width:440px; width:100%; height:auto;" role="img" aria-label="Rooftop rainwater garden flowing into storage tank">
          <rect x="0" y="0" width="460" height="190" rx="8" fill="#f8fafc" />
          <ellipse cx="110" cy="34" rx="42" ry="18" fill="#cbd5e1" />
          <ellipse cx="145" cy="30" rx="34" ry="15" fill="#94a3b8" />
          <path d="M90 56 L84 74 M115 56 L109 74 M140 56 L134 74" stroke="#0284c7" stroke-width="3" stroke-linecap="round" />
          <rect x="55" y="92" width="185" height="22" rx="4" fill="#16a34a" />
          <circle cx="85" cy="84" r="9" fill="#f59e0b" />
          <circle cx="130" cy="84" r="9" fill="#ec4899" />
          <circle cx="175" cy="84" r="9" fill="#f59e0b" />
          <rect x="55" y="114" width="185" height="62" fill="#e2e8f0" stroke="#64748b" />
          <path d="M240 103 L315 103 L315 126" fill="none" stroke="#0284c7" stroke-width="6" stroke-linecap="round" />
          <rect x="285" y="126" width="76" height="50" rx="6" fill="#bae6fd" stroke="#0369a1" stroke-width="2" />
          <text x="323" y="155" text-anchor="middle" font-size="11" font-weight="700" fill="#0c4a6e">${escapeHtml(uiT.waterTankSvg)}</text>
          <text x="147" y="149" text-anchor="middle" font-size="11" font-weight="600" fill="#334155">${escapeHtml(uiT.rooftopGardenSvg)}</text>
        </svg>
      </div>
    `;
  }

  if (kind === 'svg_balance_scale') {
    return `
      <div class="visual-stage" style="text-align:center;">
        <svg viewBox="0 0 420 175" style="max-width:400px; width:100%; height:auto;" role="img" aria-label="Balanced scale: 2 green triangles and 4 kg block equal 16 kg block">
          <rect x="0" y="0" width="420" height="175" rx="8" fill="#f8fafc" />
          <polygon points="210,145 190,165 230,165" fill="#475569" />
          <rect x="206" y="45" width="8" height="105" fill="#475569" />
          <line x1="75" y1="62" x2="345" y2="62" stroke="#1e293b" stroke-width="6" stroke-linecap="round" />
          <rect x="45" y="96" width="120" height="10" rx="4" fill="#64748b" />
          <line x1="105" y1="62" x2="105" y2="96" stroke="#64748b" stroke-width="2" />
          <polygon points="75,68 91,95 59,95" fill="#16a34a" />
          <polygon points="107,68 123,95 91,95" fill="#16a34a" />
          <rect x="130" y="72" width="30" height="23" rx="3" fill="#f59e0b" />
          <text x="145" y="88" text-anchor="middle" font-size="10" font-weight="700" fill="#fff">4 kg</text>
          <rect x="255" y="96" width="120" height="10" rx="4" fill="#64748b" />
          <line x1="315" y1="62" x2="315" y2="96" stroke="#64748b" stroke-width="2" />
          <rect x="292" y="66" width="46" height="29" rx="4" fill="#334155" />
          <text x="315" y="85" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">16 kg</text>
        </svg>
      </div>
    `;
  }

  if (kind === 'svg_pattern_matrix') {
    return `
      <div class="visual-stage" style="text-align:center;">
        <svg viewBox="0 0 380 175" style="max-width:360px; width:100%; height:auto;" role="img" aria-label="2 by 2 pattern grid">
          <rect x="10" y="10" width="150" height="70" rx="6" fill="#fff" stroke="#cbd5e1" />
          <circle cx="85" cy="45" r="14" fill="#2563eb" />
          <text x="178" y="50" font-size="20" font-weight="700" fill="#475569">→</text>
          <rect x="210" y="10" width="155" height="70" rx="6" fill="#fff" stroke="#cbd5e1" />
          <rect x="245" y="31" width="26" height="26" rx="3" fill="#d97706" />
          <rect x="290" y="31" width="26" height="26" rx="3" fill="#d97706" />
          <rect x="10" y="95" width="150" height="70" rx="6" fill="#fff" stroke="#cbd5e1" />
          <circle cx="62" cy="130" r="14" fill="#2563eb" />
          <circle cx="108" cy="130" r="14" fill="#2563eb" />
          <text x="178" y="136" font-size="20" font-weight="700" fill="#475569">→</text>
          <rect x="210" y="95" width="155" height="70" rx="6" fill="#fef3c7" stroke="#f59e0b" stroke-dasharray="5,4" />
          <text x="287" y="138" text-anchor="middle" font-size="26" font-weight="700" fill="#b45309">?</text>
        </svg>
      </div>
    `;
  }

  if (kind === 'svg_l_rotation') {
    return `
      <div class="visual-stage" style="text-align:center;">
        <svg viewBox="0 0 260 140" style="max-width:250px; width:100%; height:auto;" role="img" aria-label="Target L shape pointing up with green dot on right arm">
          <rect x="0" y="0" width="260" height="140" rx="8" fill="#f8fafc" />
          <rect x="75" y="25" width="16" height="80" rx="4" fill="#1e293b" />
          <rect x="75" y="25" width="52" height="16" rx="4" fill="#1e293b" />
          <circle cx="122" cy="33" r="8" fill="#16a34a" />
          <path d="M162 42 A 28 28 0 0 1 190 70" fill="none" stroke="#c26d2d" stroke-width="3" stroke-linecap="round" />
          <polygon points="190,76 184,65 196,65" fill="#c26d2d" />
          <text x="195" y="102" text-anchor="middle" font-size="11" font-weight="700" fill="#9a3412">${escapeHtml(uiT.rotate90Svg)}</text>
        </svg>
      </div>
    `;
  }

  if (kind === 'visual_step_cards') {
    const steps = stimulus.steps || [];
    return `
      <div class="step-cards-row">
        ${steps.map((s) => `
          <div class="step-card stack-sm">
            <span class="cnv-chip">${escapeHtml(uiT.stepWord)} ${s.step}</span>
            <strong>${escapeHtml(s.title)}</strong>
            <div class="form-hint">${escapeHtml(s.detail)}</div>
          </div>
        `).join('')}
      </div>
    `;
  }

  return '';
}

export function initUniversalAssessment({
  rootId,
  bannerId,
  onNavigateToAssessment,
  onReturnToLearning,
  onAssessmentCompleted
}) {
  const root = document.getElementById(rootId);
  const banner = document.getElementById(bannerId);
  if (!root) return { load: async () => {} };

  let statusState = null;
  let activeSession = null;
  let currentItem = null;
  let currentModule = null;
  let currentProgress = null;
  let activeLang = 'en';
  let largeTextMode = false;
  let highContrastMode = false;
  let activeAudioEl = null;
  let cleanupListeners = () => {};

  window.addEventListener('saarth:site-language-changed', async (ev) => {
    const nextLang = String(ev?.detail?.language || 'en').trim().toLowerCase() || 'en';
    if (activeLang === nextLang) return;
    activeLang = nextLang;
    if (activeSession && currentItem && root.hasAttribute('data-ua-self-translated')) {
      snapshotDraftFromDom();
      await renderRunnerScreen();
    } else if (!activeSession && root.offsetParent !== null) {
      await load();
    }
  });

  // Active item persistent tracking across language re-renders
  let activeItemState = null;
  const translationCache = new Map();

  function isEnglishLang(lang) {
    const raw = String(lang || 'en').trim().toLowerCase();
    return raw === 'en' || raw === 'english' || raw.startsWith('en-');
  }

  async function translateTexts(texts, targetLang) {
    if (!texts.length || isEnglishLang(targetLang)) return texts;
    const langKey = String(targetLang || 'en').trim().toLowerCase();
    const uncached = [];
    const results = new Array(texts.length);

    texts.forEach((t, i) => {
      const s = String(t ?? '');
      if (!s.trim()) {
        results[i] = s;
        return;
      }
      const c = translationCache.get(`${langKey}::${s}`);
      if (c !== undefined) {
        results[i] = c;
      } else {
        uncached.push({ i, s });
      }
    });

    if (uncached.length > 0) {
      try {
        const res = await apiRequest('/assessments/translate', {
          method: 'POST',
          body: JSON.stringify({
            targetLanguage: targetLang,
            sourceLanguage: 'en',
            texts: uncached.map((u) => u.s)
          })
        });
        const translated = res.data?.translations || [];
        uncached.forEach((u, idx) => {
          const val = translated[idx] || u.s;
          translationCache.set(`${langKey}::${u.s}`, val);
          results[u.i] = val;
        });
      } catch {
        uncached.forEach((u) => { results[u.i] = u.s; });
      }
    }
    return results;
  }

  async function translateDict(dictObj, targetLang) {
    const keys = Object.keys(dictObj);
    const vals = await translateTexts(keys.map((k) => dictObj[k]), targetLang);
    const out = {};
    keys.forEach((k, i) => { out[k] = vals[i]; });
    return out;
  }

  async function translateWholePageChrome(targetLang) {
    const targets = [
      ...document.querySelectorAll('.portal-nav button[data-section]'),
      ...document.querySelectorAll('#section-progress .portal-section-head h2, #section-progress .portal-section-head p'),
      ...document.querySelectorAll('#btn-logout, #portal-user-role')
    ];
    if (!targets.length) return;

    targets.forEach((el) => {
      if (el.dataset.origEn === undefined) {
        el.dataset.origEn = el.textContent.trim();
      }
    });

    if (isEnglishLang(targetLang)) {
      targets.forEach((el) => {
        if (el.dataset.origEn) el.textContent = el.dataset.origEn;
      });
      return;
    }

    const origList = targets.map((el) => el.dataset.origEn || el.textContent.trim());
    const translated = await translateTexts(origList, targetLang);
    targets.forEach((el, idx) => {
      if (translated[idx]) el.textContent = translated[idx];
    });
  }

  async function translateItemPayload(item, mod, targetLang) {
    if (isEnglishLang(targetLang)) {
      return { trItem: item, trMod: mod, uiT: BASE_RUNNER_UI };
    }
    const clone = JSON.parse(JSON.stringify(item));
    const modClone = mod ? { ...mod } : null;
    const refs = [];

    const queue = (getter, setter) => {
      const val = getter();
      if (typeof val === 'string' && val.trim()) {
        refs.push({ val, setter });
      }
    };

    if (modClone) {
      queue(() => modClone.title, (v) => { modClone.title = v; });
      queue(() => modClone.description, (v) => { modClone.description = v; });
    }
    queue(() => clone.construct, (v) => { clone.construct = v; });
    queue(() => clone.prompt, (v) => { clone.prompt = v; });
    queue(() => clone.instructions, (v) => { clone.instructions = v; });

    (clone.responseOptions || []).forEach((opt) => {
      queue(() => opt.label, (v) => { opt.label = v; });
    });

    const st = clone.stimulus;
    if (st) {
      queue(() => st.hintNote, (v) => { st.hintNote = v; });
      queue(() => st.sharedPassage, (v) => { st.sharedPassage = v; });
      queue(() => st.audioSectionText, (v) => { st.audioSectionText = v; });
      queue(() => st.targetRule, (v) => { st.targetRule = v; });
      queue(() => st.phase1Rule, (v) => { st.phase1Rule = v; });
      queue(() => st.phase2Rule, (v) => { st.phase2Rule = v; });

      if (st.textQuestion) {
        queue(() => st.textQuestion.prompt, (v) => { st.textQuestion.prompt = v; });
        (st.textQuestion.options || []).forEach((o) => queue(() => o.label, (v) => { o.label = v; }));
      }
      if (st.audioQuestion) {
        queue(() => st.audioQuestion.prompt, (v) => { st.audioQuestion.prompt = v; });
        (st.audioQuestion.options || []).forEach((o) => queue(() => o.label, (v) => { o.label = v; }));
      }
      (st.phase1Options || []).forEach((o) => queue(() => o.label, (v) => { o.label = v; }));
      (st.phase2Options || []).forEach((o) => queue(() => o.label, (v) => { o.label = v; }));
      (st.steps || []).forEach((s) => {
        queue(() => s.title, (v) => { s.title = v; });
        queue(() => s.detail, (v) => { s.detail = v; });
      });
    }

    const uiKeys = Object.keys(BASE_RUNNER_UI);
    const uiVals = uiKeys.map((k) => BASE_RUNNER_UI[k]);
    const combined = [...refs.map((r) => r.val), ...uiVals];
    const translatedAll = await translateTexts(combined, targetLang);

    refs.forEach((r, idx) => r.setter(translatedAll[idx]));
    const uiT = {};
    uiKeys.forEach((k, idx) => { uiT[k] = translatedAll[refs.length + idx] || BASE_RUNNER_UI[k]; });

    return { trItem: clone, trMod: modClone, uiT };
  }

  function renderFirstLoginBanner(data) {
    if (!banner) return;

    // Keep Continue Learning focused strictly on assigned chapters once Stage 1 is completed
    if (!data.needsInitialAssessment && data.studentSummary) {
      banner.classList.add('hidden');
      banner.innerHTML = '';
      return;
    }

    banner.classList.remove('hidden');
    if (data.activeSession) {
      const prog = data.activeSession.progress || {};
      banner.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap;">
          <div>
            <strong>Stage 1 Assessment In Progress</strong> <span class="status-badge status-badge--warning">${escapeHtml(prog.percentByModule || 0)}%</span>
            <div class="form-hint">Resume ${escapeHtml(data.activeSession.moduleMeta?.title || 'your activities')}.</div>
          </div>
          <button type="button" id="${bannerId}-open-btn" class="btn btn--primary btn--sm">Continue Discovery</button>
        </div>
      `;
    } else {
      banner.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap;">
          <div>
            <strong>Stage 1 Learning Profile</strong>
            <div class="form-hint">Complete 12 short activities to personalize SAARTH to your learning style.</div>
          </div>
          <button type="button" id="${bannerId}-open-btn" class="btn btn--primary btn--sm">Start Discovery</button>
        </div>
      `;
    }

    document.getElementById(`${bannerId}-open-btn`)?.addEventListener('click', () => {
      if (onNavigateToAssessment) onNavigateToAssessment();
    });
  }

  async function speakText(text, lang, onPlayed) {
    const clean = String(text || '').trim();
    if (!clean) return;
    if (onPlayed) onPlayed();
    if (activeAudioEl) {
      activeAudioEl.pause();
      activeAudioEl = null;
    }

    if (statusState?.catalogMeta?.sarvamVoiceConfigured) {
      try {
        const res = await apiRequest('/assessments/voice/tts', {
          method: 'POST',
          body: JSON.stringify({ text: clean, language: lang || activeLang || 'en' })
        });
        const audio = new Audio(`data:${res.data.mimeType};base64,${res.data.audioBase64}`);
        activeAudioEl = audio;
        await audio.play();
        return;
      } catch {
        // Fallback to browser synthesis cleanly
      }
    }
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(clean);
      utt.lang = isEnglishLang(lang) ? 'en-IN' : `${String(lang || 'en').slice(0, 2)}-IN`;
      window.speechSynthesis.speak(utt);
    }
  }

  function buildFullQuestionAndAnswerNarration(trItem, uiT) {
    const parts = [trItem.prompt];
    if (trItem.instructions) parts.push(trItem.instructions);

    if (trItem.responseType === 'mcq' && trItem.responseOptions?.length) {
      parts.push(uiT.answersPrefix);
      trItem.responseOptions.forEach((opt, i) => {
        parts.push(`${uiT.optionPrefix} ${i + 1}: ${opt.label}.`);
      });
    } else if (trItem.responseType === 'matched_text_audio') {
      const st = trItem.stimulus || {};
      if (st.sharedPassage) parts.push(st.sharedPassage);
      if (st.textQuestion?.prompt) {
        parts.push(`${uiT.readCarefullyPartA}: ${st.textQuestion.prompt}`);
        (st.textQuestion.options || []).forEach((o, i) => parts.push(`${uiT.optionPrefix} ${i + 1}: ${o.label}.`));
      }
      if (st.audioSectionText) parts.push(`${uiT.listenCarefullyPartB}: ${st.audioSectionText}`);
      if (st.audioQuestion?.prompt) {
        parts.push(st.audioQuestion.prompt);
        (st.audioQuestion.options || []).forEach((o, i) => parts.push(`${uiT.optionPrefix} ${i + 1}: ${o.label}.`));
      }
    } else if (trItem.responseType === 'two_phase_rule_switch') {
      const st = trItem.stimulus || {};
      const inPhase2 = Boolean(activeItemState?.phase1Choice);
      parts.push(inPhase2 ? (st.phase2Rule || '') : (st.phase1Rule || ''));
      const opts = inPhase2 ? (st.phase2Options || []) : (st.phase1Options || []);
      if (opts.length) {
        parts.push(uiT.answersPrefix);
        opts.forEach((o, i) => parts.push(`${uiT.optionPrefix} ${i + 1}: ${o.label}.`));
      }
    } else if (trItem.stimulus?.visualKind === 'visual_step_cards' && trItem.stimulus?.steps?.length) {
      trItem.stimulus.steps.forEach((s) => parts.push(`${uiT.stepWord} ${s.step}: ${s.title}. ${s.detail}.`));
    } else if (trItem.responseType === 'timed_target' && trItem.stimulus?.targetRule) {
      parts.push(trItem.stimulus.targetRule);
    }

    if (trItem.responseType === 'structured_text' || trItem.responseType === 'numeric_input') {
      const typed = document.getElementById(`${rootId}-text-ans`)?.value?.trim();
      if (typed) {
        parts.push(`${uiT.yourAnswerPrefix} ${typed}.`);
      }
    }
    return parts.filter(Boolean).join(' ');
  }

  async function renderIntakeScreen() {
    cleanupListeners();
    const defs = statusState?.learnerDefaults || {};
    const resumeSession = statusState?.activeSession;
    if (!activeLang) activeLang = defs.preferredLanguage || 'en';

    const [uiI] = await Promise.all([
      translateDict(BASE_INTAKE_UI, activeLang),
      translateWholePageChrome(activeLang)
    ]);

    root.innerHTML = `
      <div class="assess-shell">
        <div class="portal-block stack-sm">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
            <strong>Language / भाषा / ಕನ್ನಡ</strong>
            <select id="${rootId}-intake-lang" class="form-select" style="width:auto;" aria-label="Choose assessment language">
              ${LANGUAGE_OPTIONS.map(([code, lbl]) => `<option value="${code}" ${code === activeLang ? 'selected' : ''}>${escapeHtml(lbl)}</option>`).join('')}
            </select>
          </div>
        </div>

        ${resumeSession ? `
          <div class="portal-block stack-sm">
            <h3>${escapeHtml(uiI.continueTitle)}</h3>
            <p class="form-hint">${escapeHtml(resumeSession.moduleMeta?.title || '')} (${(resumeSession.progress?.completedModules || []).length}/${resumeSession.progress?.totalModules || 6})</p>
            <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
              <button type="button" id="${rootId}-resume-btn" class="btn btn--primary btn--sm">${escapeHtml(uiI.resumeNow)}</button>
              <button type="button" id="${rootId}-new-toggle" class="btn btn--ghost btn--sm">${escapeHtml(uiI.restartFresh)}</button>
            </div>
          </div>` : ''}

        <div id="${rootId}-intake-card" class="portal-block stack-md ${resumeSession ? 'hidden' : ''}">
          <div>
            <h3>${escapeHtml(uiI.intakeTitle)}</h3>
            <p class="form-hint">${escapeHtml(uiI.intakeDesc)}</p>
          </div>

          <form id="${rootId}-intake-form" class="stack-sm">
            <div class="auth-row-2">
              <div class="form-field">
                <label class="form-label" for="${rootId}-band">${escapeHtml(uiI.learningLevel)}</label>
                <select id="${rootId}-band" class="form-select" name="explicitGradeBand">
                  ${GRADE_BAND_OPTIONS.map(([val, label]) => `<option value="${val}" ${val === statusState?.suggestedGradeBand ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('')}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label" for="${rootId}-grade">${escapeHtml(uiI.classCourse)}</label>
                <input id="${rootId}-grade" class="form-input" name="grade" type="text" value="${escapeHtml(defs.grade || '')}" placeholder="e.g., Class 9" />
              </div>
            </div>
            <div class="form-field" style="max-width:220px;">
              <label class="form-label" for="${rootId}-age">${escapeHtml(uiI.ageLabel)}</label>
              <input id="${rootId}-age" class="form-input" name="age" type="number" min="5" max="99" placeholder="e.g., 14" />
            </div>

            <button type="submit" class="btn btn--primary btn--sm">${escapeHtml(uiI.beginBtn)}</button>
          </form>
        </div>
      </div>
    `;

    document.getElementById(`${rootId}-intake-lang`)?.addEventListener('change', async (ev) => {
      activeLang = ev.target.value;
      await renderIntakeScreen();
    });

    document.getElementById(`${rootId}-resume-btn`)?.addEventListener('click', async () => {
      const res = await apiRequest(`/assessments/${resumeSession.sessionId}/resume`, { method: 'POST', body: JSON.stringify({}) });
      activeSession = res.data.session;
      currentItem = res.data.currentItem;
      currentModule = res.data.moduleMeta;
      currentProgress = res.data.progress;
      activeItemState = null;
      await renderRunnerScreen();
    });

    document.getElementById(`${rootId}-new-toggle`)?.addEventListener('click', () => {
      document.getElementById(`${rootId}-intake-card`)?.classList.remove('hidden');
    });

    document.getElementById(`${rootId}-intake-form`)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const res = await apiRequest('/assessments/start', {
        method: 'POST',
        body: JSON.stringify({
          resumeIfAvailable: false,
          explicitGradeBand: fd.get('explicitGradeBand'),
          grade: fd.get('grade'),
          age: fd.get('age') || null,
          preferredLanguage: activeLang
        })
      });
      activeSession = res.data.session;
      currentItem = res.data.currentItem;
      currentModule = res.data.moduleMeta;
      currentProgress = res.data.progress;
      activeItemState = null;
      await renderRunnerScreen();
    });
  }

  function renderResponseWidget(trItem, uiT, stDraft) {
    if (trItem.responseType === 'matched_text_audio') {
      const st = trItem.stimulus || {};
      return `
        <div class="stack-md">
          <div class="portal-block stack-sm">
            <strong>${escapeHtml(uiT.readCarefullyPartA)}</strong>
            <p style="line-height:1.65;">${escapeHtml(st.sharedPassage || '')}</p>
            <div class="stack-sm">
              <strong>${escapeHtml(st.textQuestion?.prompt || '')}</strong>
              ${(st.textQuestion?.options || []).map((o, idx) => `
                <div style="display:flex; gap:0.4rem; align-items:center;">
                  <label class="assess-option" style="flex:1;"><input type="radio" name="matched-text" value="${escapeHtml(o.value)}" ${stDraft.matchedText === o.value ? 'checked' : ''} required /><span>${escapeHtml(o.label)}</span></label>
                  <button type="button" class="btn btn--ghost btn--sm" data-speak-text="${escapeHtml(o.label)}" title="${escapeHtml(uiT.listenOption)}">${escapeHtml(uiT.listenOption)} ${idx + 1}</button>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="portal-block stack-sm">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
              <strong>${escapeHtml(uiT.listenCarefullyPartB)}</strong>
              <button type="button" id="${rootId}-matched-audio-btn" class="btn btn--secondary btn--sm">${escapeHtml(uiT.listenClip)}</button>
            </div>
            <p class="form-hint">${escapeHtml(uiT.matchedAudioHint)}</p>
            <div class="stack-sm">
              <strong>${escapeHtml(st.audioQuestion?.prompt || '')}</strong>
              ${(st.audioQuestion?.options || []).map((o, idx) => `
                <div style="display:flex; gap:0.4rem; align-items:center;">
                  <label class="assess-option" style="flex:1;"><input type="radio" name="matched-audio" value="${escapeHtml(o.value)}" ${stDraft.matchedAudio === o.value ? 'checked' : ''} required /><span>${escapeHtml(o.label)}</span></label>
                  <button type="button" class="btn btn--ghost btn--sm" data-speak-text="${escapeHtml(o.label)}" title="${escapeHtml(uiT.listenOption)}">${escapeHtml(uiT.listenOption)} ${idx + 1}</button>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      `;
    }

    if (trItem.responseType === 'memory_flash_grid') {
      const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9];
      return `
        <div class="stack-sm">
          <div id="${rootId}-mem-status" class="form-hint">${escapeHtml(uiT.memWatchHint)}</div>
          <div class="memory-grid" role="group" aria-label="Memory tile grid">
            ${nums.map((n) => `<button type="button" class="memory-tile" data-mem-tile="${n}">${n}</button>`).join('')}
          </div>
          <div style="display:flex; gap:0.5rem; align-items:center; flex-wrap:wrap;">
            <span id="${rootId}-mem-picked" class="form-hint">${escapeHtml(uiT.memSelectedPrefix)} ${escapeHtml(uiT.memNoneYet)}</span>
            <button type="button" id="${rootId}-mem-clear" class="btn btn--ghost btn--sm">${escapeHtml(uiT.memClear)}</button>
            <button type="button" id="${rootId}-mem-replay" class="btn btn--ghost btn--sm">${escapeHtml(uiT.memReplay)}</button>
          </div>
        </div>
      `;
    }

    if (trItem.responseType === 'two_phase_rule_switch') {
      const st = trItem.stimulus || {};
      const inPhase2 = Boolean(stDraft.phase1Choice);
      const bannerText = inPhase2 ? `${uiT.step2Prefix} ${st.phase2Rule || ''}` : `${uiT.step1Prefix} ${st.phase1Rule || ''}`;
      const targetShape = inPhase2 ? st.phase2Target : st.phase1Target;
      const opts = inPhase2 ? (st.phase2Options || []) : (st.phase1Options || []);
      return `
        <div id="${rootId}-switch-stage" class="visual-stage stack-md">
          <div id="${rootId}-switch-phase-banner" class="portal-row">
            <strong>${escapeHtml(bannerText)}</strong>
            ${renderSvgShape(targetShape?.shape, targetShape?.color, 42)}
          </div>
          <div id="${rootId}-switch-options" class="shape-btn-grid">
            ${opts.map((o) => `
              <button type="button" class="shape-choice-card" ${inPhase2 ? `data-p2-choice="${escapeHtml(o.id)}"` : `data-p1-choice="${escapeHtml(o.id)}"`} ${inPhase2 && stDraft.phase2Choice === o.id ? 'style="border-color:var(--accent-primary, #c26d2d);"' : ''}>
                ${renderSvgShape(o.shape, o.color, 44)}
                <span>${escapeHtml(o.label)}</span>
              </button>
            `).join('')}
          </div>
        </div>
      `;
    }

    if (trItem.responseType === 'slider_estimation') {
      const min = trItem.stimulus?.min ?? 0;
      const max = trItem.stimulus?.max ?? 100;
      const val = stDraft.sliderVal ?? Math.round((min + max) / 2);
      return `
        <div class="visual-stage stack-sm">
          <div class="numline-track-wrap">
            <span class="numline-end">${min}</span>
            <input id="${rootId}-slider" class="form-input" type="range" min="${min}" max="${max}" value="${val}" style="flex:1;" aria-label="Unmarked number line slider" />
            <span class="numline-end">${max}</span>
          </div>
          <div class="form-hint">${escapeHtml(uiT.sliderHint)}</div>
        </div>
      `;
    }

    if (trItem.responseType === 'timed_target') {
      const cells = trItem.stimulus?.cells || [];
      const cols = cells.length === 9 ? 3 : 4;
      return `
        <div class="stack-sm">
          <div class="form-hint">${escapeHtml(trItem.stimulus?.targetRule || '')}</div>
          <div class="target-grid" style="grid-template-columns: repeat(${cols}, minmax(48px, 1fr)); max-width:${cols === 3 ? '230px' : '300px'};" role="group" aria-label="Visual symbol grid">
            ${cells.map((c, idx) => `
              <button type="button" class="target-cell sym-tone-${escapeHtml(c.tone)}" data-target-idx="${idx}" aria-pressed="${stDraft.selectedTargetIndices.has(idx) ? 'true' : 'false'}">${escapeHtml(c.sym)}</button>
            `).join('')}
          </div>
        </div>
      `;
    }

    if (trItem.responseType === 'mcq') {
      return `
        <div class="assess-option-list" role="radiogroup" aria-label="Answer options">
          ${(trItem.responseOptions || []).map((opt, idx) => `
            <div style="display:flex; gap:0.45rem; align-items:center;">
              <label class="assess-option" style="flex:1;">
                <input type="radio" name="assess-choice" value="${escapeHtml(opt.value)}" ${stDraft.mcqChoice === opt.value ? 'checked' : ''} required />
                <span>${escapeHtml(opt.label)}</span>
              </label>
              <button type="button" class="btn btn--ghost btn--sm" data-speak-text="${escapeHtml(`${uiT.optionPrefix} ${idx + 1}: ${opt.label}`)}" title="${escapeHtml(uiT.listenOption)}">Listen</button>
            </div>
          `).join('')}
        </div>
      `;
    }

    if (trItem.responseType === 'structured_text') {
      return `
        <div class="stack-sm">
          <textarea id="${rootId}-text-ans" class="form-input" rows="4" placeholder="${escapeHtml(uiT.writePlaceholder)}" required>${escapeHtml(stDraft.textDraft || '')}</textarea>
          <div style="display:flex; gap:0.5rem; align-items:center; flex-wrap:wrap;">
            <button type="button" id="${rootId}-stt-btn" class="btn btn--secondary btn--sm">${escapeHtml(uiT.speakAnswer)}</button>
            <button type="button" id="${rootId}-listen-ans-btn" class="btn btn--ghost btn--sm">${escapeHtml(uiT.listenMyAnswer)}</button>
            <span id="${rootId}-stt-status" class="form-hint"></span>
          </div>
        </div>
      `;
    }

    return `
      <div class="stack-sm">
        <div style="display:flex; gap:0.5rem; align-items:center; flex-wrap:wrap;">
          <input id="${rootId}-text-ans" class="form-input" type="text" value="${escapeHtml(stDraft.textDraft || '')}" placeholder="${escapeHtml(uiT.enterPlaceholder)}" required style="max-width:260px;" />
          <button type="button" id="${rootId}-listen-ans-btn" class="btn btn--ghost btn--sm">${escapeHtml(uiT.listenMyAnswer)}</button>
        </div>
      </div>
    `;
  }

  function snapshotDraftFromDom() {
    if (!activeItemState) return;
    const textEl = document.getElementById(`${rootId}-text-ans`);
    if (textEl) activeItemState.draft.textDraft = textEl.value;
    const sliderEl = document.getElementById(`${rootId}-slider`);
    if (sliderEl) activeItemState.draft.sliderVal = Number(sliderEl.value);
    const mcqEl = root.querySelector('input[name="assess-choice"]:checked');
    if (mcqEl) activeItemState.draft.mcqChoice = mcqEl.value;
    const mTextEl = root.querySelector('input[name="matched-text"]:checked');
    if (mTextEl) activeItemState.draft.matchedText = mTextEl.value;
    const mAudioEl = root.querySelector('input[name="matched-audio"]:checked');
    if (mAudioEl) activeItemState.draft.matchedAudio = mAudioEl.value;
  }

  async function renderRunnerScreen() {
    cleanupListeners();
    root.setAttribute('data-ua-self-translated', 'true');
    if (!currentItem) {
      await load();
      return;
    }

    if (!activeItemState || activeItemState.itemId !== currentItem.itemId) {
      activeItemState = {
        itemId: currentItem.itemId,
        itemStartTs: Date.now(),
        firstActionTs: null,
        lastInteractionTs: Date.now(),
        maxIdleGapMs: 0,
        mouseClicks: 0,
        erraticClicks: 0,
        blankAreaClicks: 0,
        burstClicksCount: 0,
        lastClickTs: 0,
        interClickIntervals: [],
        answerChanges: 0,
        tabSwitches: 0,
        focusChanges: 0,
        ttsPlayCount: 0,
        voiceInputUsed: false,
        hintsUsed: 0,
        languagesUsed: [activeLang],
        scrollEvents: 0,
        totalScrollDistancePx: 0,
        scrollReversals: 0,
        lastScrollY: window.scrollY || 0,
        lastScrollDir: 0,
        maxScrollDepthPct: 0,
        dominantPointerType: 'mouse',
        touchCount: 0,
        touchSlipCount: 0,
        touchDurations: [],
        textStartTs: Date.now(),
        audioStartTs: null,
        matchedAudioPlays: 0,
        draft: {
          selectedTargetIndices: new Set(),
          memPickedSequence: [],
          phase1Choice: null,
          phase1Ms: null,
          phase2Choice: null,
          phase2StartTs: null,
          phase2Ms: null,
          textDraft: '',
          sliderVal: null,
          mcqChoice: '',
          matchedText: '',
          matchedAudio: ''
        }
      };
    } else if (!activeItemState.languagesUsed.includes(activeLang)) {
      activeItemState.languagesUsed.push(activeLang);
    }

    const s = activeItemState;
    const d = s.draft;
    let activePointerDown = null;

    // Perform full page & question translation via Google Translation API before rendering
    const [{ trItem, trMod, uiT }] = await Promise.all([
      translateItemPayload(currentItem, currentModule, activeLang),
      translateWholePageChrome(activeLang)
    ]);

    const pct = currentProgress?.percentByModule ?? 0;

    root.innerHTML = `
      <div class="assess-shell ${largeTextMode ? 'assess-large-text' : ''} ${highContrastMode ? 'assess-high-contrast' : ''}">
        <div class="portal-block stack-sm">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
            <div>
              <strong>${escapeHtml(trMod?.title || 'Learning Activity')}</strong>
              <div class="form-hint">${escapeHtml(uiT.activityLabel)} ${(currentProgress?.administeredCount || 0) + 1} · ${escapeHtml(trMod?.description || '')}</div>
            </div>
            <div style="display:flex; gap:0.35rem; flex-wrap:wrap; align-items:center;">
              <select id="${rootId}-live-lang" class="form-select" aria-label="Switch question language" style="width:auto;">
                ${LANGUAGE_OPTIONS.map(([code, lbl]) => `<option value="${code}" ${code === activeLang ? 'selected' : ''}>${escapeHtml(lbl)}</option>`).join('')}
                <option value="__other__" ${!LANGUAGE_OPTIONS.some(([c]) => c === activeLang) ? 'selected' : ''}>${escapeHtml(uiT.otherLang)}</option>
              </select>
              <input id="${rootId}-custom-lang" class="form-input ${LANGUAGE_OPTIONS.some(([c]) => c === activeLang) ? 'hidden' : ''}" type="text" value="${escapeHtml(!LANGUAGE_OPTIONS.some(([c]) => c === activeLang) ? activeLang : '')}" placeholder="${escapeHtml(uiT.typeLangPlaceholder)}" style="width:130px;" aria-label="Custom language" />
              <span id="${rootId}-lang-status" class="form-hint hidden">${escapeHtml(uiT.translating)}</span>
              <button type="button" id="${rootId}-toggle-text" class="btn btn--ghost btn--sm">${escapeHtml(largeTextMode ? uiT.standardText : uiT.largerText)}</button>
              <button type="button" id="${rootId}-toggle-contrast" class="btn btn--ghost btn--sm">${escapeHtml(highContrastMode ? uiT.normalContrast : uiT.highContrast)}</button>
              <button type="button" id="${rootId}-pause-btn" class="btn btn--secondary btn--sm">${escapeHtml(uiT.pause)}</button>
            </div>
          </div>
          <div class="assess-progress-track" aria-label="Progress">
            <div class="assess-progress-fill" style="width:${Math.max(10, pct)}%;"></div>
          </div>
        </div>

        <form id="${rootId}-item-form" class="portal-block stack-md">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
            <span class="cnv-chip">${escapeHtml(trItem.construct)}</span>
            <button type="button" id="${rootId}-tts-btn" class="btn btn--secondary btn--sm">${escapeHtml(uiT.listenQA)}</button>
          </div>

          ${renderVisualIllustration(trItem.stimulus, uiT)}

          <div class="stack-sm">
            <h3>${escapeHtml(trItem.prompt)}</h3>
            ${trItem.instructions ? `<p class="form-hint">${escapeHtml(trItem.instructions)}</p>` : ''}
          </div>

          ${renderResponseWidget(trItem, uiT, d)}

          <div class="assess-submit-row" style="display:flex; justify-content:flex-start; align-items:center; gap:0.75rem; margin-top:0.5rem;">
            <button type="submit" id="${rootId}-submit-btn" class="btn btn--primary">${escapeHtml(uiT.nextBtn)}</button>
          </div>
        </form>
      </div>
    `;

    const markFirstAction = () => {
      if (!s.firstActionTs) s.firstActionTs = Date.now();
    };

    const onDocPointerDown = (ev) => {
      const now = Date.now();
      s.maxIdleGapMs = Math.max(s.maxIdleGapMs, now - s.lastInteractionTs);
      s.lastInteractionTs = now;
      if (ev.pointerType) s.dominantPointerType = ev.pointerType;

      if (ev.pointerType === 'touch') {
        s.touchCount += 1;
        activePointerDown = { ts: now, x: ev.clientX, y: ev.clientY, pointerId: ev.pointerId };
      }

      if (s.lastClickTs > 0) {
        const delta = now - s.lastClickTs;
        s.interClickIntervals.push(delta);
        if (delta < 250) {
          s.burstClicksCount += 1;
          s.erraticClicks += 1;
        }
      }
      s.lastClickTs = now;
      s.mouseClicks += 1;

      const onInteractive = ev.target.closest('button, input, select, textarea, label');
      if (onInteractive && root.contains(ev.target)) {
        markFirstAction();
      } else if (!onInteractive && root.contains(ev.target)) {
        s.blankAreaClicks += 1;
        s.erraticClicks += 1;
      }
    };

    const onDocPointerUp = (ev) => {
      if (activePointerDown && ev.pointerId === activePointerDown.pointerId && ev.pointerType === 'touch') {
        const dur = Date.now() - activePointerDown.ts;
        s.touchDurations.push(dur);
        const moved = Math.hypot(ev.clientX - activePointerDown.x, ev.clientY - activePointerDown.y);
        if (moved > 28) s.touchSlipCount += 1;
        activePointerDown = null;
      }
    };

    const onDocPointerCancel = () => {
      if (activePointerDown) {
        s.touchSlipCount += 1;
        activePointerDown = null;
      }
    };

    const onWindowScroll = () => {
      const y = window.scrollY || 0;
      const diff = y - s.lastScrollY;
      if (Math.abs(diff) > 2) {
        s.scrollEvents += 1;
        s.totalScrollDistancePx += Math.abs(diff);
        const dir = diff > 0 ? 1 : -1;
        if (s.lastScrollDir !== 0 && dir !== s.lastScrollDir) {
          s.scrollReversals += 1;
        }
        s.lastScrollDir = dir;
        s.lastScrollY = y;
        const maxScrollable = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        s.maxScrollDepthPct = Math.max(s.maxScrollDepthPct, Math.min(100, Math.round((y / maxScrollable) * 100)));
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) s.tabSwitches += 1;
    };
    const onWindowBlur = () => {
      s.focusChanges += 1;
    };
    const onRootFocusIn = () => {
      s.focusChanges += 1;
    };
    const onInputChange = () => {
      markFirstAction();
      s.answerChanges += 1;
    };

    document.addEventListener('pointerdown', onDocPointerDown);
    document.addEventListener('pointerup', onDocPointerUp);
    document.addEventListener('pointercancel', onDocPointerCancel);
    window.addEventListener('scroll', onWindowScroll, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    root.addEventListener('focusin', onRootFocusIn);
    root.querySelectorAll('input, textarea').forEach((el) => {
      el.addEventListener('change', onInputChange);
      el.addEventListener('input', markFirstAction, { once: true });
    });

    cleanupListeners = () => {
      document.removeEventListener('pointerdown', onDocPointerDown);
      document.removeEventListener('pointerup', onDocPointerUp);
      document.removeEventListener('pointercancel', onDocPointerCancel);
      window.removeEventListener('scroll', onWindowScroll);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      root.removeEventListener('focusin', onRootFocusIn);
    };

    // Language switch translates whole page + question + answers cleanly via Google Translation API
    const customLangEl = document.getElementById(`${rootId}-custom-lang`);
    const langStEl = document.getElementById(`${rootId}-lang-status`);
    const applyLangSwitch = async (nextLang) => {
      snapshotDraftFromDom();
      activeLang = nextLang;
      if (!s.languagesUsed.includes(activeLang)) s.languagesUsed.push(activeLang);
      langStEl?.classList.remove('hidden');
      await renderRunnerScreen();
    };

    document.getElementById(`${rootId}-live-lang`)?.addEventListener('change', async (ev) => {
      if (ev.target.value === '__other__') {
        customLangEl?.classList.remove('hidden');
        customLangEl?.focus();
        return;
      }
      customLangEl?.classList.add('hidden');
      await applyLangSwitch(ev.target.value);
    });
    customLangEl?.addEventListener('change', async () => {
      const val = customLangEl.value.trim();
      if (val) await applyLangSwitch(val);
    });

    document.getElementById(`${rootId}-toggle-text`)?.addEventListener('click', () => {
      snapshotDraftFromDom();
      largeTextMode = !largeTextMode;
      renderRunnerScreen();
    });
    document.getElementById(`${rootId}-toggle-contrast`)?.addEventListener('click', () => {
      snapshotDraftFromDom();
      highContrastMode = !highContrastMode;
      renderRunnerScreen();
    });

    // Sarvam TTS narrates BOTH Question AND Answers in active translated language
    document.getElementById(`${rootId}-tts-btn`)?.addEventListener('click', () => {
      const fullNarration = buildFullQuestionAndAnswerNarration(trItem, uiT);
      speakText(fullNarration, activeLang, () => { s.ttsPlayCount += 1; });
    });

    root.querySelectorAll('[data-speak-text]').forEach((btn) => {
      btn.addEventListener('click', () => {
        speakText(btn.dataset.speakText, activeLang, () => { s.ttsPlayCount += 1; });
      });
    });

    document.getElementById(`${rootId}-listen-ans-btn`)?.addEventListener('click', () => {
      const ansText = document.getElementById(`${rootId}-text-ans`)?.value?.trim();
      if (ansText) {
        speakText(`${uiT.yourAnswerPrefix} ${ansText}`, activeLang, () => { s.ttsPlayCount += 1; });
      } else {
        speakText(trItem.prompt, activeLang, () => { s.ttsPlayCount += 1; });
      }
    });

    // Matched Text-vs-Audio Part B narration (translated passage + question + options)
    document.getElementById(`${rootId}-matched-audio-btn`)?.addEventListener('click', () => {
      s.audioStartTs = s.audioStartTs || Date.now();
      s.matchedAudioPlays += 1;
      const st = trItem.stimulus || {};
      const optsText = (st.audioQuestion?.options || [])
        .map((o, i) => `${uiT.optionPrefix} ${i + 1}: ${o.label}`)
        .join('. ');
      const clipText = [st.audioSectionText, st.audioQuestion?.prompt, optsText].filter(Boolean).join('. ');
      speakText(clipText, activeLang, () => { s.ttsPlayCount += 1; });
    });
    root.querySelectorAll('input[name="matched-text"]').forEach((r) => {
      r.addEventListener('change', () => {
        if (!s.audioStartTs) s.audioStartTs = Date.now();
      });
    });

    // Target symbol grid
    root.querySelectorAll('[data-target-idx]').forEach((cell) => {
      cell.addEventListener('click', () => {
        const idx = Number(cell.dataset.targetIdx);
        if (d.selectedTargetIndices.has(idx)) {
          d.selectedTargetIndices.delete(idx);
          cell.setAttribute('aria-pressed', 'false');
        } else {
          d.selectedTargetIndices.add(idx);
          cell.setAttribute('aria-pressed', 'true');
        }
      });
    });

    // Flash Memory Grid sequence animation
    if (trItem.responseType === 'memory_flash_grid') {
      const seq = trItem.stimulus?.sequence || [2, 6, 4, 8];
      let inputUnlocked = d.memPickedSequence.length > 0;
      const playFlash = () => {
        inputUnlocked = false;
        d.memPickedSequence = [];
        const pickedEl = document.getElementById(`${rootId}-mem-picked`);
        const stEl = document.getElementById(`${rootId}-mem-status`);
        if (pickedEl) pickedEl.textContent = `${uiT.memSelectedPrefix} ${uiT.memNoneYet}`;
        if (stEl) stEl.textContent = uiT.memWatchHint;
        root.querySelectorAll('[data-mem-tile]').forEach((b) => b.classList.remove('memory-tile--lit', 'memory-tile--picked'));

        seq.forEach((tileNum, i) => {
          setTimeout(() => {
            root.querySelectorAll('[data-mem-tile]').forEach((b) => b.classList.remove('memory-tile--lit'));
            const targetBtn = root.querySelector(`[data-mem-tile="${tileNum}"]`);
            if (targetBtn) targetBtn.classList.add('memory-tile--lit');
          }, i * 700 + 250);
        });
        setTimeout(() => {
          root.querySelectorAll('[data-mem-tile]').forEach((b) => b.classList.remove('memory-tile--lit'));
          inputUnlocked = true;
          if (stEl) stEl.textContent = uiT.memPickReversed;
          if (pickedEl) pickedEl.textContent = `${uiT.memSelectedPrefix} ${uiT.memNoneYet}`;
        }, seq.length * 700 + 450);
      };

      if (!d.memPickedSequence.length) {
        playFlash();
      } else {
        d.memPickedSequence.forEach((n) => root.querySelector(`[data-mem-tile="${n}"]`)?.classList.add('memory-tile--picked'));
        const pickedEl = document.getElementById(`${rootId}-mem-picked`);
        if (pickedEl) pickedEl.textContent = `${uiT.memSelectedPrefix} [${d.memPickedSequence.join(', ')}]`;
      }
      root.querySelectorAll('[data-mem-tile]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!inputUnlocked) return;
          const n = Number(btn.dataset.memTile);
          d.memPickedSequence.push(n);
          btn.classList.add('memory-tile--picked');
          document.getElementById(`${rootId}-mem-picked`).textContent = `${uiT.memSelectedPrefix} [${d.memPickedSequence.join(', ')}]`;
        });
      });
      document.getElementById(`${rootId}-mem-clear`)?.addEventListener('click', () => {
        d.memPickedSequence = [];
        root.querySelectorAll('[data-mem-tile]').forEach((b) => b.classList.remove('memory-tile--picked'));
        document.getElementById(`${rootId}-mem-picked`).textContent = `${uiT.memSelectedPrefix} ${uiT.memNoneYet}`;
      });
      document.getElementById(`${rootId}-mem-replay`)?.addEventListener('click', () => {
        s.hintsUsed += 1;
        playFlash();
      });
    }

    // Interactive 2-Phase Rule Switch Widget (Phase 1 Color -> Phase 2 Shape)
    if (trItem.responseType === 'two_phase_rule_switch') {
      const st = trItem.stimulus || {};
      const stageEl = document.getElementById(`${rootId}-switch-stage`);
      const nextBtn = document.getElementById(`${rootId}-submit-btn`);
      if (nextBtn) nextBtn.disabled = !d.phase2Choice;

      const bindPhase2 = () => {
        stageEl.querySelectorAll('[data-p2-choice]').forEach((b2) => {
          b2.addEventListener('click', () => {
            d.phase2Choice = b2.dataset.p2Choice;
            d.phase2Ms = Date.now() - (d.phase2StartTs || Date.now());
            stageEl.querySelectorAll('[data-p2-choice]').forEach((x) => { x.style.borderColor = ''; });
            b2.style.borderColor = 'var(--accent-primary, #c26d2d)';
            if (nextBtn) nextBtn.disabled = false;
          });
        });
      };
      if (d.phase1Choice) bindPhase2();

      stageEl.querySelectorAll('[data-p1-choice]').forEach((btn) => {
        btn.addEventListener('click', () => {
          d.phase1Choice = btn.dataset.p1Choice;
          d.phase1Ms = Date.now() - s.itemStartTs;
          d.phase2StartTs = Date.now();

          document.getElementById(`${rootId}-switch-phase-banner`).innerHTML = `
            <strong>${escapeHtml(uiT.step2Prefix)} ${escapeHtml(st.phase2Rule || '')}</strong>
            ${renderSvgShape(st.phase2Target?.shape, st.phase2Target?.color, 42)}
          `;
          const optsEl = document.getElementById(`${rootId}-switch-options`);
          optsEl.innerHTML = (st.phase2Options || []).map((o) => `
            <button type="button" class="shape-choice-card" data-p2-choice="${escapeHtml(o.id)}">
              ${renderSvgShape(o.shape, o.color, 44)}
              <span>${escapeHtml(o.label)}</span>
            </button>
          `).join('');
          bindPhase2();
        });
      });
    }

    // Sarvam STT voice input
    const sttBtn = document.getElementById(`${rootId}-stt-btn`);
    if (sttBtn) {
      let mediaRecorder = null;
      let recording = false;
      let chunks = [];
      sttBtn.addEventListener('click', async () => {
        const stEl = document.getElementById(`${rootId}-stt-status`);
        if (!navigator.mediaDevices?.getUserMedia) {
          stEl.textContent = 'Microphone not supported here; please type.';
          return;
        }
        if (!recording) {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            chunks = [];
            mediaRecorder = new MediaRecorder(stream);
            mediaRecorder.ondataavailable = (ev) => { if (ev.data.size > 0) chunks.push(ev.data); };
            mediaRecorder.onstop = async () => {
              stream.getTracks().forEach((t) => t.stop());
              stEl.textContent = 'Converting speech to text...';
              const blob = new Blob(chunks, { type: mediaRecorder.mimeType || 'audio/webm' });
              const fd = new FormData();
              fd.append('audio', blob, 'answer.webm');
              fd.append('language', activeLang);
              try {
                const res = await apiRequest('/assessments/voice/stt', { method: 'POST', body: fd });
                const ansEl = document.getElementById(`${rootId}-text-ans`);
                if (ansEl && res.data.transcript) {
                  ansEl.value = res.data.transcript;
                  d.textDraft = res.data.transcript;
                  s.voiceInputUsed = true;
                  stEl.textContent = 'Captured! Click Listen to My Answer or review before clicking Next.';
                } else {
                  stEl.textContent = 'No speech heard; please type or try again.';
                }
              } catch (err) {
                stEl.textContent = err.message;
              }
            };
            mediaRecorder.start();
            recording = true;
            sttBtn.textContent = uiT.stopRecording;
            stEl.textContent = 'Listening... click Stop when finished.';
          } catch {
            stEl.textContent = 'Microphone access denied.';
          }
        } else if (mediaRecorder) {
          recording = false;
          sttBtn.textContent = uiT.speakAnswer;
          mediaRecorder.stop();
        }
      });
    }

    document.getElementById(`${rootId}-pause-btn`)?.addEventListener('click', async () => {
      await apiRequest(`/assessments/${activeSession._id}/pause`, { method: 'POST', body: JSON.stringify({}) });
      await load();
    });

    document.getElementById(`${rootId}-item-form`)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      let rawResponse = null;

      if (currentItem.responseType === 'matched_text_audio') {
        const tAns = e.target.querySelector('input[name="matched-text"]:checked')?.value || '';
        const aAns = e.target.querySelector('input[name="matched-audio"]:checked')?.value || '';
        rawResponse = {
          textAnswer: tAns,
          audioAnswer: aAns,
          textLatencyMs: (s.audioStartTs || Date.now()) - s.textStartTs,
          audioLatencyMs: Date.now() - (s.audioStartTs || Date.now()),
          audioPlays: s.matchedAudioPlays
        };
      } else if (currentItem.responseType === 'memory_flash_grid') {
        rawResponse = d.memPickedSequence;
      } else if (currentItem.responseType === 'two_phase_rule_switch') {
        rawResponse = { phase1Choice: d.phase1Choice, phase2Choice: d.phase2Choice, phase1Ms: d.phase1Ms, phase2Ms: d.phase2Ms };
      } else if (currentItem.responseType === 'slider_estimation') {
        rawResponse = Number(document.getElementById(`${rootId}-slider`).value);
      } else if (currentItem.responseType === 'timed_target') {
        rawResponse = { selectedIndices: [...d.selectedTargetIndices] };
      } else if (currentItem.responseType === 'mcq') {
        rawResponse = e.target.querySelector('input[name="assess-choice"]:checked')?.value || '';
      } else {
        rawResponse = document.getElementById(`${rootId}-text-ans`).value.trim();
      }

      const submitTs = Date.now();
      const elapsed = submitTs - s.itemStartTs;
      const hesitationTimeMs = s.firstActionTs ? (s.firstActionTs - s.itemStartTs) : elapsed;
      const preSubmitPauseMs = submitTs - s.lastInteractionTs;

      const textSource = [currentItem.stimulus?.sharedPassage || '', currentItem.prompt || ''].join(' ').trim();
      const wordCount = textSource ? textSource.split(/\s+/).filter(Boolean).length : 0;
      const readingWindowMs = currentItem.responseType === 'matched_text_audio'
        ? Math.max(1500, (s.audioStartTs || submitTs) - s.textStartTs)
        : Math.max(1500, hesitationTimeMs);
      const readingVelocityWpm = (wordCount >= 18 && s.tabSwitches === 0 && s.ttsPlayCount === 0)
        ? Math.min(450, Math.max(20, Math.round(wordCount / (readingWindowMs / 60000))))
        : null;

      const meanInterClickMs = s.interClickIntervals.length > 0
        ? Math.round(s.interClickIntervals.reduce((a, b) => a + b, 0) / s.interClickIntervals.length)
        : null;
      const meanTouchDurationMs = s.touchDurations.length > 0
        ? Math.round(s.touchDurations.reduce((a, b) => a + b, 0) / s.touchDurations.length)
        : null;

      cleanupListeners();

      const res = await apiRequest(`/assessments/${activeSession._id}/respond`, {
        method: 'POST',
        body: JSON.stringify({
          itemId: currentItem.itemId,
          rawResponse,
          voiceTranscript: s.voiceInputUsed ? String(rawResponse) : null,
          hintsUsed: s.hintsUsed,
          responseDurationMs: elapsed,
          ttsUsed: s.ttsPlayCount > 0,
          voiceInputUsed: s.voiceInputUsed,
          untimedRequested: true,
          languageUsed: activeLang,
          accessibilityFlags: [
            largeTextMode && 'large_text',
            highContrastMode && 'high_contrast'
          ].filter(Boolean),
          telemetry: {
            mouseClicks: s.mouseClicks,
            erraticClicks: s.erraticClicks,
            answerChanges: s.answerChanges,
            tabSwitches: s.tabSwitches,
            focusChanges: s.focusChanges,
            idleGapsMs: s.maxIdleGapMs,
            hesitationTimeMs,
            preSubmitPauseMs,
            readingVelocityWpm,
            scrollBehavior: {
              scrollEvents: s.scrollEvents,
              totalScrollDistancePx: Math.round(s.totalScrollDistancePx),
              scrollReversals: s.scrollReversals,
              maxScrollDepthPct: s.maxScrollDepthPct
            },
            touchDynamics: {
              pointerType: s.dominantPointerType,
              touchCount: s.touchCount,
              meanTouchDurationMs,
              touchSlipCount: s.touchSlipCount
            },
            clickPatterns: {
              meanInterClickMs,
              burstClicksCount: s.burstClicksCount,
              blankAreaClicks: s.blankAreaClicks
            },
            ttsPlayCount: s.ttsPlayCount,
            languagesUsed: s.languagesUsed
          }
        })
      });

      activeItemState = null;
      if (res.data.completed) {
        activeSession = null;
        currentItem = null;
        await translateWholePageChrome('en');
        await load();
        if (onAssessmentCompleted) await onAssessmentCompleted(res.data);
      } else {
        activeSession = res.data.session;
        currentItem = res.data.currentItem;
        currentModule = res.data.moduleMeta;
        currentProgress = res.data.progress;
        await renderRunnerScreen();
      }
    });
  }

  function renderProfileScreen(data) {
    cleanupListeners();
    root.removeAttribute('data-ua-self-translated');
    const s = data.studentSummary?.summary || {};
    const showDemoFlag = data.catalogMeta?.showDemoCnvProfile !== false
      && data.studentSummary?.showDemoCnvProfile !== false
      && APP_CONFIG.features.showStudentDemoCnvProfile !== false;

    const topNotes = (s.studyStyleNotes || []).slice(0, 2);

    root.innerHTML = `
      <div class="stack-md">
        <div class="cnv-summary-strip">
          <div class="stack-sm">
            <div style="display:flex; align-items:center; gap:0.55rem; flex-wrap:wrap;">
              <h3 style="margin:0;">Learning Profile Ready</h3>
              <span class="status-badge status-badge--active">Stage 1 Complete</span>
            </div>
            <div class="cnv-strength-pills">
              ${(s.strengthHighlights || []).length
                ? s.strengthHighlights.map((st) => `<span class="cnv-strength-pill">${escapeHtml(st)}</span>`).join('')
                : '<span class="cnv-strength-pill">Balanced Visual &amp; Verbal Flow</span>'}
            </div>
          </div>

          <div class="stack-sm">
            <strong>Adaptive Study Flow</strong>
            ${topNotes.length
              ? `<ul style="margin:0; padding-left:1.15rem; font-size:0.88rem; color:#5a383c;">${topNotes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul>`
              : '<p class="form-hint" style="margin:0;">Visual diagrams and guided step-by-step explanations.</p>'}
            <div style="display:flex; gap:0.4rem; flex-wrap:wrap;">
              <span class="cnv-chip">${escapeHtml(s.preferredModeLabel || 'Visual & Guided')}</span>
              <span class="cnv-chip">Languages: ${escapeHtml((s.inferredLanguages || ['en']).join(', '))}</span>
            </div>
          </div>
        </div>

        <div id="${rootId}-demo-cnv-wrap" class="stack-md"></div>

        <div style="display:flex; gap:0.6rem; flex-wrap:wrap;">
          ${onReturnToLearning ? `<button type="button" id="${rootId}-continue-btn" class="btn btn--primary btn--sm">Go to Assigned Chapters</button>` : ''}
          <button type="button" id="${rootId}-retake-btn" class="btn btn--secondary btn--sm">Retake Stage 1 Assessment</button>
        </div>
      </div>
    `;

    if (showDemoFlag && data.studentSummary?.demoDimensions?.length) {
      renderCnvProfilePanel(
        document.getElementById(`${rootId}-demo-cnv-wrap`),
        data.studentSummary,
        { role: 'student' }
      );
    }

    document.getElementById(`${rootId}-continue-btn`)?.addEventListener('click', () => onReturnToLearning());
    document.getElementById(`${rootId}-retake-btn`)?.addEventListener('click', () => {
      statusState.activeSession = null;
      renderIntakeScreen();
    });
  }

  async function load() {
    root.removeAttribute('data-ua-self-translated');
    const res = await apiRequest('/assessments/status');
    statusState = res.data;
    renderFirstLoginBanner(statusState);

    if (statusState.studentSummary && statusState.completionStatus === 'completed' && !statusState.activeSession) {
      renderProfileScreen(statusState);
    } else {
      await renderIntakeScreen();
    }
    return statusState;
  }

  return { load };
}
