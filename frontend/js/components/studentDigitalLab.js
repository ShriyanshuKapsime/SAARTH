import { apiRequest } from '../services/apiClient.js';
import { setSarthiAppState } from '../sarthi/screenContextCollector.js';
import { getCapabilitySnapshot } from '../offline/capabilityManager.js';
import {
  getDownloadedPackages,
  getDownloadedLabPackage,
  downloadLearningPackage,
  makeStorageKey
} from '../offline/downloadManager.js';
import { idbGet, idbPut } from '../offline/localDb.js';
import { createOfflineLabSession, runOfflineLabBenchAction } from '../offline/localAssessmentEngine.js';
import { enqueueOfflineEvent } from '../offline/syncManager.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatSafeRichText(text) {
  let html = escapeHtml(String(text || '').trim());
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  return html.replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
}

function formatFormulaEntryHtml(f) {
  if (typeof f === 'string') return `<code>${escapeHtml(f)}</code>`;
  if (f && typeof f === 'object') {
    const title = f.title ? String(f.title).trim() : '';
    const expr = String(f.expression || f.formula || f.latex || f.text || '').trim();
    const expl = String(f.explanation || f.meaning || '').trim();
    return `
      <div class="lab-formula-pill">
        ${title ? `<strong>${escapeHtml(title)}:</strong> ` : ''}
        ${expr ? `<code>${escapeHtml(expr)}</code>` : ''}
        ${expl ? `<span class="form-hint" style="margin-left:0.35rem;">: ${escapeHtml(expl)}</span>` : ''}
      </div>
    `;
  }
  return '';
}

function extractStepText(st) {
  if (typeof st === 'string') return st;
  if (st && typeof st === 'object') {
    const t = st.title ? `**${st.title}:** ` : '';
    const body = st.text || st.step || st.description || st.instruction || st.content || '';
    return `${t}${body}`.trim() || JSON.stringify(st);
  }
  return String(st || '');
}

function base64ToBlobUrl(base64, mimeType = 'audio/wav') {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}

function syllabusBadgeHtml(item) {
  if (item.syllabusStatus === 'teacher_assigned') {
    return '<span class="cnv-support-pill cnv-pill--minimal">Teacher Assigned</span>';
  }
  if (item.syllabusStatus === 'syllabus_kg_linked') {
    return '<span class="cnv-support-pill cnv-pill--minimal">Syllabus Linked</span>';
  }
  if (item.syllabusStatus === 'subject_aligned') {
    return '<span class="cnv-support-pill cnv-pill--mild">Subject Aligned</span>';
  }
  return '<span class="cnv-support-pill cnv-pill--neutral">Core Lab</span>';
}

function renderApparatusMiniSvg(apparatusId) {
  switch (apparatusId) {
    case 'battery':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <defs><linearGradient id="gBat" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f7d6be"/><stop offset="100%" stop-color="#dca27a"/></linearGradient></defs>
        <rect x="12" y="14" width="84" height="46" rx="7" fill="url(#gBat)" stroke="#8b4d24" stroke-width="2"/>
        <rect x="20" y="22" width="44" height="18" rx="3" fill="#231c16"/>
        <text x="42" y="34" text-anchor="middle" font-size="9" font-weight="700" fill="#fedb72">0–12V</text>
        <circle cx="80" cy="28" r="5" fill="#dc2626" stroke="#7f1d1d"/>
        <circle cx="80" cy="46" r="5" fill="#1e293b" stroke="#0f172a"/>
      </svg>`;
    case 'resistor':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <line x1="8" y1="36" x2="26" y2="36" stroke="#b86c39" stroke-width="3.5"/>
        <line x1="84" y1="36" x2="102" y2="36" stroke="#b86c39" stroke-width="3.5"/>
        <rect x="24" y="22" width="62" height="28" rx="7" fill="#eed6bd" stroke="#8b4d24" stroke-width="2"/>
        <path d="M 32 36 l 6 -9 l 8 18 l 8 -18 l 8 18 l 8 -18 l 8 9" fill="none" stroke="#3f2e21" stroke-width="2.4"/>
      </svg>`;
    case 'ammeter':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <circle cx="55" cy="36" r="27" fill="#f2f6ea" stroke="#3d4d21" stroke-width="2.5"/>
        <path d="M 36 42 A 20 20 0 0 1 74 42" fill="none" stroke="#94a3b8" stroke-width="2"/>
        <line x1="55" y1="45" x2="67" y2="25" stroke="#dc2626" stroke-width="2.2"/>
        <text x="55" y="57" text-anchor="middle" font-size="11" font-weight="700" fill="#1f1914">A</text>
      </svg>`;
    case 'voltmeter':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <rect x="24" y="10" width="62" height="52" rx="9" fill="#eff6ff" stroke="#1d4ed8" stroke-width="2.3"/>
        <path d="M 36 40 A 20 20 0 0 1 74 40" fill="none" stroke="#93c5fd" stroke-width="2"/>
        <line x1="55" y1="43" x2="65" y2="23" stroke="#1d4ed8" stroke-width="2.2"/>
        <text x="55" y="55" text-anchor="middle" font-size="11" font-weight="700" fill="#1e3a8a">V</text>
      </svg>`;
    case 'switch_key':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <rect x="18" y="34" width="74" height="22" rx="5" fill="#fef3c7" stroke="#b45309" stroke-width="1.8"/>
        <circle cx="34" cy="36" r="5" fill="#b45309"/><circle cx="76" cy="36" r="5" fill="#b45309"/>
        <line x1="34" y1="36" x2="72" y2="18" stroke="#1f1914" stroke-width="3.2" stroke-linecap="round"/>
      </svg>`;
    case 'retort_stand':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <rect x="18" y="56" width="60" height="9" rx="2.5" fill="#475569"/>
        <rect x="30" y="10" width="6.5" height="48" fill="#64748b"/>
        <rect x="34" y="20" width="44" height="6" rx="2" fill="#334155"/>
        <circle cx="72" cy="23" r="4" fill="#d97706"/>
      </svg>`;
    case 'pendulum_bob':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <line x1="55" y1="8" x2="55" y2="39" stroke="#334155" stroke-width="2"/>
        <circle cx="55" cy="48" r="14" fill="#d97706" stroke="#78350f" stroke-width="2"/>
        <circle cx="50" cy="43" r="4" fill="#fef3c7" opacity="0.7"/>
      </svg>`;
    case 'stopwatch':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <rect x="49" y="8" width="12" height="7" rx="2" fill="#334155"/>
        <circle cx="55" cy="40" r="22" fill="#fffbeb" stroke="#78350f" stroke-width="2.2"/>
        <line x1="55" y1="40" x2="55" y2="24" stroke="#dc2626" stroke-width="2"/>
      </svg>`;
    case 'meter_scale':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <rect x="10" y="26" width="90" height="20" rx="3" fill="#fde68a" stroke="#92400e" stroke-width="1.8"/>
        <path d="M22 26 v7 M34 26 v5 M46 26 v8 M58 26 v5 M70 26 v8 M82 26 v5 M92 26 v7" stroke="#78350f" stroke-width="1.5"/>
      </svg>`;
    case 'ppe_goggles':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <!-- Protective Goggles -->
        <path d="M 12 24 C 12 15 98 15 98 24 L 94 40 C 80 44 64 41 58 34 C 52 41 36 44 16 40 Z" fill="#dbeafe" stroke="#1e40af" stroke-width="2"/>
        <path d="M 22 23 L 34 23 L 26 36 L 18 36 Z" fill="#ffffff" opacity="0.55"/>
        <!-- Lab Glove icon accent -->
        <path d="M 72 48 L 80 42 L 85 52 L 90 44 L 94 56 C 95 62 76 66 72 58 Z" fill="#60a5fa" stroke="#1d4ed8" stroke-width="1.6"/>
      </svg>`;
    case 'ppe_set':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <!-- White Lab Coat + Goggles -->
        <path d="M 30 14 L 46 14 L 55 26 L 64 14 L 80 14 L 92 28 L 84 36 L 78 30 L 78 62 L 32 62 L 32 30 L 26 36 L 18 28 Z" fill="#ffffff" stroke="#475569" stroke-width="1.8"/>
        <line x1="55" y1="26" x2="55" y2="62" stroke="#94a3b8" stroke-width="1.4"/>
        <rect x="38" y="6" width="34" height="12" rx="5" fill="#bfdbfe" stroke="#1d4ed8" stroke-width="1.5"/>
      </svg>`;
    case 'test_tubes':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <rect x="12" y="54" width="86" height="9" rx="3" fill="#c68a59" stroke="#7c4724" stroke-width="1.5"/>
        <rect x="16" y="25" width="78" height="4" rx="1.5" fill="#d49b6c" stroke="#7c4724" stroke-width="1"/>
        <rect x="22" y="13" width="12" height="42" rx="6" fill="#fff" stroke="#475569" stroke-width="1.5"/>
        <rect x="23.5" y="33" width="9" height="21" rx="4.5" fill="#fca5a5"/>
        <rect x="40" y="13" width="12" height="42" rx="6" fill="#fff" stroke="#475569" stroke-width="1.5"/>
        <rect x="41.5" y="31" width="9" height="23" rx="4.5" fill="#93c5fd"/>
        <rect x="58" y="13" width="12" height="42" rx="6" fill="#fff" stroke="#475569" stroke-width="1.5"/>
        <rect x="59.5" y="35" width="9" height="19" rx="4.5" fill="#e2e8f0"/>
        <rect x="76" y="13" width="12" height="42" rx="6" fill="#fff" stroke="#475569" stroke-width="1.5"/>
        <rect x="77.5" y="30" width="9" height="24" rx="4.5" fill="#c4b5fd"/>
      </svg>`;
    case 'litmus_strips':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <!-- Blue Litmus turning red at tip -->
        <g transform="rotate(-14 38 36)">
          <rect x="30" y="12" width="15" height="48" rx="2" fill="#3b82f6" stroke="#1d4ed8" stroke-width="1.4"/>
          <rect x="30" y="42" width="15" height="18" rx="1" fill="#ef4444"/>
        </g>
        <!-- Red Litmus turning blue at tip -->
        <g transform="rotate(14 70 36)">
          <rect x="62" y="12" width="15" height="48" rx="2" fill="#ef4444" stroke="#b91c1c" stroke-width="1.4"/>
          <rect x="62" y="42" width="15" height="18" rx="1" fill="#2563eb"/>
        </g>
      </svg>`;
    case 'liquid_indicators':
    case 'phenolphthalein':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <!-- Amber & Clear Reagent Dropper Bottles -->
        <rect x="20" y="28" width="26" height="32" rx="4" fill="#d97706" stroke="#78350f" stroke-width="1.7"/>
        <rect x="27" y="20" width="12" height="8" fill="#cbd5e1" stroke="#475569"/>
        <rect x="28" y="10" width="10" height="11" rx="4" fill="#1e293b"/>
        <rect x="58" y="26" width="26" height="34" rx="4" fill="#f8fafc" stroke="#475569" stroke-width="1.7"/>
        <rect x="61" y="42" width="20" height="15" fill="#f472b6" opacity="0.75"/>
        <rect x="66" y="10" width="10" height="16" rx="4" fill="#be185d"/>
        <circle cx="93" cy="54" r="5" fill="#ec4899"/>
      </svg>`;
    case 'universal_ph':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <!-- Rainbow pH Chart Wheel/Bar 1-14 + Test Strip -->
        <rect x="14" y="18" width="12" height="24" rx="2" fill="#dc2626"/>
        <rect x="27" y="18" width="12" height="24" rx="2" fill="#f97316"/>
        <rect x="40" y="18" width="12" height="24" rx="2" fill="#eab308"/>
        <rect x="53" y="18" width="12" height="24" rx="2" fill="#22c55e"/>
        <rect x="66" y="18" width="12" height="24" rx="2" fill="#3b82f6"/>
        <rect x="79" y="18" width="12" height="24" rx="2" fill="#7c3aed"/>
        <text x="53" y="57" text-anchor="middle" font-size="10" font-weight="700" fill="#4e4237">pH 1 ── 7 ── 14</text>
      </svg>`;
    case 'burette':
    case 'burette_50ml':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <rect x="16" y="58" width="60" height="8" rx="2" fill="#3f362d"/>
        <rect x="26" y="8" width="6" height="50" fill="#64748b"/>
        <rect x="30" y="22" width="34" height="5" fill="#334155"/>
        <rect x="62" y="8" width="12" height="44" rx="2" fill="#e0f2fe" stroke="#334155" stroke-width="1.6"/>
        <rect x="57" y="49" width="22" height="4" rx="1.5" fill="#dc2626"/>
        <line x1="62" y1="16" x2="67" y2="16" stroke="#334155" stroke-width="1"/>
        <line x1="62" y1="24" x2="67" y2="24" stroke="#334155" stroke-width="1"/>
        <line x1="62" y1="32" x2="67" y2="32" stroke="#334155" stroke-width="1"/>
      </svg>`;
    case 'pipette_flask':
    case 'conical_flask':
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <!-- Volumetric Bulb Pipette -->
        <line x1="28" y1="8" x2="28" y2="56" stroke="#0284c7" stroke-width="3"/>
        <ellipse cx="28" cy="30" rx="6.5" ry="11" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.8"/>
        <!-- Erlenmeyer Conical Flask -->
        <path d="M58 14 L72 14 L88 56 C89 59 87 62 82 62 L48 62 C43 62 41 59 42 56 Z" fill="#fff" stroke="#475569" stroke-width="1.8"/>
        <path d="M47 45 L83 45 L86 58 L44 58 Z" fill="#fbcfe8"/>
      </svg>`;
    default:
      return `<svg viewBox="0 0 110 72" width="96" height="62" aria-hidden="true">
        <rect x="26" y="16" width="16" height="44" rx="8" fill="#dbeafe" stroke="#475569" stroke-width="1.8"/>
        <rect x="48" y="16" width="16" height="44" rx="8" fill="#fce7f3" stroke="#475569" stroke-width="1.8"/>
        <rect x="70" y="16" width="16" height="44" rx="8" fill="#dcfce7" stroke="#475569" stroke-width="1.8"/>
      </svg>`;
  }
}

export function initStudentDigitalLab(containerId, userId = null) {
  const root = document.getElementById(containerId);
  if (!root) return { loadCatalog: async () => {}, openExperiment: async () => {}, stopLabMedia: () => {} };

  let catalogData = null;
  let activeSession = null;
  let filterSubject = 'all';
  let filterMode = 'all';
  let searchTerm = '';
  let viewMode = 'catalog';
  let tutorOpen = false;
  let tutorConversationId = null;
  let tutorMessages = [];
  let tutorLoading = false;
  let largeText = null;
  let highContrast = null;
  let pendulumAnimId = null;
  let currentAudio = null;
  let currentAudioUrl = null;
  let mediaRecorder = null;
  let audioChunks = [];
  let micStream = null;
  let isRecordingVoice = false;

  // Interactive bench & assessment UI state
  let activeWiringTerminal = null;
  let localWires = [];
  let stage2AttemptFeedback = null;
  let showAssessmentReview = false;

  function stopAudio() {
    if (currentAudio) {
      try {
        currentAudio.pause();
        currentAudio.currentTime = 0;
      } catch (_) {}
      currentAudio = null;
    }
    if (currentAudioUrl) {
      URL.revokeObjectURL(currentAudioUrl);
      currentAudioUrl = null;
    }
  }

  function stopPendulumAnim() {
    if (pendulumAnimId) {
      cancelAnimationFrame(pendulumAnimId);
      pendulumAnimId = null;
    }
  }

  function stopLabMedia() {
    stopAudio();
    stopPendulumAnim();
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
    document.querySelectorAll('.lab-drag-ghost').forEach((el) => el.remove());
  }

  function syncWiresFromSession(session) {
    if (session?.experimentId !== 'phys_ohms_law') return;
    const raw = session.benchState?.wires || [];
    if (raw.length) {
      localWires = raw.map((w) => {
        if (typeof w === 'string' && w.includes('--')) {
          const [from, to] = w.split('--');
          return { from, to };
        }
        return w;
      }).filter((w) => w && w.from && w.to);
    } else if (session.benchState?.ammeterConnection === 'unconnected' && session.benchState?.voltmeterConnection === 'unconnected') {
      localWires = [];
    }
  }

  async function speakViaTutorVoice(text, language = 'en') {
    stopAudio();
    if (!text) return;
    try {
      const res = await apiRequest('/tutor/voice/synthesize', {
        method: 'POST',
        body: JSON.stringify({ text: String(text).slice(0, 1200), language, pace: 1.0 })
      });
      if (!res.data?.audioBase64) return;
      currentAudioUrl = base64ToBlobUrl(res.data.audioBase64, res.data.mimeType || 'audio/wav');
      currentAudio = new Audio(currentAudioUrl);
      await currentAudio.play();
    } catch (_) {}
  }

  async function saveOfflineLabState(session) {
    if (!userId || !session?.experimentId) return;
    await idbPut('localProgress', {
      storageKey: makeStorageKey(userId, `lab::${session.experimentId}`),
      ownerUserId: String(userId),
      kind: 'digital_lab_session',
      experimentId: session.experimentId,
      session,
      updatedAt: new Date().toISOString()
    });
  }

  async function loadCatalog() {
    const cap = getCapabilitySnapshot();
    const dlList = userId ? await getDownloadedPackages(userId).catch(() => []) : [];
    const dlLabIds = dlList.filter((d) => d.packageType === 'digital_lab').map((d) => d.contentId);

    const buildOfflineCatalog = async () => {
      const exps = [];
      for (const eid of dlLabIds) {
        const pkg = await getDownloadedLabPackage(userId, eid);
        const saved = await idbGet('localProgress', makeStorageKey(userId, `lab::${eid}`));
        if (pkg?.experiment) {
          const sess = saved?.session || pkg.sessionSnapshot || null;
          exps.push({
            ...pkg.experiment,
            apparatusSummary: (pkg.experiment.apparatus || []).map((a) => a.name || a.id),
            syllabusStatus: 'offline_downloaded',
            progress: sess ? { currentStage: sess.currentStage, status: sess.status, bestScorePct: sess.assessmentState?.bestScorePct || 0 } : null
          });
        }
      }
      catalogData = {
        offlineMode: true,
        downloadedLabIds: dlLabIds,
        student: { gradeOrLevel: 'Device Offline Mode', boardOrCurriculum: 'Downloaded Labs' },
        experiments: exps
      };
    };

    if (cap.level === 'offline') {
      await buildOfflineCatalog();
    } else {
      try {
        const qs = new URLSearchParams();
        if (filterSubject !== 'all') qs.set('subject', filterSubject);
        if (filterMode === 'assigned') qs.set('assignedOnly', 'true');
        if (filterMode === 'completed') qs.set('completedOnly', 'true');
        if (searchTerm.trim()) qs.set('search', searchTerm.trim());
        const res = await apiRequest(`/labs/catalog?${qs.toString()}`);
        catalogData = { ...res.data, downloadedLabIds: dlLabIds };
      } catch (err) {
        await buildOfflineCatalog();
        if (!catalogData?.experiments?.length) throw err;
      }
    }
    if (viewMode === 'catalog') renderCatalog();
  }

  async function openExperiment(experimentId, forceNew = false) {
    stopLabMedia();
    activeWiringTerminal = null;
    stage2AttemptFeedback = null;
    showAssessmentReview = false;

    const cap = getCapabilitySnapshot();
    const openLocal = async () => {
      const pkg = userId ? await getDownloadedLabPackage(userId, experimentId) : null;
      if (!pkg?.experiment) throw new Error('Download this Digital Lab experiment while online to run it offline.');
      const saved = !forceNew && userId ? await idbGet('localProgress', makeStorageKey(userId, `lab::${experimentId}`)) : null;
      activeSession = createOfflineLabSession(userId, pkg.experiment, saved?.session || pkg.sessionSnapshot || null);
      activeSession.contentVersion = pkg.contentVersion || '';
    };

    if (cap.level === 'offline') {
      await openLocal();
    } else {
      try {
        const res = await apiRequest('/labs/sessions', {
          method: 'POST',
          body: JSON.stringify({ experimentId, forceNew })
        });
        activeSession = res.data.session;
      } catch (_) {
        await openLocal();
      }
    }

    syncWiresFromSession(activeSession);
    viewMode = 'workspace';
    tutorConversationId = null;
    tutorMessages = [];
    renderWorkspace();
  }

  function renderCatalog() {
    stopLabMedia();
    const stu = catalogData?.student || {};
    const cnv = catalogData?.cnvAdaptations || {};
    const items = catalogData?.experiments || [];

    root.innerHTML = `
      <div class="lab-shell stack-md">
        <div class="lab-home-banner">
          <div>
            <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
              <h2 style="margin:0; font-size:1.35rem;">SAARTH Digital Laboratory</h2>
              <span class="status-badge status-badge--active">${escapeHtml(stu.gradeOrLevel || 'School Level')}</span>
              ${stu.boardOrCurriculum ? `<span class="status-badge">${escapeHtml(stu.boardOrCurriculum)}</span>` : ''}
            </div>
            <p class="form-hint" style="margin:0.2rem 0 0;">
              Interactive 3D Physics and Chemistry experiments aligned with your grade.
            </p>
          </div>

          <div class="lab-subject-tabs">
            <button type="button" class="btn btn--sm ${filterSubject === 'all' ? 'btn--primary' : 'btn--secondary'}" data-lab-subj="all">All Labs</button>
            <button type="button" class="btn btn--sm ${filterSubject === 'physics' ? 'btn--primary' : 'btn--secondary'}" data-lab-subj="physics">Physics Lab</button>
            <button type="button" class="btn btn--sm ${filterSubject === 'chemistry' ? 'btn--primary' : 'btn--secondary'}" data-lab-subj="chemistry">Chemistry Lab</button>
          </div>
        </div>

        <div class="lab-filter-bar">
          <div style="display:flex; gap:0.4rem; flex-wrap:wrap;">
            <button type="button" class="tutor-chip ${filterMode === 'all' ? 'lab-chip--active' : ''}" data-lab-mode="all">Available (${items.length})</button>
            <button type="button" class="tutor-chip ${filterMode === 'assigned' ? 'lab-chip--active' : ''}" data-lab-mode="assigned">Assigned by Teacher</button>
            <button type="button" class="tutor-chip ${filterMode === 'completed' ? 'lab-chip--active' : ''}" data-lab-mode="completed">Completed</button>
          </div>
          <input id="${containerId}-search" type="search" class="form-input" placeholder="Search chapter, topic, experiment..." value="${escapeHtml(searchTerm)}" style="max-width:260px;" />
        </div>

        ${items.length === 0 ? `
          <div class="portal-block">
            <p class="form-hint">No experiments matched this filter for ${escapeHtml(stu.gradeOrLevel || 'your grade')}.</p>
          </div>
        ` : `
          <div class="lab-catalog-grid">
            ${items.map((exp) => {
              const stageList = ['introduction', 'apparatus', 'perform', 'observations', 'calculations', 'conclusion', 'assessment', 'completed'];
              const stIdx = exp.progress?.currentStage ? stageList.indexOf(exp.progress.currentStage) : -1;
              const pct = exp.progress?.status === 'completed' ? 100 : (stIdx >= 0 ? Math.max(12, Math.round(((stIdx + 1) / stageList.length) * 100)) : 0);
              const cleanTopic = String(exp.chapterTopic || '').replace(/\s*[—–]\s*/g, ': ');
              return `
                <article class="cnv-card lab-exp-card lab-exp-card--${escapeHtml(exp.subject)}">
                  <div class="cnv-card-head">
                    <div class="cnv-card-title-row">
                      <span class="cnv-support-pill lab-subj-pill--${escapeHtml(exp.subject)}">${escapeHtml(exp.subject === 'physics' ? 'Physics' : 'Chemistry')}</span>
                      ${syllabusBadgeHtml(exp)}
                    </div>
                    <h3 class="cnv-card-title" style="margin:0.15rem 0 0;">${escapeHtml(exp.title)}</h3>
                    <div class="form-hint" style="margin:0; font-size:0.78rem;">
                      ${escapeHtml(cleanTopic)} · ${escapeHtml(exp.gradeRange)}${exp.linkedChapterTitle ? ` · Ch: ${escapeHtml(exp.linkedChapterTitle)}` : ''}
                    </div>
                  </div>

                  <div class="cnv-meter" aria-hidden="true">
                    <div class="cnv-meter-fill" style="width:${pct}%;"></div>
                  </div>

                  <p class="cnv-takeaway card-summary-clamp">${escapeHtml(exp.objective)}</p>

                  <div class="clean-card-foot">
                    <span class="form-hint" style="margin:0; font-size:0.78rem;">
                      ${exp.progress
                        ? (exp.progress.status === 'completed' ? `Done (${exp.progress.bestScorePct}%)` : `Stage: ${escapeHtml(exp.progress.currentStage)}`)
                        : 'Not Started'}
                    </span>
                    <div style="display:flex; gap:0.35rem; align-items:center;">
                      ${userId && getCapabilitySnapshot().level !== 'offline' ? `
                        <button type="button" class="btn btn--ghost btn--sm" data-dl-lab="${escapeHtml(exp.experimentId)}">
                          ${(catalogData.downloadedLabIds || []).includes(exp.experimentId) ? 'Offline Ready' : 'Download'}
                        </button>
                      ` : ''}
                      <button type="button" class="btn btn--primary btn--sm" data-enter-exp="${escapeHtml(exp.experimentId)}">
                        ${exp.progress && exp.progress.status !== 'completed' ? 'Resume' : (exp.progress?.status === 'completed' ? 'Re-open' : 'Enter Lab')}
                      </button>
                    </div>
                  </div>
                </article>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;

    root.querySelectorAll('[data-lab-subj]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filterSubject = btn.dataset.labSubj;
        loadCatalog();
      });
    });
    root.querySelectorAll('[data-lab-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filterMode = btn.dataset.labMode;
        loadCatalog();
      });
    });
    document.getElementById(`${containerId}-search`)?.addEventListener('input', (e) => {
      searchTerm = e.target.value;
      loadCatalog();
    });
    root.querySelectorAll('[data-enter-exp]').forEach((btn) => {
      btn.addEventListener('click', () => openExperiment(btn.dataset.enterExp));
    });
    root.querySelectorAll('[data-dl-lab]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = 'Saving...';
        try {
          await downloadLearningPackage({ userId, packageType: 'digital_lab', contentId: btn.dataset.dlLab });
          await loadCatalog();
        } catch (_) {
          btn.disabled = false;
          btn.textContent = 'Retry';
        }
      });
    });
  }

  const OHM_TERMINALS = {
    battery_pos: { x: 168, y: 158, label: '+', color: '#dc2626', comp: 'battery' },
    battery_neg: { x: 168, y: 196, label: '−', color: '#1e293b', comp: 'battery' },
    switch_in:   { x: 205, y: 84,  label: 'In', color: '#b45309', comp: 'switch_key' },
    switch_out:  { x: 288, y: 84,  label: 'Out', color: '#b45309', comp: 'switch_key' },
    ammeter_pos: { x: 405, y: 88,  label: '+', color: '#dc2626', comp: 'ammeter' },
    ammeter_neg: { x: 515, y: 88,  label: '−', color: '#1e293b', comp: 'ammeter' },
    resistor_in: { x: 425, y: 215, label: 'A', color: '#995528', comp: 'resistor' },
    resistor_out:{ x: 285, y: 215, label: 'B', color: '#995528', comp: 'resistor' },
    voltmeter_pos:{ x: 410, y: 294, label: '+', color: '#2563eb', comp: 'voltmeter' },
    voltmeter_neg:{ x: 300, y: 294, label: '−', color: '#1e293b', comp: 'voltmeter' }
  };

  function renderBenchSvg(session) {
    const b = session.benchState || {};
    const expId = session.experimentId;

    if (expId === 'phys_ohms_law') {
      const placed = new Set(b.placedComponents || []);
      const isShort = b.faultState === 'short_circuit_ammeter';
      const activeLoop = b.circuitValid && b.switchClosed;

      const amCur = Number(b.measuredCurrentA || 0);
      const vmVolt = Number(b.measuredVoltageV || 0);
      const amAngle = -52 + Math.min(3, amCur) / 3 * 104;
      const vmAngle = -52 + Math.min(12, vmVolt) / 12 * 104;
      const powerFactor = Math.min(1, (vmVolt * amCur) / 28);

      const wiresSvg = localWires.map((w, idx) => {
        const p1 = OHM_TERMINALS[w.from];
        const p2 = OHM_TERMINALS[w.to];
        if (!p1 || !p2) return '';
        const mx = (p1.x + p2.x) / 2;
        const my = (p1.y + p2.y) / 2 + ((w.from.includes('voltmeter') || w.to.includes('voltmeter')) ? 24 : -18);
        const isVWire = w.from.startsWith('voltmeter') || w.to.startsWith('voltmeter');
        const col = isShort ? '#dc2626' : (isVWire ? '#2563eb' : '#b86c39');
        const d = `M ${p1.x} ${p1.y} Q ${mx.toFixed(0)} ${my.toFixed(0)} ${p2.x} ${p2.y}`;
        return `
          <g class="lab-wire-group" data-remove-wire="${idx}" style="cursor:pointer;">
            <title>Click to disconnect ${w.from} ↔ ${w.to}</title>
            <path d="${d}" fill="none" stroke="rgba(0,0,0,0.16)" stroke-width="6.5" stroke-linecap="round" transform="translate(2,3)"/>
            <path d="${d}" fill="none" stroke="${col}" stroke-width="4.5" stroke-linecap="round"/>
            ${activeLoop && !isVWire ? `<path d="${d}" fill="none" stroke="#fef08a" stroke-width="2" stroke-dasharray="4 10" stroke-linecap="round"><animate attributeName="stroke-dashoffset" from="28" to="0" dur="1.1s" repeatCount="indefinite"/></path>` : ''}
          </g>
        `;
      }).join('');

      return `
        <svg viewBox="0 0 680 350" class="lab-bench-svg lab-bench-dropzone" data-bench-dropzone="phys_ohms_law" role="img" aria-label="Interactive 3D Ohm's Law Bench">
          <defs>
            <linearGradient id="tableGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fcf8ef"/><stop offset="100%" stop-color="#ede3d0"/></linearGradient>
            <linearGradient id="casingMetal" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f6e0ce"/><stop offset="100%" stop-color="#dda982"/></linearGradient>
            <filter id="benchShadow" x="-10%" y="-10%" width="125%" height="130%"><feDropShadow dx="2" dy="4" stdDeviation="3" flood-color="#3b2f24" flood-opacity="0.2"/></filter>
          </defs>
          <rect x="10" y="10" width="660" height="330" rx="12" fill="url(#tableGrad)" stroke="#c7b99f" stroke-width="1.5"/>
          <path d="M 10 322 L 670 322 L 664 340 L 16 340 Z" fill="#d8cbb3"/>
          <text x="26" y="32" font-size="12" font-weight="700" fill="#4e4237">3D OHM'S LAW ELECTRICAL WORKBENCH</text>
          <text x="652" y="32" text-anchor="end" font-size="11" fill="#6e6053">Drag instruments onto table · Click two brass posts to wire</text>

          ${!placed.has('battery') ? `<rect x="44" y="128" width="126" height="88" rx="8" fill="none" stroke="#b8a890" stroke-dasharray="5 4"/><text x="107" y="176" text-anchor="middle" font-size="11" fill="#7c6e5c">Drop DC Supply Here</text>` : ''}
          ${!placed.has('switch_key') ? `<rect x="195" y="54" width="104" height="50" rx="8" fill="none" stroke="#b8a890" stroke-dasharray="5 4"/><text x="247" y="83" text-anchor="middle" font-size="11" fill="#7c6e5c">Drop Switch Here</text>` : ''}
          ${!placed.has('ammeter') ? `<rect x="396" y="42" width="128" height="94" rx="12" fill="none" stroke="#b8a890" stroke-dasharray="5 4"/><text x="460" y="92" text-anchor="middle" font-size="11" fill="#7c6e5c">Drop Ammeter (A)</text>` : ''}
          ${!placed.has('resistor') ? `<rect x="275" y="182" width="160" height="58" rx="8" fill="none" stroke="#b8a890" stroke-dasharray="5 4"/><text x="355" y="215" text-anchor="middle" font-size="11" fill="#7c6e5c">Drop Resistor R Here</text>` : ''}
          ${!placed.has('voltmeter') ? `<rect x="290" y="264" width="130" height="62" rx="8" fill="none" stroke="#b8a890" stroke-dasharray="5 4"/><text x="355" y="298" text-anchor="middle" font-size="11" fill="#7c6e5c">Drop Voltmeter (V)</text>` : ''}

          <g opacity="${placed.has('battery') ? 1 : 0.12}" filter="${placed.has('battery') ? 'url(#benchShadow)' : ''}">
            <rect x="44" y="128" width="126" height="88" rx="8" fill="url(#casingMetal)" stroke="#8b4d24" stroke-width="2"/>
            <rect x="44" y="206" width="126" height="10" rx="3" fill="#a86a3f"/>
            <rect x="56" y="140" width="76" height="28" rx="4" fill="#231c16"/>
            <text x="94" y="159" text-anchor="middle" font-size="13" font-weight="700" fill="#fedb72">${Number(b.voltageV || 0).toFixed(1)} V</text>
            <circle cx="94" cy="186" r="11" fill="#4e4237" stroke="#f5efe4" stroke-width="1.5"/>
            <line x1="94" y1="186" x2="${94 + Math.cos((Number(b.voltageV || 3) / 12) * 4 - 2) * 8}" y2="${186 + Math.sin((Number(b.voltageV || 3) / 12) * 4 - 2) * 8}" stroke="#fedb72" stroke-width="2"/>
            <text x="64" y="198" font-size="9.5" font-weight="700" fill="#4e4237">DC SUPPLY</text>
          </g>

          <g opacity="${placed.has('switch_key') ? 1 : 0.12}" filter="${placed.has('switch_key') ? 'url(#benchShadow)' : ''}">
            <rect x="195" y="60" width="104" height="44" rx="6" fill="#fef3c7" stroke="#b45309" stroke-width="1.8"/>
            <rect x="195" y="96" width="104" height="8" rx="2" fill="#d97706" opacity="0.45"/>
            <line x1="210" y1="84" x2="${b.switchClosed ? 284 : 268}" y2="${b.switchClosed ? 84 : 58}" stroke="#1f1914" stroke-width="4" stroke-linecap="round"/>
            <text x="247" y="102" text-anchor="middle" font-size="10" font-weight="700" fill="#78350f">Switch: ${b.switchClosed ? 'CLOSED' : 'OPEN'}</text>
          </g>

          <g opacity="${placed.has('ammeter') ? 1 : 0.12}" filter="${placed.has('ammeter') ? 'url(#benchShadow)' : ''}">
            <rect x="396" y="42" width="128" height="94" rx="12" fill="#eef3e1" stroke="#3d4d21" stroke-width="2.2"/>
            <path d="M 424 102 A 36 36 0 0 1 496 102" fill="#ffffff" stroke="#94a3b8" stroke-width="1.5"/>
            <line x1="460" y1="103" x2="460" y2="66" stroke="#dc2626" stroke-width="2.2" transform="rotate(${amAngle.toFixed(1)} 460 103)"/>
            <circle cx="460" cy="103" r="4" fill="#1f1914"/>
            <rect x="425" y="109" width="70" height="20" rx="3" fill="#231c16"/>
            <text x="460" y="123" text-anchor="middle" font-size="12" font-weight="700" fill="#bbf7d0">${amCur.toFixed(2)} A</text>
            <text x="460" y="56" text-anchor="middle" font-size="10" font-weight="700" fill="#3d4d21">AMMETER (0–3 A)</text>
          </g>

          <g opacity="${placed.has('resistor') ? 1 : 0.12}" filter="${placed.has('resistor') ? 'url(#benchShadow)' : ''}">
            <rect x="275" y="186" width="160" height="52" rx="8" fill="#ebd5c0" stroke="#8b4d24" stroke-width="2"/>
            <rect x="296" y="198" width="118" height="28" rx="5" fill="rgba(220, 38, 38, ${(powerFactor * 0.25).toFixed(2)})" stroke="#9a5c32"/>
            <path d="M 304 212 l 9 -10 l 11 20 l 11 -20 l 11 20 l 11 -20 l 11 20 l 11 -20 l 11 20 l 9 -10" fill="none" stroke="#2c221b" stroke-width="2.5"/>
            <text x="355" y="179" text-anchor="middle" font-size="11" font-weight="700" fill="#4e4237">Nichrome Resistor R</text>
          </g>

          <g opacity="${placed.has('voltmeter') ? 1 : 0.12}" filter="${placed.has('voltmeter') ? 'url(#benchShadow)' : ''}">
            <rect x="290" y="262" width="130" height="64" rx="9" fill="#eff6ff" stroke="#1d4ed8" stroke-width="2.2"/>
            <path d="M 326 300 A 29 29 0 0 1 384 300" fill="#ffffff" stroke="#93c5fd" stroke-width="1.4"/>
            <line x1="355" y1="301" x2="355" y2="274" stroke="#1d4ed8" stroke-width="2" transform="rotate(${vmAngle.toFixed(1)} 355 301)"/>
            <rect x="316" y="303" width="78" height="19" rx="3" fill="#1e293b"/>
            <text x="355" y="317" text-anchor="middle" font-size="11.5" font-weight="700" fill="#93c5fd">${vmVolt.toFixed(2)} V</text>
            <text x="355" y="274" text-anchor="middle" font-size="9.5" font-weight="700" fill="#1e3a8a">VOLTMETER</text>
          </g>

          ${wiresSvg}

          ${Object.entries(OHM_TERMINALS).map(([tid, t]) => {
            if (!placed.has(t.comp)) return '';
            const isSelected = activeWiringTerminal === tid;
            return `
              <g data-terminal-id="${tid}" style="cursor:crosshair;">
                <title>${escapeHtml(tid.replace('_', ' '))} terminal, click to connect wire</title>
                ${isSelected ? `<circle cx="${t.x}" cy="${t.y}" r="13" fill="none" stroke="#d97706" stroke-width="2.5" stroke-dasharray="3 2"/>` : ''}
                <circle cx="${t.x}" cy="${t.y}" r="7.5" fill="#d97706" stroke="${t.color}" stroke-width="2.5"/>
                <circle cx="${t.x - 1.5}" cy="${t.y - 1.5}" r="2" fill="#fef3c7"/>
                <text x="${t.x}" y="${t.y - 11}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#1f1914">${escapeHtml(t.label)}</text>
              </g>
            `;
          }).join('')}
        </svg>
      `;
    }

    if (expId === 'phys_simple_pendulum') {
      const lengthPx = 70 + ((Number(b.lengthM || 0.8) - 0.4) / 1.0) * 145;
      const rad = ((Number(b.angleDeg || 10)) * Math.PI) / 180;
      const bobX = 285 + Math.sin(rad) * lengthPx;
      const bobY = 54 + Math.cos(rad) * lengthPx;
      return `
        <svg viewBox="0 0 680 330" class="lab-bench-svg lab-bench-dropzone" data-bench-dropzone="phys_simple_pendulum" role="img" aria-label="Interactive 3D Simple Pendulum Bench">
          <defs>
            <radialGradient id="brassBob" cx="35%" cy="32%" r="65%"><stop offset="0%" stop-color="#fef3c7"/><stop offset="45%" stop-color="#d97706"/><stop offset="100%" stop-color="#78350f"/></radialGradient>
            <linearGradient id="woodDesk" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fcf8ef"/><stop offset="100%" stop-color="#e9decb"/></linearGradient>
          </defs>
          <rect x="8" y="8" width="664" height="314" rx="12" fill="url(#woodDesk)" stroke="#c7b99f" stroke-width="1.5"/>
          <rect x="8" y="294" width="664" height="28" rx="4" fill="#d7c8ae"/>
          <text x="24" y="30" font-size="12" font-weight="700" fill="#4e4237">3D SIMPLE PENDULUM &amp; STOPWATCH BENCH</text>

          <rect x="118" y="54" width="16" height="225" rx="2" fill="#fde68a" stroke="#92400e" stroke-width="1.3"/>
          <text x="126" y="48" text-anchor="middle" font-size="9.5" font-weight="700" fill="#78350f">L (m)</text>
          ${[0.4, 0.6, 0.8, 1.0, 1.2, 1.4].map((v) => {
            const py = 54 + (70 + ((v - 0.4) / 1.0) * 145);
            return `<line x1="118" y1="${py.toFixed(0)}" x2="134" y2="${py.toFixed(0)}" stroke="#78350f" stroke-width="1.2"/><text x="112" y="${(py + 3).toFixed(0)}" text-anchor="end" font-size="9" fill="#4e4237">${v.toFixed(1)}</text>`;
          }).join('')}

          <g opacity="${b.standPlaced ? 1 : 0.2}">
            <ellipse cx="285" cy="296" rx="34" ry="7" fill="rgba(0,0,0,0.12)"/>
            <rect x="150" y="278" width="120" height="16" rx="4" fill="#3f362d"/>
            <rect x="176" y="44" width="12" height="236" rx="3" fill="#6e6053"/>
            <rect x="176" y="46" width="118" height="10" rx="3" fill="#3f362d"/>
            <path d="M 255 54 A 30 30 0 0 0 315 54 Z" fill="#fef3c7" opacity="0.7" stroke="#92400e"/>
            <circle cx="285" cy="54" r="5" fill="#1f1914"/>
          </g>

          <line x1="285" y1="54" x2="285" y2="290" stroke="#b8a890" stroke-dasharray="4 4" stroke-width="1.5"/>

          <g opacity="${b.bobAttached ? 1 : 0.18}">
            <line id="${containerId}-pend-string" x1="285" y1="54" x2="${bobX.toFixed(1)}" y2="${bobY.toFixed(1)}" stroke="#1f1914" stroke-width="2.2"/>
            <circle id="${containerId}-pend-bob" cx="${bobX.toFixed(1)}" cy="${bobY.toFixed(1)}" r="16" fill="url(#brassBob)" stroke="#78350f" stroke-width="2"/>
          </g>

          <rect x="448" y="46" width="204" height="160" rx="12" fill="#f7efe1" stroke="#b8a890" stroke-width="2"/>
          <rect x="466" y="64" width="168" height="44" rx="6" fill="#1e293b"/>
          <text id="${containerId}-pend-time-txt" x="550" y="93" text-anchor="middle" font-size="22" font-weight="700" fill="#fde047">${Number(b.stopwatchTimeS || 0).toFixed(2)} s</text>
          <text x="468" y="130" font-size="12.5" fill="#1f1914">Effective Length L: <tspan font-weight="700">${Number(b.lengthM || 0.8).toFixed(2)} m</tspan></text>
          <text x="468" y="152" font-size="12.5" fill="#1f1914">Release Angle θ: <tspan font-weight="700">${Number(b.angleDeg || 10)}°</tspan></text>
          <text id="${containerId}-pend-osc-txt" x="468" y="174" font-size="12.5" fill="#1f1914">Timed Swings N: <tspan font-weight="700">${b.oscillationsElapsed || 0}</tspan></text>
          <text x="468" y="195" font-size="11.5" font-weight="700" fill="${Number(b.angleDeg) > 15 ? '#dc2626' : '#3d4d21'}">${Number(b.angleDeg) > 15 ? ' Large Angle Error Active' : ' Small-Angle SHM Valid'}</text>
        </svg>
      `;
    }

    if (expId === 'chem_acid_base_indicators') {
      const tubes = b.tubes || {};
      const ids = ['S1', 'S2', 'S3', 'S4'];
      return `
        <svg viewBox="0 0 680 340" class="lab-bench-svg lab-bench-dropzone" data-bench-dropzone="chem_acid_base_indicators" role="img" aria-label="Interactive 3D Chemistry Acid-Base Rack">
          <defs>
            <linearGradient id="chemDesk" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f8fafc"/><stop offset="100%" stop-color="#e2e8f0"/></linearGradient>
            <linearGradient id="teakRackTop" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#e5ae7e"/><stop offset="100%" stop-color="#b4713e"/></linearGradient>
            <linearGradient id="teakRackBase" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#c98552"/><stop offset="100%" stop-color="#7c4724"/></linearGradient>
            <linearGradient id="tubeGlass" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="rgba(255,255,255,0.85)"/><stop offset="30%" stop-color="rgba(255,255,255,0.2)"/><stop offset="80%" stop-color="rgba(226,232,240,0.45)"/><stop offset="100%" stop-color="rgba(148,163,184,0.7)"/></linearGradient>
            <filter id="chemShadow" x="-10%" y="-10%" width="125%" height="130%"><feDropShadow dx="2" dy="5" stdDeviation="3.5" flood-color="#1e293b" flood-opacity="0.22"/></filter>
          </defs>

          <!-- 3D Epoxy Chemical Lab Benchtop -->
          <rect x="8" y="8" width="664" height="324" rx="12" fill="url(#chemDesk)" stroke="#94a3b8" stroke-width="1.5"/>
          <path d="M 8 292 L 672 292 L 664 332 L 16 332 Z" fill="#cbd5e1"/>
          <text x="24" y="30" font-size="12" font-weight="700" fill="#1e293b">3D CHEMISTRY WORKBENCH · DRAG REAGENTS OR WASH BOTTLE ONTO TUBES</text>

          <!-- Interactive PPE Goggles Drop Zone -->
          <g data-chem-ppe-drop="true" style="cursor:pointer;">
            <rect x="472" y="13" width="184" height="32" rx="16" fill="${b.ppeWorn ? '#dcfce7' : '#fee2e2'}" stroke="${b.ppeWorn ? '#16a34a' : '#dc2626'}" stroke-width="1.8"/>
            <text x="564" y="33" text-anchor="middle" font-size="11.5" font-weight="700" fill="${b.ppeWorn ? '#166534' : '#991b1b'}">${b.ppeWorn ? ' Safety Goggles ON' : ' Drag PPE / Tap Here'}</text>
          </g>

          <!-- 3D Perspective Teakwood Rack Posts & Shelves -->
          <g filter="url(#chemShadow)">
            <rect x="64" y="114" width="14" height="148" rx="3" fill="#8b4d24"/>
            <rect x="602" y="114" width="14" height="148" rx="3" fill="#8b4d24"/>
            <path d="M 48 110 L 632 110 L 620 124 L 60 124 Z" fill="url(#teakRackTop)" stroke="#7c4724" stroke-width="1.4"/>
            <path d="M 44 246 L 636 246 L 626 274 L 54 274 Z" fill="url(#teakRackBase)" stroke="#5c3318" stroke-width="1.6"/>
          </g>

          ${ids.map((sid, i) => {
            const x = 136 + i * 136;
            const t = tubes[sid] || {};
            const isSel = b.activeSampleId === sid;
            const isStripTest = ['blue_litmus', 'red_litmus', 'universal_ph'].includes(t.testedIndicator);
            const stripDryColor = t.testedIndicator === 'blue_litmus' ? '#3b82f6' : (t.testedIndicator === 'red_litmus' ? '#ef4444' : '#eab308');
            return `
              <g data-chem-tube-drop="${sid}" class="chem-tube-target ${isSel ? 'is-selected' : ''}" style="cursor:pointer;">
                <!-- Drop Target Invisible Hitbox -->
                <rect x="${x - 46}" y="48" width="92" height="232" rx="14" fill="${isSel ? 'rgba(184,108,57,0.08)' : 'transparent'}" stroke="${isSel ? '#b86c39' : 'transparent'}" stroke-width="2" stroke-dasharray="5 3"/>

                <!-- Wooden Rack Hole Collar -->
                <ellipse cx="${x}" cy="117" rx="31" ry="6" fill="#5c3318"/>
                <ellipse cx="${x}" cy="252" rx="28" ry="6" fill="rgba(0,0,0,0.22)"/>

                <!-- Reagent Liquid Inside 3D Glass Tube -->
                <path d="M ${x - 24} 138 L ${x + 24} 138 L ${x + 24} 226 C ${x + 24} 248 ${x - 24} 248 ${x - 24} 226 Z" fill="${escapeHtml(t.observedHex || '#f1f5f9')}" opacity="0.9"/>
                <ellipse cx="${x}" cy="138" rx="24" ry="5" fill="rgba(255,255,255,0.5)"/>

                <!-- Litmus / Universal Indicator Paper Strip Dipped into Liquid -->
                ${isStripTest ? `
                  <g transform="rotate(6 ${x} 130)">
                    <rect x="${x - 6}" y="54" width="12" height="72" fill="${stripDryColor}" stroke="#475569" stroke-width="0.9"/>
                    <rect x="${x - 6}" y="124" width="12" height="36" fill="${escapeHtml(t.observedHex || '#94a3b8')}" stroke="#475569" stroke-width="0.9"/>
                  </g>
                ` : ''}

                <!-- 3D Cylindrical Borosilicate Glass Wall + Flared Rim -->
                <path d="M ${x - 26} 62 L ${x + 26} 62 L ${x + 26} 226 C ${x + 26} 252 ${x - 26} 252 ${x - 26} 226 Z" fill="url(#tubeGlass)" stroke="${isSel ? '#b86c39' : '#64748b'}" stroke-width="${isSel ? 2.6 : 1.7}"/>
                <ellipse cx="${x}" cy="62" rx="28" ry="5" fill="#f8fafc" stroke="#64748b" stroke-width="1.6"/>
                <line x1="${x - 16}" y1="74" x2="${x - 16}" y2="220" stroke="#ffffff" stroke-width="3.2" opacity="0.65" stroke-linecap="round"/>

                <!-- Front Sample Badge -->
                <rect x="${x - 19}" y="76" width="38" height="22" rx="5" fill="#ffffff" stroke="#cbd5e1"/>
                <text x="${x}" y="91" text-anchor="middle" font-size="13.5" font-weight="700" fill="#1e293b">${sid}</text>

                <!-- Result Tag Under Tube -->
                <text x="${x}" y="294" text-anchor="middle" font-size="11" font-weight="700" fill="#1e293b">${escapeHtml(t.testedIndicator ? t.testedIndicator.replace('_', ' ') : 'Untested · Drop Here')}</text>
                <text x="${x}" y="311" text-anchor="middle" font-size="10.5" fill="#475569">${escapeHtml(t.observedColorName || 'Tap or drop reagent')}</text>
              </g>
            `;
          }).join('')}
        </svg>
      `;
    }

    // CHEMISTRY 2: 3D VOLUMETRIC TITRATION BENCH
    const volAdded = Number(b.currentVolumeAddedMl || 0);
    const liquidTopY = 54 + (volAdded / 50.0) * 118;
    return `
      <svg viewBox="0 0 680 340" class="lab-bench-svg lab-bench-dropzone" data-bench-dropzone="chem_titration" role="img" aria-label="Interactive 3D Volumetric Titration Bench">
        <defs>
          <linearGradient id="titDesk" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f8fafc"/><stop offset="100%" stop-color="#e2e8f0"/></linearGradient>
          <linearGradient id="flaskShade" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="rgba(255,255,255,0.85)"/><stop offset="35%" stop-color="rgba(255,255,255,0.22)"/><stop offset="100%" stop-color="rgba(148,163,184,0.58)"/></linearGradient>
          <filter id="titShadow" x="-10%" y="-10%" width="125%" height="130%"><feDropShadow dx="2" dy="4" stdDeviation="3" flood-color="#1e293b" flood-opacity="0.2"/></filter>
        </defs>

        <rect x="8" y="8" width="664" height="324" rx="12" fill="url(#titDesk)" stroke="#94a3b8" stroke-width="1.5"/>
        <path d="M 8 292 L 672 292 L 664 332 L 16 332 Z" fill="#cbd5e1"/>
        <text x="24" y="30" font-size="12" font-weight="700" fill="#1e293b">3D VOLUMETRIC TITRATION BENCH (0.10 M NaOH vs 20.0 mL HCl)</text>

        <!-- Stand + Dual Clamp Jaws -->
        <g filter="url(#titShadow)">
          <rect x="122" y="280" width="192" height="16" rx="4" fill="#334155"/>
          <rect x="144" y="38" width="12" height="244" rx="3" fill="#64748b"/>
          <rect x="150" y="92" width="76" height="10" rx="2" fill="#334155"/>
          <ellipse cx="238" cy="283" rx="64" ry="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>
        </g>

        <!-- Burette Drop Target -->
        <g data-tit-drop-zone="burette" class="chem-drop-target">
          <rect x="210" y="38" width="56" height="175" rx="8" fill="transparent" stroke="${b.buretteFilled ? 'transparent' : '#b86c39'}" stroke-dasharray="4 3" stroke-width="1.8"/>
          <!-- 3D Graduated 50 mL Burette -->
          <rect x="226" y="44" width="24" height="146" rx="3" fill="#ffffff" stroke="#475569" stroke-width="2"/>
          ${b.buretteFilled ? `<rect x="228" y="${liquidTopY.toFixed(1)}" width="20" height="${Math.max(4, 188 - liquidTopY).toFixed(1)}" fill="#bfdbfe"/><ellipse cx="238" cy="${liquidTopY.toFixed(1)}" rx="9.5" ry="2.5" fill="#60a5fa"/>` : ''}
          ${[0, 10, 20, 30, 40, 50].map((ml) => {
            const gy = 54 + (ml / 50) * 118;
            return `<line x1="226" y1="${gy.toFixed(0)}" x2="235" y2="${gy.toFixed(0)}" stroke="#334155" stroke-width="1.2"/><text x="219" y="${(gy + 3).toFixed(0)}" text-anchor="end" font-size="8.5" font-weight="700" fill="#334155">${ml}</text>`;
          }).join('')}
          <line x1="231" y1="50" x2="231" y2="180" stroke="#ffffff" stroke-width="2.5" opacity="0.65"/>
          ${!b.buretteFilled ? `<text x="238" y="114" text-anchor="middle" font-size="9.5" font-weight="700" fill="#7c4724">Drop NaOH</text>` : ''}
        </g>

        <!-- Clickable Stopcock Valve (click tap to dispense 0.5 mL) -->
        <g data-tit-svg-drop="0.5" style="cursor:pointer;">
          <title>Click PTFE Stopcock to release +0.5 mL NaOH drop-by-drop</title>
          <rect x="216" y="191" width="44" height="10" rx="4" fill="#dc2626" stroke="#991b1b"/>
          <path d="M 235 201 L 241 201 L 238 218 Z" fill="#64748b"/>
          ${volAdded > 0 ? `<circle cx="238" cy="222" r="3.2" fill="#93c5fd"><animate attributeName="cy" values="219;246;219" dur="1.2s" repeatCount="2"/></circle>` : ''}
        </g>

        <!-- Conical Flask Drop Target -->
        <g data-tit-drop-zone="flask" class="chem-drop-target">
          <rect x="184" y="218" width="108" height="72" rx="10" fill="transparent" stroke="${!b.pipettedAnalyte || !b.indicatorAdded ? '#b86c39' : 'transparent'}" stroke-dasharray="4 3" stroke-width="1.8"/>
          ${b.pipettedAnalyte ? `
            <path d="M 207 254 L 269 254 L 284 282 L 192 282 Z" fill="${escapeHtml(b.flaskColorHex || '#f1f5f9')}"/>
            <ellipse cx="238" cy="254" rx="30" ry="4.5" fill="rgba(255,255,255,0.55)"/>
          ` : ''}
          <path d="M 223 224 L 253 224 L 287 279 C 289 283 286 286 281 286 L 195 286 C 190 286 187 283 189 279 Z" fill="url(#flaskShade)" stroke="#475569" stroke-width="2"/>
          <ellipse cx="238" cy="224" rx="16" ry="3.5" fill="#f8fafc" stroke="#475569" stroke-width="1.5"/>
          <line x1="210" y1="252" x2="201" y2="275" stroke="#ffffff" stroke-width="3" opacity="0.65" stroke-linecap="round"/>
        </g>

        <!-- Meniscus & Endpoint Dashboard Panel -->
        <rect x="354" y="48" width="300" height="236" rx="10" fill="#fffdf8" stroke="#cbd5e1" stroke-width="1.6" filter="url(#titShadow)"/>
        <text x="372" y="74" font-size="12" font-weight="700" fill="#1e293b">VOLUMETRIC INSTRUMENTATION READOUT</text>
        <text x="372" y="102" font-size="13" fill="#334155">1. PPE Safety: <tspan font-weight="700" fill="${b.ppeWorn ? '#15803d' : '#b91c1c'}">${b.ppeWorn ? 'Goggles &amp; Coat ON ' : 'Drag PPE onto bench'}</tspan></text>
        <text x="372" y="126" font-size="13" fill="#334155">2. Burette (0.10 M NaOH): <tspan font-weight="700">${b.buretteFilled ? '0.0 mL Zeroed ' : 'Drag NaOH onto Burette'}</tspan></text>
        <text x="372" y="150" font-size="13" fill="#334155">3. Conical Flask: <tspan font-weight="700">${b.pipettedAnalyte ? (b.indicatorAdded ? '20 mL HCl + Indicator ' : 'Drop Phenolphthalein') : 'Drag 20 mL HCl onto Flask'}</tspan></text>
        <rect x="372" y="168" width="264" height="48" rx="7" fill="#1e293b"/>
        <text x="504" y="198" text-anchor="middle" font-size="19" font-weight="700" fill="#fde047">V₂ Added: ${volAdded.toFixed(1)} mL</text>
        <text x="372" y="240" font-size="12.5" font-weight="700" fill="#9d174d">Endpoint State: ${escapeHtml(b.flaskColorName || 'Flask Empty')}</text>
        <text x="372" y="264" font-size="11" fill="#64748b">Tip: Drag items above OR click red stopcock to release +0.5 mL.</text>
      </svg>
    `;
  }

  function renderObservationGraphSvg(session) {
    const spec = session.experiment?.observationSchema?.graphSpec;
    const trials = session.trials || [];
    if (!spec) return '';

    const pts = trials.map((t, idx) => ({
      n: t.trialNumber || (idx + 1),
      x: Number(t.measurements?.[spec.xKey] ?? t.calculated?.[spec.xKey] ?? 0),
      y: Number(t.measurements?.[spec.yKey] ?? t.calculated?.[spec.yKey] ?? 0)
    })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));

    if (pts.length < 2) {
      return `
        <div class="lab-graph-box">
          <div class="form-hint" style="margin:0;">
            <strong>Observation Plot:</strong> Record at least 2 distinct trials (change ${escapeHtml(spec.xLabel)} between readings) to generate the ${escapeHtml(spec.yLabel)} vs ${escapeHtml(spec.xLabel)} graph.
          </div>
        </div>
      `;
    }

    const maxX = Math.max(...pts.map((p) => p.x), 0.1) * 1.15;
    const maxY = Math.max(...pts.map((p) => p.y), 0.1) * 1.15;
    const toSvg = (p) => ({
      n: p.n,
      rawX: p.x,
      rawY: p.y,
      sx: 58 + (p.x / maxX) * 320,
      sy: 195 - (p.y / maxY) * 162
    });
    const sorted = pts.slice().sort((a, b) => a.x - b.x).map(toSvg);
    const polyPts = sorted.map((s) => `${s.sx.toFixed(1)},${s.sy.toFixed(1)}`).join(' ');

    const sumXY = pts.reduce((a, p) => a + p.x * p.y, 0);
    const sumXX = pts.reduce((a, p) => a + p.x * p.x, 0);
    const slope = sumXX > 0 ? sumXY / sumXX : 0;
    const fitEnd = toSvg({ x: maxX / 1.1, y: Math.min(maxY / 1.05, slope * (maxX / 1.1)) });

    return `
      <div class="lab-graph-box">
        <div class="form-hint" style="margin-bottom:0.35rem;"><strong>Observation Plot:</strong> ${escapeHtml(spec.yLabel)} vs ${escapeHtml(spec.xLabel)} (${escapeHtml(spec.expectedRelation)})</div>
        <svg viewBox="0 0 420 235" class="lab-bench-svg" style="max-height:230px;">
          ${[0.25, 0.5, 0.75, 1].map((f) => {
            const gy = 195 - f * 162;
            const gx = 58 + f * 320;
            return `
              <line x1="58" y1="${gy.toFixed(1)}" x2="395" y2="${gy.toFixed(1)}" stroke="#e7dfd1" stroke-dasharray="3 3"/>
              <text x="52" y="${(gy + 3).toFixed(1)}" text-anchor="end" font-size="9" fill="#6e6053">${(f * maxY).toFixed(2)}</text>
              <line x1="${gx.toFixed(1)}" y1="25" x2="${gx.toFixed(1)}" y2="195" stroke="#e7dfd1" stroke-dasharray="3 3"/>
              <text x="${gx.toFixed(1)}" y="208" text-anchor="middle" font-size="9" fill="#6e6053">${(f * maxX).toFixed(2)}</text>
            `;
          }).join('')}
          <line x1="58" y1="25" x2="58" y2="195" stroke="#4e4237" stroke-width="1.6"/>
          <line x1="58" y1="195" x2="395" y2="195" stroke="#4e4237" stroke-width="1.6"/>
          <text x="52" y="208" text-anchor="end" font-size="9" fill="#6e6053">0</text>
          <line x1="58" y1="195" x2="${fitEnd.sx.toFixed(1)}" y2="${fitEnd.sy.toFixed(1)}" stroke="#16a34a" stroke-width="1.5" stroke-dasharray="5 3"/>
          <polyline fill="none" stroke="#b86c39" stroke-width="2.2" points="${polyPts}"/>
          ${sorted.map((s) => `
            <circle cx="${s.sx.toFixed(1)}" cy="${s.sy.toFixed(1)}" r="5" fill="#fedb72" stroke="#995528" stroke-width="2"/>
            <text x="${s.sx.toFixed(1)}" y="${(s.sy - 8).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#1f1914">T${s.n} (${s.rawX},${s.rawY})</text>
          `).join('')}
          <text x="225" y="226" text-anchor="middle" font-size="11" font-weight="700" fill="#4e4237">${escapeHtml(spec.xLabel)}</text>
          <text x="16" y="110" text-anchor="middle" font-size="11" font-weight="700" fill="#4e4237" transform="rotate(-90 16 110)">${escapeHtml(spec.yLabel)}</text>
        </svg>
      </div>
    `;
  }

  function renderBenchControlsHtml(session) {
    const b = session.benchState || {};
    const expId = session.experimentId;

    if (expId === 'phys_ohms_law') {
      const placed = new Set(b.placedComponents || []);
      const comps = [
        { id: 'battery', label: 'DC Battery' },
        { id: 'switch_key', label: 'Plug Switch' },
        { id: 'ammeter', label: 'Ammeter (A)' },
        { id: 'resistor', label: 'Resistor R' },
        { id: 'voltmeter', label: 'Voltmeter (V)' }
      ];
      return `
        <div class="lab-shelf-blocks">
          <div class="lab-shelf-group">
            <div class="lab-shelf-title">1. Apparatus (${placed.size}/5)</div>
            <div class="form-hint" style="margin:0 0 0.35rem; font-size:0.76rem;">Drag right onto bench or tap</div>
            <div class="lab-drag-tray lab-drag-tray--vertical">
              ${comps.map((c) => `
                <div role="button" tabindex="0" class="lab-drag-item ${placed.has(c.id) ? 'is-placed' : ''}" data-pointer-drag="comp:${c.id}" data-drag-label="${escapeHtml(c.label)}">
                  <span>${placed.has(c.id) ? '✓ ' : ':: '}${escapeHtml(c.label)}</span>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="lab-shelf-group">
            <div class="lab-shelf-title">2. Wiring (${localWires.length} wires)</div>
            <div class="form-hint" style="margin:0 0 0.35rem; font-size:0.76rem;">
              ${activeWiringTerminal
                ? `<strong style="color:#b45309;">From [${escapeHtml(activeWiringTerminal)}] → tap target post</strong>`
                : 'Tap two brass posts on bench (A series, V parallel).'}
            </div>
            <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
              <button type="button" id="${containerId}-clear-wires" class="btn btn--ghost btn--sm">Clear Wires</button>
              <button type="button" id="${containerId}-reset-bench" class="btn btn--ghost btn--sm">Reset</button>
            </div>
          </div>

          <div class="lab-shelf-group">
            <div class="lab-shelf-title">3. DC Voltage: ${Number(b.voltageV || 3).toFixed(1)} V</div>
            <input id="${containerId}-ohm-volt" type="range" min="1" max="10" step="0.5" value="${Number(b.voltageV || 3)}" style="width:100%; margin:0.2rem 0 0.45rem;" />
            <div style="display:flex; flex-direction:column; gap:0.35rem;">
              <button type="button" id="${containerId}-ohm-switch" class="btn btn--secondary btn--sm">${b.switchClosed ? 'Open Switch K' : 'Close Switch K'}</button>
              <button type="button" id="${containerId}-record-trial" class="btn btn--primary btn--sm" ${!b.circuitValid ? 'disabled' : ''}>Record Reading</button>
            </div>
          </div>
        </div>
      `;
    }

    if (expId === 'phys_simple_pendulum') {
      return `
        <div class="lab-shelf-blocks">
          <div class="lab-shelf-group">
            <div class="lab-shelf-title">1. Pendulum Rig</div>
            <div class="lab-drag-tray lab-drag-tray--vertical">
              <div role="button" tabindex="0" class="lab-drag-item ${b.standPlaced ? 'is-placed' : ''}" data-pointer-drag="comp:pendulum_rig" data-drag-label="Retort Stand + Bob" id="${containerId}-pend-assemble">
                ${b.standPlaced ? '✓ Stand & Bob Ready' : ':: Drag Stand + Bob'}
              </div>
            </div>
          </div>

          <div class="lab-shelf-group">
            <div class="lab-shelf-title">2. Adjust Parameters</div>
            <label for="${containerId}-pend-len" class="form-hint" style="display:block; margin-bottom:0.15rem;">Length L: <strong>${Number(b.lengthM || 0.8).toFixed(2)} m</strong></label>
            <input id="${containerId}-pend-len" type="range" min="0.4" max="1.4" step="0.1" value="${Number(b.lengthM || 0.8)}" style="width:100%; margin-bottom:0.45rem;" />
            <label for="${containerId}-pend-ang" class="form-hint" style="display:block; margin-bottom:0.15rem;">Angle θ: <strong>${Number(b.angleDeg || 10)}°</strong></label>
            <input id="${containerId}-pend-ang" type="range" min="5" max="30" step="1" value="${Number(b.angleDeg || 10)}" style="width:100%;" />
          </div>

          <div class="lab-shelf-group">
            <div class="lab-shelf-title">3. Stopwatch &amp; Record</div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.35rem; margin-bottom:0.4rem;">
              <button type="button" class="btn btn--secondary btn--sm" data-pend-run="1">1 Swing</button>
              <button type="button" class="btn btn--primary btn--sm" data-pend-run="10">10 Swings</button>
              <button type="button" class="btn btn--primary btn--sm" data-pend-run="20" style="grid-column:1 / -1;">Time 20 Oscillations</button>
            </div>
            <div style="display:flex; gap:0.35rem;">
              <button type="button" id="${containerId}-record-trial" class="btn btn--primary btn--sm" style="flex:1;" ${!(b.stopwatchTimeS > 0) ? 'disabled' : ''}>Record Trial</button>
              <button type="button" id="${containerId}-reset-bench" class="btn btn--ghost btn--sm">Reset</button>
            </div>
          </div>
        </div>
      `;
    }

    if (expId === 'chem_acid_base_indicators') {
      return `
        <div class="lab-shelf-blocks">
          <div class="lab-shelf-group">
            <div class="lab-shelf-title">1. Safety &amp; Active Tube</div>
            <div class="lab-drag-tray lab-drag-tray--vertical" style="margin-bottom:0.45rem;">
              <div role="button" tabindex="0" class="lab-drag-item ${b.ppeWorn ? 'is-placed' : ''}" data-pointer-drag="chem_ppe" data-drag-label="Safety Goggles">
                ${b.ppeWorn ? '✓ PPE Equipped' : ':: Drag Safety Goggles'}
              </div>
              <div role="button" tabindex="0" class="lab-drag-item" data-pointer-drag="chem_rinse" data-drag-label="Wash Water Bottle">
                :: Wash Bottle (${escapeHtml(b.activeSampleId || 'S1')})
              </div>
            </div>
            <div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:0.3rem;">
              ${['S1', 'S2', 'S3', 'S4'].map((sid) => `
                <button type="button" class="btn btn--sm ${b.activeSampleId === sid ? 'btn--primary' : 'btn--secondary'}" data-chem-sample="${sid}">${sid}</button>
              `).join('')}
            </div>
          </div>

          <div class="lab-shelf-group">
            <div class="lab-shelf-title">2. Drag Indicator to Tube</div>
            <div class="lab-drag-tray lab-drag-tray--vertical">
              ${[
                ['blue_litmus', 'Blue Litmus'],
                ['red_litmus', 'Red Litmus'],
                ['phenolphthalein', 'Phenolphthalein'],
                ['methyl_orange', 'Methyl Orange'],
                ['universal_ph', 'Universal pH']
              ].map(([id, lbl]) => `
                <div role="button" tabindex="0" class="lab-drag-item" data-pointer-drag="ind:${id}" data-drag-label="${escapeHtml(lbl)}">
                  <span>:: ${escapeHtml(lbl)}</span>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="lab-shelf-group">
            <div class="lab-shelf-title">3. Classify &amp; Log (${escapeHtml(b.activeSampleId || 'S1')})</div>
            <select id="${containerId}-chem-cls" class="form-select" style="width:100%; margin-bottom:0.4rem;">
              <option value="">Classify ${escapeHtml(b.activeSampleId || 'S1')}...</option>
              <option value="strong_acid">Strong Acid (pH 1–3)</option>
              <option value="weak_acid">Weak Acid (pH 4–6)</option>
              <option value="neutral">Neutral (pH 7)</option>
              <option value="strong_base">Strong Base (pH 11–14)</option>
            </select>
            <div style="display:flex; gap:0.35rem;">
              <button type="button" id="${containerId}-record-trial" class="btn btn--primary btn--sm" style="flex:1;">Record Test</button>
              <button type="button" id="${containerId}-reset-bench" class="btn btn--ghost btn--sm">Reset</button>
            </div>
          </div>
        </div>
      `;
    }

    // CHEMISTRY 2: TITRATION WITH REAL POINTER-DRAGGABLE APPARATUS
    return `
      <div class="lab-shelf-blocks">
        <div class="lab-shelf-group">
          <div class="lab-shelf-title">1. Volumetric Setup</div>
          <div class="form-hint" style="margin:0 0 0.35rem; font-size:0.76rem;">Drag right onto Burette or Flask</div>
          <div class="lab-drag-tray lab-drag-tray--vertical">
            <div role="button" tabindex="0" class="lab-drag-item ${b.ppeWorn ? 'is-placed' : ''}" data-pointer-drag="tit:ppe" data-drag-label="Safety Goggles & Coat">
              ${b.ppeWorn ? '✓ PPE On' : ':: Drag PPE'}
            </div>
            <div role="button" tabindex="0" class="lab-drag-item ${b.buretteFilled ? 'is-placed' : ''}" data-pointer-drag="tit:burette" data-drag-label="0.10 M NaOH Bottle">
              ${b.buretteFilled ? '✓ Burette Filled' : ':: NaOH → Burette'}
            </div>
            <div role="button" tabindex="0" class="lab-drag-item ${b.pipettedAnalyte ? 'is-placed' : ''}" data-pointer-drag="tit:pipette" data-drag-label="20 mL HCl Pipette">
              ${b.pipettedAnalyte ? '✓ 20 mL HCl Pipetted' : ':: 20 mL HCl → Flask'}
            </div>
            <div role="button" tabindex="0" class="lab-drag-item ${b.indicatorAdded ? 'is-placed' : ''}" data-pointer-drag="tit:indicator" data-drag-label="Phenolphthalein Dropper">
              ${b.indicatorAdded ? '✓ Indicator Added' : ':: Indicator → Flask'}
            </div>
          </div>
        </div>

        <div class="lab-shelf-group">
          <div class="lab-shelf-title">2. Dispense 0.10 M NaOH</div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.35rem;">
            <button type="button" class="btn btn--secondary btn--sm" data-tit-drop="5.0">+5.0 mL</button>
            <button type="button" class="btn btn--secondary btn--sm" data-tit-drop="2.0">+2.0 mL</button>
            <button type="button" class="btn btn--secondary btn--sm" data-tit-drop="0.5">+0.5 mL</button>
            <button type="button" class="btn btn--primary btn--sm" data-tit-drop="0.1">+0.1 mL Drop</button>
          </div>
        </div>

        <div class="lab-shelf-group">
          <div class="lab-shelf-title">3. Endpoint &amp; Trial</div>
          <div style="display:flex; flex-direction:column; gap:0.35rem;">
            <button type="button" id="${containerId}-record-trial" class="btn btn--primary btn--sm">Record Endpoint Trial</button>
            <div style="display:flex; gap:0.35rem;">
              <button type="button" id="${containerId}-tit-next" class="btn btn--secondary btn--sm" style="flex:1;">Fresh Flask</button>
              <button type="button" id="${containerId}-reset-bench" class="btn btn--ghost btn--sm">Reset</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderObservationTable(session) {
    const cols = session.experiment?.observationSchema?.columns || [];
    const trials = session.trials || [];
    if (!trials.length) {
      return '<p class="form-hint" style="margin:0;">No readings recorded yet. Perform actions on the bench above and click Record Trial.</p>';
    }
    return `
      <div style="overflow-x:auto;">
        <table class="lab-obs-table">
          <thead>
            <tr>${cols.map((c) => `<th>${escapeHtml(c.label)}</th>`).join('')}</tr>
          </thead>
          <tbody>
            ${trials.map((t) => `
              <tr>
                ${cols.map((c) => {
                  const val = c.key === 'trialNumber'
                    ? t.trialNumber
                    : (t.measurements?.[c.key] ?? t.calculated?.[c.key] ?? '--');
                  return `<td>${escapeHtml(val)}</td>`;
                }).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderStructuredTutorMsg(m, idx) {
    if (m.role === 'student') {
      return `<div class="lab-tutor-msg lab-tutor-msg--student"><strong>You:</strong> ${escapeHtml(m.message || m.text || '')}</div>`;
    }
    const steps = Array.isArray(m.steps) ? m.steps.map(extractStepText).filter(Boolean) : [];
    const formulasHtml = Array.isArray(m.formulas) ? m.formulas.map(formatFormulaEntryHtml).filter(Boolean).join('') : '';
    return `
      <div class="lab-tutor-msg lab-tutor-msg--tutor stack-sm">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
          <strong>Saarth Lab Mentor</strong>
          <button type="button" class="btn btn--ghost btn--sm" data-play-tutor-msg="${idx}">Play Voice</button>
        </div>
        <div style="line-height:1.55;">${formatSafeRichText(m.message || m.text || '')}</div>
        ${steps.length ? `
          <ol class="tutor-step-list" style="margin:0.25rem 0 0 1.2rem;">
            ${steps.map((st) => `<li>${formatSafeRichText(st)}</li>`).join('')}
          </ol>
        ` : ''}
        ${formulasHtml ? `<div class="lab-formula-list">${formulasHtml}</div>` : ''}
        ${m.check_understanding ? `
          <div class="portal-callout" style="padding:0.45rem 0.65rem; font-size:0.88rem;">
            <strong>Check:</strong> ${escapeHtml(typeof m.check_understanding === 'string' ? m.check_understanding : extractStepText(m.check_understanding))}
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderAssessmentBreakdownHtml(answers = []) {
    if (!answers.length) return '';
    return `
      <div class="stack-sm">
        ${answers.map((ans) => `
          <div class="portal-callout">
            <div style="display:flex; justify-content:space-between; gap:0.5rem; align-items:center; flex-wrap:wrap; margin-bottom:0.25rem;">
              <strong>Q${ans.questionIndex + 1}. ${escapeHtml(ans.questionText || '')}</strong>
              <span class="status-badge ${ans.isCorrect ? 'status-badge--active' : 'status-badge--error'}">${ans.isCorrect ? ' Right Answer' : ' Wrong Answer'}</span>
            </div>
            <div class="form-hint"><strong>Your Answer:</strong> ${escapeHtml(ans.submittedAnswer || '--')}</div>
            ${!ans.isCorrect && ans.expectedAnswer ? `<div class="form-hint" style="color:#15803d;"><strong>Correct Answer:</strong> ${escapeHtml(ans.expectedAnswer)}</div>` : ''}
            <div class="form-hint" style="margin-top:0.2rem;">${escapeHtml(ans.feedback || '')}</div>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderStageBody(session) {
    const exp = session.experiment || {};
    const stage = session.currentStage;
    const cnvFlags = session.cnvAdaptations?.flags || {};

    if (stage === 'introduction') {
      return `
        <div class="lab-stage-card stack-md">
          <div>
            <h3 style="margin:0 0 0.35rem;">Stage 1: Experiment Introduction &amp; Safety</h3>
            <p style="margin:0;"><strong>Objective:</strong> ${escapeHtml(exp.objective)}</p>
            <p class="form-hint" style="margin:0.4rem 0 0;"><strong>Scientific Principle:</strong> ${escapeHtml(exp.principle)}</p>
          </div>
          <div class="portal-callout">
            <strong>Safety Precautions:</strong>
            <ul class="tutor-bullet-list">
              ${(exp.safetyPrecautions || []).map((s) => `<li>${escapeHtml(s)}</li>`).join('')}
            </ul>
          </div>
          <div>
            <button type="button" id="${containerId}-next-stage" data-target-stage="apparatus" class="btn btn--primary">Proceed to Stage 2: Apparatus Challenge →</button>
          </div>
        </div>
      `;
    }

    if (stage === 'apparatus') {
      const idSet = new Set(session.identifiedApparatus || []);
      const allApps = exp.apparatus || [];
      const nextTarget = allApps.find((a) => !idSet.has(a.id)) || null;
      return `
        <div class="lab-stage-card stack-md">
          <div>
            <h3 style="margin:0 0 0.25rem;">Stage 2: Apparatus Matching Challenge (${idSet.size}/${allApps.length})</h3>
            <p class="form-hint" style="margin:0;">Read the lab role below and pick the correct instrument card before entering the workbench.</p>
          </div>

          ${nextTarget ? `
            <div class="portal-callout">
              <strong>Identify This Instrument:</strong> ${escapeHtml(nextTarget.purpose)}
              <div class="form-hint" style="margin-top:0.2rem;"><strong>Lab Usage Rule:</strong> ${escapeHtml(nextTarget.usageRule)}</div>
            </div>
          ` : `
            <div class="alert alert--success">All ${allApps.length} instruments verified! Enter the interactive 3D lab bench below.</div>
          `}

          ${stage2AttemptFeedback ? `<div class="alert alert--${stage2AttemptFeedback.ok ? 'success' : 'error'}">${escapeHtml(stage2AttemptFeedback.msg)}</div>` : ''}

          <div class="lab-apparatus-grid">
            ${allApps.map((a) => {
              const isDone = idSet.has(a.id);
              return `
                <button type="button" class="lab-apparatus-item lab-apparatus-card-btn ${isDone ? 'lab-apparatus-item--done' : ''}" data-match-app="${escapeHtml(a.id)}" ${isDone ? 'disabled' : ''}>
                  ${renderApparatusMiniSvg(a.id)}
                  <strong>${escapeHtml(a.name)}</strong>
                  <span class="status-badge ${isDone ? 'status-badge--active' : ''}">${isDone ? ' Verified' : 'Select Match'}</span>
                </button>
              `;
            }).join('')}
          </div>

          <div>
            <button type="button" id="${containerId}-next-stage" data-target-stage="perform" class="btn btn--primary">Enter 3D Interactive Lab Bench →</button>
          </div>
        </div>
      `;
    }

    if (stage === 'perform' || stage === 'observations') {
      const lastAction = session.actionHistory?.[session.actionHistory.length - 1];
      return `
        <div class="stack-md">
          <div class="lab-bench-card lab-workbench-split">
            <aside class="lab-shelf-panel" aria-label="Laboratory Instruments and Controls">
              ${renderBenchControlsHtml(session)}
            </aside>
            <div class="lab-bench-canvas-wrap">
              ${lastAction ? `
                <div class="lab-status-bar ${lastAction.isError ? 'is-error' : 'is-info'}">
                  ${escapeHtml(lastAction.feedback)}
                </div>
              ` : `
                <div class="lab-status-bar">
                  Drag items from the left shelf straight onto the bench, then record ${exp.minTrials || 2}+ trials.
                </div>
              `}
              ${renderBenchSvg(session)}
            </div>
          </div>

          <div class="lab-two-col">
            <details class="lab-panel-card" open>
              <summary><strong>Procedure Guide</strong> (${session.trials.length}/${exp.minTrials || 2} trials recorded)</summary>
              <ol class="tutor-step-list" style="margin-top:0.5rem;">
                ${(exp.procedureSteps || []).map((st) => `
                  <li ${cnvFlags.stepRecapPinned ? 'style="margin-bottom:0.35rem;"' : ''}><strong>${escapeHtml(st.title)}:</strong> ${escapeHtml(st.instruction)}</li>
                `).join('')}
              </ol>
            </details>

            <details class="lab-panel-card" open>
              <summary><strong>Observation Notebook</strong> (${session.trials.length} trial(s))</summary>
              <div style="margin-top:0.5rem;">
                ${renderObservationTable(session)}
                ${renderObservationGraphSvg(session)}
              </div>
            </details>
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
            <span class="form-hint">${session.trials.length >= (exp.minTrials || 2) ? 'Ready for calculations and analysis!' : `Record ${(exp.minTrials || 2) - session.trials.length} more distinct trial(s) to unlock Calculations.`}</span>
            <button type="button" id="${containerId}-next-stage" data-target-stage="calculations" class="btn btn--primary" ${session.trials.length < (exp.minTrials || 2) ? 'disabled' : ''}>Continue to Stage 5: Calculations →</button>
          </div>
        </div>
      `;
    }

    if (stage === 'calculations') {
      const cw = session.calculationWork || {};
      const isIndicatorCls = session.experimentId === 'chem_acid_base_indicators';
      const testedSamples = [...new Set((session.trials || []).map((t) => t.measurements?.sampleCode).filter(Boolean))];
      return `
        <div class="lab-stage-card stack-md">
          <div>
            <h3 style="margin:0 0 0.25rem;">Stage 5: Calculations &amp; Analysis</h3>
            <p class="form-hint" style="margin:0;">Use your own recorded trials below to compute the experimental result.</p>
          </div>
          ${renderObservationTable(session)}
          ${renderObservationGraphSvg(session)}

          <div class="portal-callout">
            <strong>Formula / Rule:</strong> <code>${escapeHtml(exp.calculationSpec?.formulaDisplay || '')}</code>
          </div>

          <form id="${containerId}-calc-form" class="stack-sm">
            ${isIndicatorCls ? `
              <div class="stack-sm">
                <strong>Confirm Final Nature of Your Tested Samples:</strong>
                ${testedSamples.map((sid) => `
                  <div class="portal-row">
                    <span><strong>Sample ${escapeHtml(sid)}</strong></span>
                    <select class="form-select" name="cls_${escapeHtml(sid)}" required style="max-width:220px;">
                      <option value="">Choose nature...</option>
                      <option value="strong_acid" ${session.benchState?.tubes?.[sid]?.userClassification === 'strong_acid' ? 'selected' : ''}>Strong Acid (HCl)</option>
                      <option value="weak_acid" ${session.benchState?.tubes?.[sid]?.userClassification === 'weak_acid' ? 'selected' : ''}>Weak Acid (Vinegar)</option>
                      <option value="neutral" ${session.benchState?.tubes?.[sid]?.userClassification === 'neutral' ? 'selected' : ''}>Neutral (Water)</option>
                      <option value="strong_base" ${session.benchState?.tubes?.[sid]?.userClassification === 'strong_base' ? 'selected' : ''}>Strong Base (NaOH)</option>
                    </select>
                  </div>
                `).join('')}
              </div>
            ` : `
              <div class="form-field">
                <label class="form-label" for="${containerId}-calc-val">${escapeHtml(exp.calculationSpec?.targetLabel || 'Calculated Result')} (${escapeHtml(exp.calculationSpec?.unit || '')})</label>
                <input id="${containerId}-calc-val" class="form-input" name="submittedResult" type="number" step="0.001" required value="${cw.submittedResult ?? ''}" style="max-width:240px;" />
              </div>
              <div class="form-field">
                <label class="form-label" for="${containerId}-calc-sub">Working / Substitution Steps (Optional)</label>
                <textarea id="${containerId}-calc-sub" class="form-input" name="substitutionText" rows="2" placeholder="Show substitution steps...">${escapeHtml(cw.substitutionText || '')}</textarea>
              </div>
            `}
            <button type="submit" class="btn btn--primary btn--sm">Verify Calculation</button>
          </form>

          ${cw.feedback ? `<div class="alert alert--${cw.isWithinTolerance ? 'success' : 'error'}">${escapeHtml(cw.feedback)}</div>` : ''}
          ${cw.submittedAt ? `<div><button type="button" id="${containerId}-next-stage" data-target-stage="conclusion" class="btn btn--primary">Continue to Stage 6: Conclusion →</button></div>` : ''}
        </div>
      `;
    }

    if (stage === 'conclusion') {
      const con = session.conclusion || {};
      return `
        <div class="lab-stage-card stack-md">
          <h3 style="margin:0;">Stage 6: Result &amp; Conclusion</h3>
          <form id="${containerId}-conc-form" class="stack-sm">
            <div class="form-field">
              <label class="form-label" for="${containerId}-conc-obs">What did you observe?</label>
              <textarea id="${containerId}-conc-obs" class="form-input" name="observationSummary" rows="2" required minlength="10">${escapeHtml(con.observationSummary || '')}</textarea>
            </div>
            <div class="form-field">
              <label class="form-label" for="${containerId}-conc-rel">Scientific relationship / principle established</label>
              <textarea id="${containerId}-conc-rel" class="form-input" name="relationshipEstablished" rows="2" required minlength="8">${escapeHtml(con.relationshipEstablished || '')}</textarea>
            </div>
            <div class="form-field">
              <label class="form-label" for="${containerId}-conc-fin">Final Experimental Result Statement</label>
              <input id="${containerId}-conc-fin" class="form-input" name="finalResultStatement" type="text" value="${escapeHtml(con.finalResultStatement || '')}" />
            </div>
            <button type="submit" class="btn btn--primary">Save Conclusion &amp; Open Assessment →</button>
          </form>
        </div>
      `;
    }

    // Show Answer Review cleanly both when failed/retried OR right after passing before advancing to Stage 8!
    if (stage === 'assessment' || (stage === 'completed' && showAssessmentReview)) {
      const qs = exp.assessmentQuestions || [];
      const aState = session.assessmentState || {};
      const hasSubmitted = (aState.lastAnswers || []).length > 0;
      return `
        <div class="lab-stage-card stack-md">
          <div>
            <span class="status-badge ${aState.passed ? 'status-badge--active' : 'status-badge--warning'}">
              ${aState.passed ? `Passed · Score ${aState.bestScorePct}%` : `Pass ≥ ${aState.passingThreshold || 60}%`}
            </span>
            <h3 style="margin:0.35rem 0 0.15rem;">Stage 7: Practical Understanding Assessment${aState.passed ? ': Answer Review' : ''}</h3>
            <p class="form-hint" style="margin:0;">Review which questions were right or wrong with explanations.</p>
          </div>

          ${hasSubmitted ? `
            <div class="alert alert--${aState.passed ? 'success' : 'error'}">
              Latest Assessment Result: <strong>${aState.lastAnswers.filter((a) => a.isCorrect).length}/${aState.lastAnswers.length} Correct (${aState.bestScorePct}%)</strong>
            </div>
            ${renderAssessmentBreakdownHtml(aState.lastAnswers)}
            ${aState.passed ? `
              <div>
                <button type="button" id="${containerId}-go-completed" class="btn btn--primary">Proceed to Stage 8: Laboratory Completion Report →</button>
              </div>
            ` : ''}
          ` : ''}

          ${!aState.passed ? `
            <form id="${containerId}-assess-form" class="stack-md">
              ${qs.map((q, idx) => `
                <div class="blk-quiz-card stack-sm">
                  <div><strong>Q${idx + 1} (${escapeHtml(q.category.replace('_', ' '))}).</strong> ${escapeHtml(q.questionText)}</div>
                  <div class="stack-sm">
                    ${(q.options || []).map((opt) => `
                      <label class="blk-quiz-opt">
                        <input type="radio" name="labq_${idx}" value="${escapeHtml(opt)}" required />
                        <span>${escapeHtml(opt)}</span>
                      </label>
                    `).join('')}
                  </div>
                </div>
              `).join('')}
              <button type="submit" class="btn btn--primary">${hasSubmitted ? 'Retry Lab Assessment ' : 'Submit Lab Assessment '}</button>
            </form>
          ` : ''}
        </div>
      `;
    }

    const rep = session.report || {};
    const lastAns = session.assessmentState?.lastAnswers || [];
    return `
      <div class="lab-stage-card stack-md" style="border:2px solid #86efac; background:#f7fcf7;">
        <div>
          <span class="status-badge status-badge--active">Experiment Completed · ${rep.assessmentScorePct ?? session.assessmentState?.bestScorePct ?? 100}%</span>
          <h3 style="margin:0.35rem 0 0.15rem;">Stage 8: Laboratory Completion Report</h3>
          <p class="form-hint" style="margin:0;">${escapeHtml(rep.experimentTitle || exp.title)} · ${escapeHtml(rep.gradeOrLevel || session.gradeOrLevel)}</p>
        </div>
        <p style="margin:0;"><strong>Objective:</strong> ${escapeHtml(rep.objective || exp.objective)}</p>
        <p style="margin:0;"><strong>Calculation Summary:</strong> ${escapeHtml(rep.calculationSummary?.feedback || '')}</p>
        <p style="margin:0;"><strong>Conclusion:</strong> ${escapeHtml(rep.conclusionSummary?.relationshipEstablished || '')}</p>
        ${renderObservationTable(session)}
        ${lastAns.length ? `
          <details class="lab-panel-card" open>
            <summary><strong>Assessment Answer Review</strong> (${lastAns.filter((a) => a.isCorrect).length}/${lastAns.length} Right)</summary>
            <div style="margin-top:0.5rem;">${renderAssessmentBreakdownHtml(lastAns)}</div>
          </details>
        ` : ''}
        <div style="display:flex; gap:0.6rem; flex-wrap:wrap;">
          <button type="button" id="${containerId}-back-home" class="btn btn--primary btn--sm">Back to Lab Home</button>
          <button type="button" id="${containerId}-reopen-bench" class="btn btn--secondary btn--sm">Inspect Simulation Bench</button>
        </div>
      </div>
    `;
  }

  function renderWorkspace() {
    stopPendulumAnim();
    const s = activeSession;
    const exp = s?.experiment || {};
    setSarthiAppState('digitalLab', {
      sessionId: s?.sessionId || null,
      experimentId: s?.experimentId || null,
      experimentTitle: exp.title || '',
      currentStage: s?.currentStage || '',
      trialsCount: (s?.trials || []).length,
      benchSummary: JSON.stringify(s?.benchState || {}).slice(0, 450)
    });
    const cnvFlags = s?.cnvAdaptations?.flags || {};
    const useLarge = largeText !== null ? largeText : Boolean(cnvFlags.comfortableText);
    const useContrast = highContrast !== null ? highContrast : Boolean(cnvFlags.highContrast);

    root.innerHTML = `
      <div class="lab-shell lab-theme--${escapeHtml(s?.experimentId || '')} lab-subj--${escapeHtml(exp.subject || 'physics')} ${useLarge ? 'assess-large' : ''} ${useContrast ? 'assess-contrast' : ''} stack-md">
        <div class="lesson-topbar lab-workspace-topbar">
          <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
            <button type="button" id="${containerId}-to-catalog" class="btn btn--ghost btn--sm">← Lab Home</button>
            <span class="lab-subj-pill lab-subj-pill--${escapeHtml(exp.subject || 'physics')}">${escapeHtml((exp.subject || 'lab').toUpperCase())}</span>
            <strong>${escapeHtml(exp.title || 'Experiment')}</strong>
          </div>
          <div class="lesson-topbar-utils">
            <button type="button" id="${containerId}-tog-text" class="btn btn--ghost btn--sm">${useLarge ? 'Standard' : 'Larger Text'}</button>
            <button type="button" id="${containerId}-tog-contrast" class="btn btn--ghost btn--sm">${useContrast ? 'Normal' : 'Contrast'}</button>
            <button type="button" id="${containerId}-listen-step" class="btn btn--secondary btn--sm">Listen Step</button>
            <button type="button" id="${containerId}-toggle-tutor" class="btn btn--primary btn--sm">${tutorOpen ? 'Hide Lab Tutor' : 'Ask AI Tutor'}</button>
          </div>
        </div>

        <div class="lab-stage-stepper" role="tablist" aria-label="Experiment Workflow Stages">
          ${(s.stageOrder || []).map((st, idx) => {
            const done = (s.completedStages || []).includes(st);
            const active = s.currentStage === st;
            return `<button type="button" class="lab-stage-pill ${active ? 'is-active' : ''} ${done ? 'is-done' : ''}" data-jump-stage="${st}">${idx + 1}. ${escapeHtml(st)}</button>`;
          }).join('')}
        </div>

        ${tutorOpen ? `
          <div class="lab-tutor-drawer stack-sm">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
              <strong>Contextual AI Lab Tutor (Stage: ${escapeHtml(s.currentStage)})</strong>
              <div style="display:flex; gap:0.4rem; align-items:center;">
                <button type="button" id="${containerId}-lab-mic" class="btn btn--secondary btn--sm">${isRecordingVoice ? 'Stop & Send Voice' : 'Speak'}</button>
                <button type="button" id="${containerId}-lab-tutor-stop" class="btn btn--ghost btn--sm">Stop Audio</button>
              </div>
            </div>
            <div id="${containerId}-lab-tutor-log" class="lab-tutor-log">
              ${tutorMessages.length === 0
                ? '<p class="form-hint" style="margin:0;">Ask why an instrument is wired a certain way, or request Hindi/English help.</p>'
                : tutorMessages.map((m, idx) => renderStructuredTutorMsg(m, idx)).join('')}
            </div>
            <form id="${containerId}-lab-tutor-form" class="tutor-input-row">
              <input id="${containerId}-lab-tutor-in" class="form-input" type="text" placeholder="e.g., Why is the ammeter in series? / इस चरण को हिंदी में समझाएं..." required />
              <button type="submit" class="btn btn--primary btn--sm" ${tutorLoading ? 'disabled' : ''}>${tutorLoading ? 'Thinking...' : 'Ask'}</button>
            </form>
          </div>
        ` : ''}

        <div id="${containerId}-stage-alert" class="alert hidden" role="alert"></div>
        ${renderStageBody(s)}
      </div>
    `;

    bindWorkspaceEvents();
  }

  function bindWorkspaceEvents() {
    const s = activeSession;
    const sid = s.sessionId;
    const alertEl = document.getElementById(`${containerId}-stage-alert`);
    const showStageError = (msg) => {
      if (!alertEl) return;
      alertEl.className = 'alert alert--error';
      alertEl.textContent = msg;
      alertEl.classList.remove('hidden');
    };

    document.getElementById(`${containerId}-to-catalog`)?.addEventListener('click', () => {
      viewMode = 'catalog';
      loadCatalog();
    });
    document.getElementById(`${containerId}-back-home`)?.addEventListener('click', () => {
      viewMode = 'catalog';
      loadCatalog();
    });
    document.getElementById(`${containerId}-reopen-bench`)?.addEventListener('click', async () => {
      const res = await apiRequest(`/labs/sessions/${sid}/stage`, { method: 'POST', body: JSON.stringify({ targetStage: 'perform' }) });
      activeSession = res.data.session;
      syncWiresFromSession(activeSession);
      renderWorkspace();
    });

    document.getElementById(`${containerId}-go-completed`)?.addEventListener('click', () => {
      showAssessmentReview = false;
      renderWorkspace();
    });

    document.getElementById(`${containerId}-tog-text`)?.addEventListener('click', () => {
      largeText = !(largeText !== null ? largeText : Boolean(s.cnvAdaptations?.flags?.comfortableText));
      renderWorkspace();
    });
    document.getElementById(`${containerId}-tog-contrast`)?.addEventListener('click', () => {
      highContrast = !(highContrast !== null ? highContrast : Boolean(s.cnvAdaptations?.flags?.highContrast));
      renderWorkspace();
    });
    document.getElementById(`${containerId}-listen-step`)?.addEventListener('click', () => {
      const exp = s.experiment || {};
      const stepText = s.currentStage === 'introduction'
        ? `${exp.title}. ${exp.objective}`
        : `${s.currentStage}. ${(exp.procedureSteps || []).map((p) => p.instruction).join(' ')}`;
      speakViaTutorVoice(stepText, s.cnvAdaptations?.preferredLanguage || 'en');
    });

    document.getElementById(`${containerId}-toggle-tutor`)?.addEventListener('click', () => {
      tutorOpen = !tutorOpen;
      renderWorkspace();
    });

    root.querySelectorAll('[data-jump-stage]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          showAssessmentReview = false;
          const res = await apiRequest(`/labs/sessions/${sid}/stage`, {
            method: 'POST',
            body: JSON.stringify({ targetStage: btn.dataset.jumpStage })
          });
          activeSession = res.data.session;
          syncWiresFromSession(activeSession);
          renderWorkspace();
        } catch (err) {
          showStageError(err.message);
        }
      });
    });

    document.getElementById(`${containerId}-next-stage`)?.addEventListener('click', async (e) => {
      try {
        showAssessmentReview = false;
        const res = await apiRequest(`/labs/sessions/${sid}/stage`, {
          method: 'POST',
          body: JSON.stringify({ targetStage: e.currentTarget.dataset.targetStage })
        });
        activeSession = res.data.session;
        syncWiresFromSession(activeSession);
        renderWorkspace();
      } catch (err) {
        showStageError(err.message);
      }
    });

    // Stage 2 Role-to-Instrument Matching Challenge
    root.querySelectorAll('[data-match-app]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idSet = new Set(s.identifiedApparatus || []);
        const nextTarget = (s.experiment?.apparatus || []).find((a) => !idSet.has(a.id));
        if (!nextTarget) return;
        if (btn.dataset.matchApp !== nextTarget.id) {
          const picked = (s.experiment?.apparatus || []).find((a) => a.id === btn.dataset.matchApp);
          stage2AttemptFeedback = {
            ok: false,
            msg: `Not quite: "${picked?.name || btn.dataset.matchApp}" is used for "${picked?.purpose || ''}". Look for the instrument matching the role above!`
          };
          renderWorkspace();
          return;
        }
        try {
          const res = await apiRequest(`/labs/sessions/${sid}/apparatus`, {
            method: 'POST',
            body: JSON.stringify({ apparatusId: btn.dataset.matchApp })
          });
          activeSession = res.data.session;
          stage2AttemptFeedback = {
            ok: true,
            msg: `Matched ${nextTarget.name}! Safety rule: ${nextTarget.precaution || nextTarget.usageRule}`
          };
          renderWorkspace();
        } catch (err) {
          showStageError(err.message);
        }
      });
    });

    const runAction = async (action, payload = {}) => {
      const cap = getCapabilitySnapshot();
      const applyOffline = async () => {
        const res = runOfflineLabBenchAction(activeSession, action, payload);
        activeSession = res.session;
        await saveOfflineLabState(activeSession);
        if (userId) {
          await enqueueOfflineEvent({
            userId,
            eventType: 'LAB_ACTIVITY_SNAPSHOT',
            targetId: activeSession.experimentId,
            contentVersion: activeSession.contentVersion || '',
            payload: { experimentId: activeSession.experimentId, operation: 'bench_action', data: { action, payload } }
          }).catch(() => {});
        }
        syncWiresFromSession(activeSession);
        renderWorkspace();
      };
      if (cap.level === 'offline' || activeSession.offlineMode) {
        return applyOffline();
      }
      try {
        const res = await apiRequest(`/labs/sessions/${sid}/action`, {
          method: 'POST',
          body: JSON.stringify({ action, payload })
        });
        activeSession = res.data.session;
        syncWiresFromSession(activeSession);
        renderWorkspace();
      } catch (err) {
        if (!err.status) return applyOffline();
        showStageError(err.message);
      }
    };

    const handleDragAction = (dragPayload, dropEls = []) => {
      const findAttr = (attr) => {
        for (const el of dropEls) {
          const val = el?.getAttribute?.(attr);
          if (val) return val;
        }
        return null;
      };

      if (dragPayload.startsWith('comp:')) {
        const comp = dragPayload.slice(5);
        if (comp === 'pendulum_rig') runAction('place_apparatus', {});
        else runAction('place_component', { componentId: comp });
        return;
      }
      if (dragPayload === 'chem_ppe') {
        runAction('wear_ppe', {});
        return;
      }
      if (dragPayload === 'chem_rinse') {
        const targetTube = findAttr('data-chem-tube-drop') || s.benchState?.activeSampleId || 'S1';
        runAction('rinse_tube', { sampleId: targetTube });
        return;
      }
      if (dragPayload.startsWith('ind:')) {
        const indicator = dragPayload.slice(4);
        const targetTube = findAttr('data-chem-tube-drop') || s.benchState?.activeSampleId || 'S1';
        runAction('add_indicator', { sampleId: targetTube, indicator });
        return;
      }
      if (dragPayload.startsWith('tit:')) {
        const op = dragPayload.slice(4);
        if (op === 'ppe') runAction('wear_ppe', {});
        else if (op === 'burette') runAction('rinse_and_fill_burette', {});
        else if (op === 'pipette') runAction('pipette_analyte', {});
        else if (op === 'indicator') runAction('add_indicator', {});
      }
    };

    // Universal Pointer Drag-and-Drop (Mouse + Touch) + Click/Enter fallback
    root.querySelectorAll('[data-pointer-drag]').forEach((item) => {
      const payload = item.dataset.pointerDrag;
      const label = item.dataset.dragLabel || item.textContent.trim();

      item.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          handleDragAction(payload, []);
        }
      });

      item.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0) return;
        const startX = ev.clientX;
        const startY = ev.clientY;
        let ghost = null;
        let dragged = false;
        let lastHovered = null;

        const clearHover = () => {
          if (lastHovered) {
            lastHovered.classList.remove('is-drop-hover');
            lastHovered = null;
          }
        };

        const onMove = (mv) => {
          const dx = mv.clientX - startX;
          const dy = mv.clientY - startY;
          if (!dragged && Math.hypot(dx, dy) > 8) {
            dragged = true;
            ghost = document.createElement('div');
            ghost.className = 'lab-drag-ghost';
            ghost.textContent = label;
            document.body.appendChild(ghost);
          }
          if (dragged && ghost) {
            ghost.style.left = `${mv.clientX + 12}px`;
            ghost.style.top = `${mv.clientY - 18}px`;
            const under = document.elementsFromPoint(mv.clientX, mv.clientY);
            const dropTarget = under.find((el) =>
              el.hasAttribute?.('data-chem-tube-drop')
              || el.hasAttribute?.('data-tit-drop-zone')
              || el.hasAttribute?.('data-chem-ppe-drop')
              || el.hasAttribute?.('data-bench-dropzone')
            );
            if (dropTarget !== lastHovered) {
              clearHover();
              if (dropTarget) {
                dropTarget.classList.add('is-drop-hover');
                lastHovered = dropTarget;
              }
            }
          }
        };

        const onUp = (up) => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          clearHover();
          if (ghost) ghost.remove();

          if (!dragged) {
            handleDragAction(payload, []);
            return;
          }
          const under = document.elementsFromPoint(up.clientX, up.clientY);
          const droppedOnBench = under.some((el) => el.hasAttribute?.('data-bench-dropzone'));
          if (droppedOnBench) {
            handleDragAction(payload, under);
          }
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
    });

    // Direct clicks inside SVG Chemistry benches
    root.querySelectorAll('[data-chem-ppe-drop]').forEach((el) => {
      el.addEventListener('click', () => runAction('wear_ppe', {}));
    });
    root.querySelectorAll('[data-chem-tube-drop]').forEach((g) => {
      g.addEventListener('click', () => runAction('select_sample', { sampleId: g.dataset.chemTubeDrop }));
    });
    root.querySelectorAll('[data-tit-svg-drop]').forEach((el) => {
      el.addEventListener('click', () => runAction('release_titrant', { volumeMl: Number(el.dataset.titSvgDrop) }));
    });

    // Ohm's Law terminal wiring
    root.querySelectorAll('[data-terminal-id]').forEach((node) => {
      node.addEventListener('click', () => {
        const tid = node.dataset.terminalId;
        if (!activeWiringTerminal) {
          activeWiringTerminal = tid;
          renderWorkspace();
          return;
        }
        if (activeWiringTerminal === tid) {
          activeWiringTerminal = null;
          renderWorkspace();
          return;
        }
        const pair = [activeWiringTerminal, tid].sort();
        const exists = localWires.some((w) => [w.from, w.to].sort().join('--') === pair.join('--'));
        if (!exists) localWires.push({ from: pair[0], to: pair[1] });
        activeWiringTerminal = null;
        runAction('connect_wire', { wires: localWires });
      });
    });
    root.querySelectorAll('[data-remove-wire]').forEach((wg) => {
      wg.addEventListener('click', () => {
        const idx = Number(wg.dataset.removeWire);
        localWires = localWires.filter((_, i) => i !== idx);
        runAction('connect_wire', { wires: localWires });
      });
    });
    document.getElementById(`${containerId}-clear-wires`)?.addEventListener('click', () => {
      localWires = [];
      activeWiringTerminal = null;
      runAction('connect_wire', { wires: [] });
    });
    document.getElementById(`${containerId}-ohm-switch`)?.addEventListener('click', () => runAction('toggle_switch', {}));
    document.getElementById(`${containerId}-ohm-volt`)?.addEventListener('change', (e) => runAction('set_voltage', { voltageV: Number(e.target.value) }));

    // Simple Pendulum controls + realistic gentle preview swing animation
    document.getElementById(`${containerId}-pend-len`)?.addEventListener('change', (e) => runAction('set_length', { lengthM: Number(e.target.value) }));
    document.getElementById(`${containerId}-pend-ang`)?.addEventListener('change', (e) => runAction('set_angle', { angleDeg: Number(e.target.value) }));
    root.querySelectorAll('[data-pend-run]').forEach((btn) => {
      btn.addEventListener('click', () => runAction('run_oscillations', { oscillationsN: Number(btn.dataset.pendRun) }));
    });

    if (s.experimentId === 'phys_simple_pendulum' && s.benchState?.bobAttached && s.currentStage === 'perform') {
      const lengthM = Number(s.benchState.lengthM || 0.8);
      const maxRad = ((Number(s.benchState.angleDeg || 10)) * Math.PI) / 180;
      const periodMs = (2 * Math.PI * Math.sqrt(lengthM / 9.81)) * 1000;
      const lengthPx = 70 + ((lengthM - 0.4) / 1.0) * 145;
      const t0 = performance.now();
      const tick = (now) => {
        const strEl = document.getElementById(`${containerId}-pend-string`);
        const bobEl = document.getElementById(`${containerId}-pend-bob`);
        if (!strEl || !bobEl) return;
        const theta = maxRad * Math.cos((2 * Math.PI * (now - t0)) / periodMs);
        const bx = (285 + Math.sin(theta) * lengthPx).toFixed(1);
        const by = (54 + Math.cos(theta) * lengthPx).toFixed(1);
        strEl.setAttribute('x2', bx);
        strEl.setAttribute('y2', by);
        bobEl.setAttribute('cx', bx);
        bobEl.setAttribute('cy', by);
        pendulumAnimId = requestAnimationFrame(tick);
      };
      pendulumAnimId = requestAnimationFrame(tick);
    }

    // Acid-Base sample select + classify
    root.querySelectorAll('[data-chem-sample]').forEach((btn) => {
      btn.addEventListener('click', () => runAction('select_sample', { sampleId: btn.dataset.chemSample }));
    });
    document.getElementById(`${containerId}-chem-cls`)?.addEventListener('change', (e) => {
      if (e.target.value) runAction('classify_sample', { sampleId: s.benchState?.activeSampleId || 'S1', classification: e.target.value });
    });

    // Titration controls
    document.getElementById(`${containerId}-tit-next`)?.addEventListener('click', () => runAction('reset_flask_next_trial'));
    root.querySelectorAll('[data-tit-drop]').forEach((btn) => {
      btn.addEventListener('click', () => runAction('release_titrant', { volumeMl: Number(btn.dataset.titDrop) }));
    });

    document.getElementById(`${containerId}-reset-bench`)?.addEventListener('click', () => {
      localWires = [];
      activeWiringTerminal = null;
      runAction('reset_bench');
    });

    document.getElementById(`${containerId}-record-trial`)?.addEventListener('click', async () => {
      const cap = getCapabilitySnapshot();
      const recordOffline = async () => {
        const b = activeSession.benchState || {};
        const nextNum = (activeSession.trials || []).length + 1;
        let meas = null;
        if (activeSession.experimentId === 'phys_ohms_law' && b.circuitValid) {
          meas = { voltageV: b.measuredVoltageV, currentA: b.measuredCurrentA };
        } else if (activeSession.experimentId === 'phys_simple_pendulum' && b.measuredPeriodT > 0) {
          meas = { lengthM: b.lengthM, periodS: b.measuredPeriodT };
        } else if (activeSession.experimentId === 'chem_titration') {
          meas = { volumeNaOHMl: b.titrantVolumeMl, endpoint: b.endpointReached };
        } else {
          meas = { recorded: true };
        }
        activeSession.trials = [...(activeSession.trials || []), { trialNumber: nextNum, measurements: meas, recordedAt: new Date().toISOString() }];
        await saveOfflineLabState(activeSession);
        if (userId) {
          await enqueueOfflineEvent({
            userId,
            eventType: 'LAB_ACTIVITY_SNAPSHOT',
            targetId: activeSession.experimentId,
            payload: { experimentId: activeSession.experimentId, operation: 'record_trial', data: { notes: '' } }
          }).catch(() => {});
        }
        renderWorkspace();
      };
      if (cap.level === 'offline' || activeSession.offlineMode) return recordOffline();
      try {
        const res = await apiRequest(`/labs/sessions/${sid}/trials`, { method: 'POST', body: JSON.stringify({}) });
        activeSession = res.data.session;
        renderWorkspace();
      } catch (err) {
        if (!err.status) return recordOffline();
        showStageError(err.message);
      }
    });

    document.getElementById(`${containerId}-calc-form`)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const raw = Object.fromEntries(fd.entries());
      const classifications = {};
      for (const [k, v] of Object.entries(raw)) {
        if (k.startsWith('cls_')) classifications[k.slice(4)] = v;
      }
      try {
        const res = await apiRequest(`/labs/sessions/${sid}/calculate`, {
          method: 'POST',
          body: JSON.stringify({
            submittedResult: raw.submittedResult != null ? Number(raw.submittedResult) : null,
            substitutionText: raw.substitutionText || '',
            classifications
          })
        });
        activeSession = res.data.session;
        renderWorkspace();
      } catch (err) {
        showStageError(err.message);
      }
    });

    document.getElementById(`${containerId}-conc-form`)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.currentTarget).entries());
      try {
        const res = await apiRequest(`/labs/sessions/${sid}/conclusion`, {
          method: 'POST',
          body: JSON.stringify(body)
        });
        activeSession = res.data.session;
        renderWorkspace();
      } catch (err) {
        showStageError(err.message);
      }
    });

    document.getElementById(`${containerId}-assess-form`)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const qs = s.experiment?.assessmentQuestions || [];
      const answers = qs.map((q, idx) => {
        const checked = e.currentTarget.querySelector(`input[name="labq_${idx}"]:checked`);
        return { questionIndex: idx, questionId: q.questionId, answer: checked ? checked.value : '' };
      });
      try {
        const res = await apiRequest(`/labs/sessions/${sid}/assessment`, {
          method: 'POST',
          body: JSON.stringify({ answers })
        });
        activeSession = res.data.session;
        showAssessmentReview = true;
        renderWorkspace();
      } catch (err) {
        showStageError(err.message);
      }
    });

    // Structured Contextual AI Lab Tutor + Unified Voice
    const sendLabTutorQuestion = async (qText, modality = 'text') => {
      if (!qText.trim() || tutorLoading) return;
      tutorLoading = true;
      tutorMessages.push({ role: 'student', message: qText.trim() });
      renderWorkspace();
      try {
        const res = await apiRequest(`/labs/sessions/${sid}/tutor`, {
          method: 'POST',
          body: JSON.stringify({ question: qText.trim(), conversationId: tutorConversationId, inputModality: modality })
        });
        tutorConversationId = res.data.conversationId;
        const reply = res.data.reply || {};
        tutorMessages.push({
          role: 'tutor',
          message: reply.message || 'Here is a hint for your current step.',
          steps: reply.steps || [],
          formulas: reply.formulas || [],
          check_understanding: reply.check_understanding || '',
          voice_text: reply.voice_text || reply.message || '',
          language: reply.language || 'en'
        });
        tutorLoading = false;
        renderWorkspace();
        if (reply.voice_text && modality === 'voice') {
          await speakViaTutorVoice(reply.voice_text, reply.language || 'en');
        }
      } catch (err) {
        tutorLoading = false;
        tutorMessages.push({ role: 'tutor', message: `${err.message} Continue experimenting safely.` });
        renderWorkspace();
      }
    };

    root.querySelectorAll('[data-play-tutor-msg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const msg = tutorMessages[Number(btn.dataset.playTutorMsg)];
        if (msg) speakViaTutorVoice(msg.voice_text || msg.message, msg.language || 'en');
      });
    });

    document.getElementById(`${containerId}-lab-tutor-form`)?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById(`${containerId}-lab-tutor-in`)?.value || '';
      sendLabTutorQuestion(val, 'text');
    });

    document.getElementById(`${containerId}-lab-tutor-stop`)?.addEventListener('click', stopAudio);

    document.getElementById(`${containerId}-lab-mic`)?.addEventListener('click', async () => {
      if (isRecordingVoice && mediaRecorder) {
        mediaRecorder.stop();
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        showStageError('Microphone unavailable in this browser; please type your question.');
        return;
      }
      try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioChunks = [];
        mediaRecorder = new MediaRecorder(micStream);
        isRecordingVoice = true;
        renderWorkspace();
        mediaRecorder.ondataavailable = (ev) => { if (ev.data.size > 0) audioChunks.push(ev.data); };
        mediaRecorder.onstop = async () => {
          isRecordingVoice = false;
          if (micStream) { micStream.getTracks().forEach((t) => t.stop()); micStream = null; }
          const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
          const fd = new FormData();
          fd.append('audio', blob, 'lab_voice.webm');
          fd.append('language', 'unknown');
          try {
            const tr = await apiRequest('/tutor/voice/transcribe', { method: 'POST', body: fd });
            if (tr.data?.transcript) await sendLabTutorQuestion(tr.data.transcript, 'voice');
          } catch (err) {
            showStageError(err.message);
          }
        };
        mediaRecorder.start();
      } catch (_) {
        isRecordingVoice = false;
        showStageError('Microphone access denied; type your question instead.');
      }
    });
  }

  window.addEventListener('saarthi:open-lab', (ev) => {
    const expId = ev?.detail?.experimentId;
    if (expId) {
      openExperiment(expId).catch(() => {});
    }
  });

  return {
    loadCatalog,
    openExperiment,
    stopLabMedia
  };
}
