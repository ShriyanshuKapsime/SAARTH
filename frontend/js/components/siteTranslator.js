import { APP_CONFIG } from '../config/appConfig.js';
import { apiRequest } from '../services/apiClient.js';
import { initAmbientBackdrop } from './ambientBackdrop.js';

const SESSION_LANG_KEY = 'saarth_site_lang';
const STORAGE_CACHE_KEY = 'saarth_ctx_tr_v3';
const LEGACY_CACHE_KEYS = ['saarth_ctx_tr_v1', 'saarth_ctx_tr_v2'];
const MAX_LOCAL_CACHE_PER_LANG = 1200;

const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'KBD', 'SAMP',
  'SVG', 'CANVAS', 'TEXTAREA', 'VIDEO', 'AUDIO'
]);

const SKIP_SELECTOR = [
  '[data-no-site-translate="true"]',
  '.ace_editor',
  '#saarth-preloader',
  '.preloader',
  '.hero-wordmark-svg',
  '.hero-art-canvas',
  '[data-ua-self-translated="true"]',
  '.site-lang-bar',
  '.code-badge',
  '.inst-code-badge'
].join(',');

const origTextMap = new WeakMap();
const appliedTextMap = new WeakMap();
const origAttrMap = new WeakMap();
const appliedAttrMap = new WeakMap();

let origDocTitle = null;
let currentLang = 'en';
let translateEpoch = 0;
let isApplyingDom = false;
let activeTranslationRun = null;
let pendingRescan = false;
let observer = null;
let mutationTimer = null;
let initialized = false;

const memoryCache = new Map();
let persistedStore = null;

function clearLegacyCaches() {
  try {
    LEGACY_CACHE_KEYS.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}

function loadPersistedCache() {
  if (persistedStore) return persistedStore;
  clearLegacyCaches();
  try {
    const raw = localStorage.getItem(STORAGE_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    persistedStore = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    persistedStore = {};
  }
  return persistedStore;
}

function savePersistedCache() {
  if (!persistedStore) return;
  try {
    localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(persistedStore));
  } catch {
    // Ignore quota errors cleanly
  }
}

function isLikelyUntranslatedEnglish(lang, orig, translated) {
  if (lang === 'en') return false;
  return translated === orig && /[a-zA-Z]{4,}/.test(orig);
}

function getCachedTranslation(lang, orig) {
  const mem = memoryCache.get(`${lang}::${orig}`);
  if (mem !== undefined && !isLikelyUntranslatedEnglish(lang, orig, mem)) {
    return mem;
  }
  const store = loadPersistedCache();
  const hit = store?.[lang]?.[orig];
  if (typeof hit === 'string' && hit && !isLikelyUntranslatedEnglish(lang, orig, hit)) {
    memoryCache.set(`${lang}::${orig}`, hit);
    return hit;
  }
  return undefined;
}

function setCachedTranslation(lang, orig, translated) {
  if (!orig || !translated) return;
  if (isLikelyUntranslatedEnglish(lang, orig, translated)) return;
  memoryCache.set(`${lang}::${orig}`, translated);
  const store = loadPersistedCache();
  if (!store[lang] || typeof store[lang] !== 'object') {
    store[lang] = {};
  }
  const keys = Object.keys(store[lang]);
  if (keys.length >= MAX_LOCAL_CACHE_PER_LANG) {
    delete store[lang][keys[0]];
  }
  store[lang][orig] = translated;
}

function isSkippableString(raw) {
  const s = String(raw || '').trim();
  if (!s) return true;
  if (s.length <= 1) return true;
  if (!/[A-Za-z]/.test(s)) return true;
  if (/^(SAARTH|SAARTHI|Sarthi)$/i.test(s)) return true;
  if (/^(INST|CLS|STU|DOC|TCH|PAR)-[A-Z0-9-]+$/i.test(s)) return true;
  if (/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(s)) return true;
  if (/^https?:\/\/\S+$/i.test(s)) return true;
  if (/^\d+([.,/:%-]\d+)*\s*(%|px|ms|s|kg|g|m|cm|mm|km|Hz|V|A|Ω|W|J|mol)?$/i.test(s)) return true;
  return false;
}

function isElementHiddenOrSkipped(el) {
  if (!el || el.nodeType !== Node.ELEMENT_NODE) return true;
  if (SKIP_TAGS.has(el.tagName)) return true;
  if (el.closest && el.closest(SKIP_SELECTOR)) return true;
  return false;
}

function getPageContext() {
  const path = (window.location.pathname || '/').replace(/^\/+/, '') || 'landing';
  const activeSection = document.querySelector('.portal-section:not(.hidden)')?.id || '';
  return activeSection ? `${path}:${activeSection}` : path;
}

function setAllSelectorsValue(lang) {
  document.querySelectorAll('[data-site-lang-select="true"]').forEach((sel) => {
    if (sel.value !== lang) sel.value = lang;
  });
}

function setTranslatorBusy(busy, statusText = '') {
  document.querySelectorAll('[data-site-lang-status="true"]').forEach((el) => {
    if (busy) {
      el.textContent = statusText || '...';
      el.classList.remove('hidden');
    } else if (statusText) {
      el.textContent = statusText;
      el.classList.remove('hidden');
      setTimeout(() => {
        if (el.textContent === statusText) el.classList.add('hidden');
      }, 2400);
    } else {
      el.classList.add('hidden');
    }
  });
}

function captureAndCollectTargets(root = document.body) {
  const textTargets = [];
  const attrTargets = [];
  const headingTargets = [];
  if (!root) return { textTargets, attrTargets, headingTargets };

  // Collect Skiper31 split-character headings as single atomic strings
  root.querySelectorAll('[data-skiper31-heading]').forEach((h) => {
    const raw = h.dataset.skiper31Raw || h.getAttribute('aria-label') || '';
    if (raw && !isSkippableString(raw)) {
      if (!h.dataset.skiper31Raw) h.dataset.skiper31Raw = raw;
      headingTargets.push({ el: h, orig: h.dataset.skiper31Raw });
    }
  });

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || isElementHiddenOrSkipped(parent)) return NodeFilter.FILTER_REJECT;
      const val = node.nodeValue || '';
      if (!val.trim()) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  let node;
  while ((node = walker.nextNode())) {
    const val = node.nodeValue;
    const prevApplied = appliedTextMap.get(node);
    if (!origTextMap.has(node) || (prevApplied !== undefined && val !== prevApplied)) {
      if (isSkippableString(val)) continue;
      origTextMap.set(node, val);
    }
    const orig = origTextMap.get(node);
    if (!orig || isSkippableString(orig)) continue;
    textTargets.push({ node, orig });
  }

  const attrElements = root.querySelectorAll('[placeholder], [aria-label], [title], input[type="submit"], input[type="button"]');
  attrElements.forEach((el) => {
    if (isElementHiddenOrSkipped(el)) return;
    if (el.hasAttribute('data-skiper31-heading')) return;
    const attrsToCheck = ['placeholder', 'aria-label', 'title'];
    if (el.tagName === 'INPUT' && (el.type === 'submit' || el.type === 'button')) {
      attrsToCheck.push('value');
    }

    let origRecord = origAttrMap.get(el);
    let appliedRecord = appliedAttrMap.get(el);
    if (!origRecord) {
      origRecord = {};
      origAttrMap.set(el, origRecord);
    }
    if (!appliedRecord) {
      appliedRecord = {};
      appliedAttrMap.set(el, appliedRecord);
    }

    attrsToCheck.forEach((attr) => {
      const currentVal = attr === 'value' ? el.value : el.getAttribute(attr);
      if (!currentVal || isSkippableString(currentVal)) return;
      if (origRecord[attr] === undefined || (appliedRecord[attr] !== undefined && currentVal !== appliedRecord[attr])) {
        origRecord[attr] = currentVal;
      }
      if (origRecord[attr] && !isSkippableString(origRecord[attr])) {
        attrTargets.push({ el, attr, orig: origRecord[attr] });
      }
    });
  });

  return { textTargets, attrTargets, headingTargets };
}

function splitWhitespace(str) {
  const m = String(str || '').match(/^(\s*)([\s\S]*?)(\s*)$/);
  return m ? { lead: m[1], core: m[2], tail: m[3] } : { lead: '', core: str, tail: '' };
}

function applyTranslationToNode(target, translatedCore) {
  const { lead, tail } = splitWhitespace(target.orig);
  const full = `${lead}${translatedCore}${tail}`;
  if (target.node.nodeValue !== full) {
    target.node.nodeValue = full;
  }
  appliedTextMap.set(target.node, full);
}

function applyTranslationToAttr(target, translatedCore) {
  const { el, attr } = target;
  if (attr === 'value') {
    if (el.value !== translatedCore) el.value = translatedCore;
  } else if (el.getAttribute(attr) !== translatedCore) {
    el.setAttribute(attr, translatedCore);
  }
  const applied = appliedAttrMap.get(el) || {};
  applied[attr] = translatedCore;
  appliedAttrMap.set(el, applied);
}

function applyTranslationToHeading(target, translatedCore, lang) {
  const current = target.el.getAttribute('aria-label');
  if (current === translatedCore) return;
  target.el.dispatchEvent(new CustomEvent('saarth:rebuild-heading', {
    detail: { text: translatedCore, lang }
  }));
}

function restoreEnglishDom() {
  isApplyingDom = true;
  try {
    if (origDocTitle !== null && document.title !== origDocTitle) {
      document.title = origDocTitle;
    }
    document.documentElement.setAttribute('lang', 'en');
    document.documentElement.removeAttribute('dir');

    const root = document.body;
    if (root) {
      root.querySelectorAll('[data-skiper31-heading]').forEach((h) => {
        if (h.dataset.skiper31Raw) {
          h.dispatchEvent(new CustomEvent('saarth:rebuild-heading', {
            detail: { text: h.dataset.skiper31Raw, lang: 'en' }
          }));
        }
      });

      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const orig = origTextMap.get(node);
        if (orig !== undefined && node.nodeValue !== orig) {
          node.nodeValue = orig;
          appliedTextMap.delete(node);
        }
      }

      root.querySelectorAll('[placeholder], [aria-label], [title], input[type="submit"], input[type="button"]').forEach((el) => {
        const origRecord = origAttrMap.get(el);
        if (!origRecord) return;
        Object.entries(origRecord).forEach(([attr, val]) => {
          if (attr === 'value') el.value = val;
          else el.setAttribute(attr, val);
        });
        appliedAttrMap.delete(el);
      });
    }
  } finally {
    isApplyingDom = false;
  }
}

function applyCachedHits(cleanLang, liveTargets) {
  isApplyingDom = true;
  const uncachedSet = new Set();
  try {
    if (origDocTitle && !isSkippableString(origDocTitle)) {
      const titleHit = getCachedTranslation(cleanLang, origDocTitle);
      if (titleHit) document.title = titleHit;
      else uncachedSet.add(origDocTitle);
    }

    liveTargets.headingTargets.forEach((t) => {
      const hit = getCachedTranslation(cleanLang, t.orig);
      if (hit !== undefined) applyTranslationToHeading(t, hit, cleanLang);
      else uncachedSet.add(t.orig);
    });

    liveTargets.textTargets.forEach((t) => {
      const { core } = splitWhitespace(t.orig);
      const hit = getCachedTranslation(cleanLang, core);
      if (hit !== undefined) applyTranslationToNode(t, hit);
      else uncachedSet.add(core);
    });

    liveTargets.attrTargets.forEach((t) => {
      const core = t.orig.trim();
      const hit = getCachedTranslation(cleanLang, core);
      if (hit !== undefined) applyTranslationToAttr(t, hit);
      else uncachedSet.add(core);
    });
  } finally {
    isApplyingDom = false;
  }
  return [...uncachedSet];
}

async function runTranslationPass(targetLang, myEpoch) {
  const cleanLang = targetLang;
  if (origDocTitle === null) {
    origDocTitle = document.title;
  }

  document.documentElement.setAttribute('lang', cleanLang);
  document.documentElement.setAttribute('dir', cleanLang === 'ur' ? 'rtl' : 'ltr');

  // Loop up to 3 passes if dynamic DOM updates arrive while translating
  for (let pass = 0; pass < 3; pass += 1) {
    if (myEpoch !== translateEpoch || currentLang !== cleanLang) return;
    pendingRescan = false;

    const liveTargets = captureAndCollectTargets(document.body);
    const uncachedList = applyCachedHits(cleanLang, liveTargets);

    if (uncachedList.length === 0) {
      if (!pendingRescan) break;
      continue;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setTranslatorBusy(false, 'Offline (cached)');
      return;
    }

    setTranslatorBusy(true, 'Translating...');
    const pageContext = getPageContext();
    const CHUNK_SIZE = 35;

    for (let i = 0; i < uncachedList.length; i += CHUNK_SIZE) {
      if (myEpoch !== translateEpoch || currentLang !== cleanLang) return;
      const chunk = uncachedList.slice(i, i + CHUNK_SIZE);

      const res = await apiRequest('/translate/batch', {
        method: 'POST',
        body: JSON.stringify({
          texts: chunk,
          targetLanguage: cleanLang,
          sourceLanguage: 'en',
          pageContext
        })
      });

      if (myEpoch !== translateEpoch || currentLang !== cleanLang) return;

      const translated = res?.data?.translations || [];
      chunk.forEach((origCore, idx) => {
        const tr = translated[idx] || origCore;
        setCachedTranslation(cleanLang, origCore, tr);
      });
      savePersistedCache();

      applyCachedHits(cleanLang, captureAndCollectTargets(document.body));
    }

    if (!pendingRescan) break;
  }

  if (myEpoch === translateEpoch) {
    setTranslatorBusy(false);
  }
}

async function applySiteLanguage(nextLang, { persist = true, userTriggered = true } = {}) {
  const cleanLang = String(nextLang || 'en').trim().toLowerCase() || 'en';
  const langChanged = cleanLang !== currentLang;
  currentLang = cleanLang;
  setAllSelectorsValue(cleanLang);

  if (persist) {
    try {
      if (cleanLang === 'en') sessionStorage.removeItem(SESSION_LANG_KEY);
      else sessionStorage.setItem(SESSION_LANG_KEY, cleanLang);
    } catch {
      // ignore storage restrictions
    }
  }

  if (langChanged || userTriggered) {
    window.dispatchEvent(new CustomEvent('saarth:site-language-changed', { detail: { language: cleanLang } }));
  }

  if (cleanLang === 'en') {
    translateEpoch += 1;
    pendingRescan = false;
    activeTranslationRun = null;
    setTranslatorBusy(false);
    restoreEnglishDom();
    return;
  }

  // If a translation run for this SAME language is already in flight, queue a rescan instead of aborting chunks!
  if (!langChanged && activeTranslationRun) {
    pendingRescan = true;
    return activeTranslationRun;
  }

  const myEpoch = ++translateEpoch;
  activeTranslationRun = runTranslationPass(cleanLang, myEpoch)
    .catch(() => {
      if (myEpoch === translateEpoch) {
        setTranslatorBusy(false, 'Partial translation');
      }
    })
    .finally(() => {
      if (myEpoch === translateEpoch) {
        activeTranslationRun = null;
      }
    });

  return activeTranslationRun;
}

function scheduleDynamicTranslation() {
  if (currentLang === 'en' || isApplyingDom) return;
  if (activeTranslationRun) {
    pendingRescan = true;
    return;
  }
  clearTimeout(mutationTimer);
  mutationTimer = setTimeout(() => {
    if (currentLang !== 'en' && !isApplyingDom) {
      applySiteLanguage(currentLang, { persist: false, userTriggered: false });
    }
  }, 150);
}

function buildLangSelectorWidget(variant = 'default') {
  const wrap = document.createElement('div');
  wrap.className = `site-lang-bar site-lang-bar--${variant}`;
  wrap.setAttribute('data-no-site-translate', 'true');

  const pill = document.createElement('div');
  pill.className = `site-lang-pill site-lang-pill--${variant}`;
  pill.innerHTML = `
    <svg class="site-lang-globe" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10"/>
      <line x1="2" y1="12" x2="22" y2="12"/>
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
    </svg>
  `;

  const select = document.createElement('select');
  select.className = `site-lang-select site-lang-select--${variant}`;
  select.setAttribute('data-site-lang-select', 'true');
  select.setAttribute('data-no-site-translate', 'true');
  select.setAttribute('aria-label', 'Translate site language');
  select.title = 'Translate site into Indian languages';

  APP_CONFIG.languages.forEach((lang) => {
    const opt = document.createElement('option');
    opt.value = lang.code;
    opt.textContent = lang.nativeLabel || lang.label;
    select.appendChild(opt);
  });

  select.value = currentLang;
  select.addEventListener('change', (e) => {
    applySiteLanguage(e.target.value, { persist: true, userTriggered: true });
  });

  const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  chevron.setAttribute('class', 'site-lang-chevron');
  chevron.setAttribute('width', '12');
  chevron.setAttribute('height', '12');
  chevron.setAttribute('viewBox', '0 0 24 24');
  chevron.setAttribute('fill', 'none');
  chevron.setAttribute('stroke', 'currentColor');
  chevron.setAttribute('stroke-width', '2.1');
  chevron.setAttribute('stroke-linecap', 'round');
  chevron.setAttribute('stroke-linejoin', 'round');
  chevron.setAttribute('aria-hidden', 'true');
  chevron.innerHTML = '<polyline points="6 9 12 15 18 9"></polyline>';

  pill.appendChild(select);
  pill.appendChild(chevron);

  const status = document.createElement('span');
  status.className = 'site-lang-status hidden';
  status.setAttribute('data-site-lang-status', 'true');
  status.setAttribute('aria-live', 'polite');

  wrap.appendChild(pill);
  wrap.appendChild(status);
  return wrap;
}

export function mountLanguageSelector(container, { variant = 'default', prepend = false } = {}) {
  if (!container) return null;
  if (container.querySelector('[data-site-lang-select="true"]')) {
    return container.querySelector('.site-lang-bar');
  }
  const widget = buildLangSelectorWidget(variant);
  if (prepend && container.firstChild) {
    container.insertBefore(widget, container.firstChild);
  } else {
    container.appendChild(widget);
  }
  return widget;
}

function autoMountSiteSelectors() {
  const portalActions = document.querySelector('.portal-topbar-actions');
  if (portalActions) {
    mountLanguageSelector(portalActions, { variant: 'portal', prepend: true });
  }

  const scrollNavActions = document.querySelector('#saarth-scroll-nav .saarth-scroll-actions');
  if (scrollNavActions) {
    mountLanguageSelector(scrollNavActions, { variant: 'landing-nav', prepend: true });
  }
  const heroHost = document.getElementById('hero-lang-switcher-host');
  if (heroHost) {
    mountLanguageSelector(heroHost, { variant: 'landing-hero' });
  }

  const publicHeaderInner = document.querySelector('.site-header .header-inner');
  if (publicHeaderInner) {
    let rightGroup = publicHeaderInner.querySelector('.header-right-actions');
    if (!rightGroup) {
      const existingAction = publicHeaderInner.querySelector('a.btn, button.btn');
      if (existingAction) {
        rightGroup = document.createElement('div');
        rightGroup.className = 'header-right-actions';
        existingAction.parentNode.insertBefore(rightGroup, existingAction);
        rightGroup.appendChild(existingAction);
      } else {
        rightGroup = publicHeaderInner;
      }
    }
    mountLanguageSelector(rightGroup, { variant: 'public', prepend: true });
  }
}

export function getActiveSiteLanguage() {
  return currentLang;
}

export async function setSiteLanguage(lang) {
  return applySiteLanguage(lang, { persist: true, userTriggered: true });
}

export function initSiteTranslator() {
  if (initialized) {
    initAmbientBackdrop();
  autoMountSiteSelectors();
    return;
  }
  initialized = true;

  try {
    const saved = sessionStorage.getItem(SESSION_LANG_KEY);
    if (saved && APP_CONFIG.languages.some((l) => l.code === saved)) {
      currentLang = saved;
    }
  } catch {
    currentLang = 'en';
  }

  initAmbientBackdrop();
  autoMountSiteSelectors();

  if (typeof MutationObserver !== 'undefined' && document.body) {
    observer = new MutationObserver((mutations) => {
      if (isApplyingDom || currentLang === 'en') return;
      const hasRelevantMutation = mutations.some((m) => {
        if (m.type === 'characterData') {
          const parent = m.target?.parentElement;
          return parent && !isElementHiddenOrSkipped(parent);
        }
        if (m.type === 'attributes') {
          return !isElementHiddenOrSkipped(m.target);
        }
        if (m.type === 'childList') {
          return Array.from(m.addedNodes).some((n) => {
            if (n.nodeType === Node.TEXT_NODE) return Boolean(n.nodeValue?.trim()) && !isElementHiddenOrSkipped(n.parentElement);
            if (n.nodeType === Node.ELEMENT_NODE) return !isElementHiddenOrSkipped(n);
            return false;
          });
        }
        return false;
      });
      if (hasRelevantMutation) {
        scheduleDynamicTranslation();
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['placeholder', 'aria-label', 'title']
    });
  }

  window.addEventListener('saartha:context-changed', () => {
    if (currentLang !== 'en') scheduleDynamicTranslation();
  });

  if (currentLang !== 'en') {
    applySiteLanguage(currentLang, { persist: false, userTriggered: false });
  }
}
