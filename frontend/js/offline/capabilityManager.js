// Centralized Connectivity & Capability Manager for SAARTH
// Distinguishes Device Offline (Level 1), School Hub LAN (Level 2), and Cloud Connected (Level 3).
// Do NOT scatter independent `navigator.onLine` checks across components; query this module instead.

import { APP_CONFIG } from '../config/appConfig.js';
import { idbGet, idbPut } from './localDb.js';

export const CAPABILITY_REGISTRY = {
  downloaded_chapters: {
    label: 'Downloaded Chapters & Subtopics',
    supportedLevels: ['offline', 'school_hub', 'online'],
    requiresLocalPackage: true,
    unavailableMessage: 'Download this chapter while connected to read it offline.'
  },
  offline_quizzes: {
    label: 'Subtopic Quizzes & Local Feedback',
    supportedLevels: ['offline', 'school_hub', 'online'],
    requiresLocalPackage: true,
    unavailableMessage: 'Download this chapter first to attempt its quiz offline.'
  },
  knowledge_graph_viewer: {
    label: 'Concept Graph & Pedagogical Views',
    supportedLevels: ['offline', 'school_hub', 'online'],
    requiresLocalPackage: true,
    unavailableMessage: 'Concept graphs require the downloaded chapter package offline.'
  },
  digital_lab_simulation: {
    label: 'Digital Laboratory Simulations',
    supportedLevels: ['offline', 'school_hub', 'online'],
    requiresLocalPackage: true,
    unavailableMessage: 'Download this Digital Lab experiment package to run it offline.'
  },
  finance_studio_simulation: {
    label: 'Finance Studio Calculators & Simulations',
    supportedLevels: ['offline', 'school_hub', 'online'],
    requiresLocalPackage: true,
    unavailableMessage: 'Download the Skill Lab pack to run Finance Studio offline.'
  },
  web_coding_sandbox: {
    label: 'HTML / CSS / JS Client Sandbox',
    supportedLevels: ['offline', 'school_hub', 'online'],
    requiresLocalPackage: false,
    unavailableMessage: 'Open Web Development workspace to execute client code offline.'
  },
  compiled_coding_languages: {
    label: 'C / C++ / Java / Python Execution',
    supportedLevels: ['school_hub', 'online'],
    unavailableMessage: 'Compiling and running C, Java, or Python requires a connected School Hub runner or Cloud sandbox.'
  },
  ai_tutor_cloud: {
    label: 'Cloud Adaptive AI Tutor',
    supportedLevels: ['online'],
    fallbackCapability: 'ai_tutor_local_fallback',
    unavailableMessage: 'Cloud AI Tutor is offline — using local Concept, Formula & Worked Example study assistant instead.'
  },
  ai_tutor_local_fallback: {
    label: 'Local Downloaded Study Reference',
    supportedLevels: ['offline', 'school_hub', 'online'],
    unavailableMessage: 'Download chapters first so the local study reference has concepts and formulas.'
  },
  sarvam_speech: {
    label: 'Multilingual Speech Recognition & Voice',
    supportedLevels: ['online'],
    unavailableMessage: 'Cloud voice transcription and synthesis require internet connectivity.'
  },
  pdf_ingestion: {
    label: 'PDF Upload, OCR & Knowledge Graph Extraction',
    supportedLevels: ['online'],
    unavailableMessage: 'Uploading and processing new syllabus PDFs requires cloud connectivity.'
  },
  sarthi_agent: {
    label: 'Sarthi Screen & Navigation Assistant',
    supportedLevels: ['offline', 'school_hub', 'online'],
    unavailableMessage: 'Full Sarthi AI reasoning and voice require cloud internet; local offline navigation and screen commands remain available.'
  },
  sync_engine: {
    label: 'Progress & Quiz Synchronization',
    supportedLevels: ['school_hub', 'online'],
    unavailableMessage: 'Offline changes are saved safely on this device and will synchronize automatically once reconnected.'
  }
};

let currentState = {
  level: (typeof navigator !== 'undefined' && navigator.onLine === false) ? 'offline' : 'online',
  browserOnline: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
  apiReachable: true,
  hubUrl: '',
  hubActive: false,
  hubName: '',
  serverCapabilities: {},
  lastCheckedAt: null
};

const listeners = new Set();
let initStarted = false;

function notify() {
  const snapshot = getCapabilitySnapshot();
  listeners.forEach((cb) => {
    try { cb(snapshot); } catch (_) {}
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('saartha:capability-changed', { detail: snapshot }));
  }
}

export function getCapabilitySnapshot() {
  return { ...currentState, registry: CAPABILITY_REGISTRY };
}

export function subscribeCapabilities(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function isFeatureAvailable(featureKey, { hasLocalPackage = false } = {}) {
  const spec = CAPABILITY_REGISTRY[featureKey];
  if (!spec) return { available: false, reason: 'Unknown feature.' };
  const lvl = currentState.level;

  if (lvl === 'online') {
    if (featureKey === 'ai_tutor_cloud' && currentState.serverCapabilities.aiTutorCloud === false) {
      return { available: false, fallback: spec.fallbackCapability || null, reason: spec.unavailableMessage };
    }
    if (featureKey === 'sarvam_speech' && currentState.serverCapabilities.sarvamSpeechCloud === false) {
      return { available: false, reason: spec.unavailableMessage };
    }
    if (featureKey === 'compiled_coding_languages' && currentState.serverCapabilities.cloudCodeExecution === false) {
      return { available: false, reason: spec.unavailableMessage };
    }
    return { available: true, level: 'online' };
  }

  if (lvl === 'school_hub') {
    if (spec.supportedLevels.includes('school_hub')) {
      if (featureKey === 'compiled_coding_languages' && !currentState.serverCapabilities.cloudCodeExecution) {
        return { available: false, reason: spec.unavailableMessage };
      }
      return { available: true, level: 'school_hub' };
    }
    return { available: false, fallback: spec.fallbackCapability || null, reason: spec.unavailableMessage };
  }

  // Device offline (Level 1)
  if (!spec.supportedLevels.includes('offline')) {
    return { available: false, fallback: spec.fallbackCapability || null, reason: spec.unavailableMessage };
  }
  if (spec.requiresLocalPackage && !hasLocalPackage) {
    return { available: false, reason: spec.unavailableMessage };
  }
  return { available: true, level: 'offline' };
}

export async function setConfiguredSchoolHubUrl(url) {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  await idbPut('meta', { key: 'school_hub_url', value: clean });
  currentState.hubUrl = clean;
  await probeConnectivity();
}

export async function getConfiguredSchoolHubUrl() {
  const row = await idbGet('meta', 'school_hub_url');
  return row?.value || '';
}

async function fetchJsonWithTimeout(url, ms = 3200) {
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), ms);
  try {
    const resp = await fetch(url, { method: 'GET', credentials: 'include', signal: ctrl.signal, cache: 'no-store' });
    if (!resp.ok) return null;
    return await resp.json();
  } catch (_) {
    return null;
  } finally {
    clearTimeout(tid);
  }
}

export async function probeConnectivity() {
  const browserOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  if (!currentState.hubUrl) {
    currentState.hubUrl = await getConfiguredSchoolHubUrl().catch(() => '');
  }

  if (!browserOnline) {
    currentState = {
      ...currentState,
      browserOnline: false,
      apiReachable: false,
      hubActive: false,
      level: 'offline',
      lastCheckedAt: new Date().toISOString()
    };
    notify();
    return getCapabilitySnapshot();
  }

  // Probe primary SAARTH origin first
  const primaryRes = await fetchJsonWithTimeout(`${APP_CONFIG.apiBase}/offline/capabilities`, 3500);
  if (primaryRes?.success && primaryRes.data) {
    const caps = primaryRes.data;
    const isHub = caps.operatingLevel === 'school_hub' || Boolean(caps.hub?.enabled);
    currentState = {
      ...currentState,
      browserOnline: true,
      apiReachable: true,
      hubActive: isHub,
      hubName: isHub ? (caps.hub?.hubName || 'School Hub') : '',
      level: isHub ? 'school_hub' : 'online',
      serverCapabilities: caps.capabilities || {},
      lastCheckedAt: new Date().toISOString()
    };
    notify();
    return getCapabilitySnapshot();
  }

  // Probe optional configured School Hub LAN URL if primary origin unreachable
  if (currentState.hubUrl) {
    const hubRes = await fetchJsonWithTimeout(`${currentState.hubUrl}/api/hub/info`, 3000);
    if (hubRes?.success && hubRes.data) {
      currentState = {
        ...currentState,
        browserOnline: true,
        apiReachable: true,
        hubActive: true,
        hubName: hubRes.data.hubName || 'School Hub',
        level: 'school_hub',
        serverCapabilities: hubRes.data.capabilities || {},
        lastCheckedAt: new Date().toISOString()
      };
      notify();
      return getCapabilitySnapshot();
    }
  }

  currentState = {
    ...currentState,
    browserOnline,
    apiReachable: false,
    hubActive: false,
    level: 'offline',
    lastCheckedAt: new Date().toISOString()
  };
  notify();
  return getCapabilitySnapshot();
}

export function getActiveSyncApiBase() {
  if (currentState.level === 'school_hub' && currentState.hubUrl && !currentState.apiReachable) {
    return `${currentState.hubUrl}/api`;
  }
  if (currentState.hubActive && currentState.hubUrl && currentState.level === 'school_hub') {
    return `${currentState.hubUrl}/api`;
  }
  return APP_CONFIG.apiBase;
}

export function initCapabilityManager() {
  if (initStarted) return;
  initStarted = true;
  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => { probeConnectivity(); });
    window.addEventListener('offline', () => { probeConnectivity(); });
    window.addEventListener('focus', () => { probeConnectivity(); });
  }
  probeConnectivity().catch(() => {});
}
