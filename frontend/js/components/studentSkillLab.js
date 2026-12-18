import { apiRequest } from '../services/apiClient.js';
import { createCodingStudioView } from './skillCodingStudio.js';
import { createFinanceStudioView } from './skillFinanceStudio.js';
import { setSarthiAppState } from '../sarthi/screenContextCollector.js';
import { getCapabilitySnapshot } from '../offline/capabilityManager.js';
import { getDownloadedSkillPackage, downloadLearningPackage } from '../offline/downloadManager.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMentorMessage(text) {
  let html = esc(String(text || '').trim());
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  return html.replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
}

function base64ToBlobUrl(base64, mimeType = 'audio/wav') {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}

export function initStudentSkillLab(containerId, userId = null) {
  const root = document.getElementById(containerId);
  if (!root) return { loadHome: async () => {}, stopMedia: () => {} };

  let homeData = null;
  let activeStudio = 'home'; // 'home' | 'coding' | 'finance'
  let mentorOpen = false;
  let mentorDomain = 'coding';
  let mentorContext = {};
  let mentorHintTier = 1;
  let mentorConversationId = null;
  let mentorMessages = [];
  let mentorLoading = false;
  let largeText = null;
  let highContrast = null;

  let currentAudio = null;
  let currentAudioUrl = null;
  let mediaRecorder = null;
  let audioChunks = [];
  let micStream = null;
  let isRecordingVoice = false;

  const codingHostId = `${containerId}-coding-host`;
  const financeHostId = `${containerId}-finance-host`;

  function stopAudio() {
    if (currentAudio) {
      try { currentAudio.pause(); currentAudio.currentTime = 0; } catch (_) {}
      currentAudio = null;
    }
    if (currentAudioUrl) {
      URL.revokeObjectURL(currentAudioUrl);
      currentAudioUrl = null;
    }
  }

  function stopMedia() {
    stopAudio();
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
  }

  async function speakText(text, language = 'en') {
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

  const refreshData = async () => {
    const cap = getCapabilitySnapshot();
    const loadOfflineSkill = async () => {
      const pkg = userId ? await getDownloadedSkillPackage(userId) : null;
      if (!pkg) throw new Error('Download the Skill Lab offline pack while connected to use it offline.');
      homeData = {
        offlineMode: true,
        student: { gradeOrLevel: 'Device Offline Mode' },
        executionCapabilities: { languages: (pkg.codingPaths || []).map((p) => ({ id: p.language, label: p.title, supported: p.language === 'javascript' || p.language === 'web' })) },
        devSetupModule: pkg.devSetupModule || { concepts: [], osGuides: {} },
        domains: {
          coding: {
            title: 'Coding & Software Development Studio',
            tagline: 'Downloaded lessons, exercises & client Web Sandbox ready offline.',
            currentLevel: 'offline',
            solvedProblemsCount: 0,
            completedProjectsCount: 0,
            savedProjects: pkg.savedProjects || [],
            paths: pkg.codingPaths || [],
            demonstratedCompetencies: []
          },
          finance: {
            title: 'Financial Literacy & Investing Studio',
            tagline: 'Deterministic INR SIP, compounding & allocation calculators ready offline.',
            currentLevel: 'offline',
            completedLessonsCount: 0,
            completedSimulationsCount: 0,
            modules: pkg.financeModules || [],
            demonstratedCompetencies: []
          }
        },
        offlinePackages: pkg
      };
    };

    if (cap.level === 'offline') {
      await loadOfflineSkill();
    } else {
      try {
        const res = await apiRequest('/skills/home');
        homeData = res.data;
      } catch (err) {
        await loadOfflineSkill();
        if (!homeData) throw err;
      }
    }
    render();
  };

  const openMentorWithContext = (ctx = {}) => {
    mentorDomain = ctx.domain || (activeStudio === 'finance' ? 'finance' : 'coding');
    mentorContext = ctx;
    mentorOpen = true;
    render();
  };

  const codingView = createCodingStudioView(codingHostId, {
    userId,
    onOpenMentor: openMentorWithContext,
    onProgressUpdated: refreshData
  });

  const financeView = createFinanceStudioView(financeHostId, {
    userId,
    onOpenMentor: openMentorWithContext,
    onProgressUpdated: refreshData
  });

  function renderMentorDrawerHtml() {
    if (!mentorOpen) return '';
    return `
      <div class="lab-tutor-drawer stack-sm">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
          <strong>Saarth AI ${mentorDomain === 'coding' ? 'Coding Mentor' : 'Finance Mentor'}</strong>
          <div style="display:flex; gap:0.4rem; align-items:center; flex-wrap:wrap;">
            ${mentorDomain === 'coding' ? `
              <select id="${containerId}-hint-tier" class="form-select" style="max-width:175px;">
                ${[1, 2, 3, 4, 5].map((t) => `<option value="${t}" ${mentorHintTier === t ? 'selected' : ''}>Hint Level ${t}/5</option>`).join('')}
              </select>
            ` : ''}
            <button type="button" id="${containerId}-mentor-mic" class="btn btn--secondary btn--sm">${isRecordingVoice ? 'Stop & Send Voice' : 'Speak'}</button>
            <button type="button" id="${containerId}-mentor-stop" class="btn btn--ghost btn--sm">Stop Audio</button>
          </div>
        </div>

        <div id="${containerId}-mentor-log" class="lab-tutor-log">
          ${mentorMessages.length === 0
            ? `<p class="form-hint" style="margin:0;">${mentorDomain === 'coding'
              ? 'Ask why your code failed, request progressive hints without full-solution spoilers, or ask in Hindi/English.'
              : 'Ask about SIP math, inflation real purchasing power, risk vs return, or diversification trade-offs.'}</p>`
            : mentorMessages.map((m, idx) => {
              if (m.role === 'student') {
                return `<div class="lab-tutor-msg lab-tutor-msg--student"><strong>You:</strong> ${esc(m.message)}</div>`;
              }
              return `
                <div class="lab-tutor-msg lab-tutor-msg--tutor stack-sm">
                  <div style="display:flex; justify-content:space-between; align-items:center;">
                    <strong>Saarth Mentor</strong>
                    <button type="button" class="btn btn--ghost btn--sm" data-play-skill-msg="${idx}">Play Voice</button>
                  </div>
                  <div style="line-height:1.5;">${formatMentorMessage(m.message)}</div>
                  ${(m.steps || []).length ? `<ol class="tutor-step-list" style="margin:0.2rem 0 0 1.1rem;">${m.steps.map((s) => `<li>${formatMentorMessage(typeof s === 'string' ? s : JSON.stringify(s))}</li>`).join('')}</ol>` : ''}
                </div>
              `;
            }).join('')}
        </div>

        <form id="${containerId}-mentor-form" class="tutor-input-row">
          <input id="${containerId}-mentor-in" class="form-input" type="text" placeholder="${mentorDomain === 'coding' ? 'e.g., Why did Case 1 fail? / Give me a Tier 1 hint...' : 'e.g., What happens to my SIP if I invest for 5 more years?'}" required />
          <button type="submit" class="btn btn--primary btn--sm" ${mentorLoading ? 'disabled' : ''}>${mentorLoading ? 'Thinking...' : 'Ask'}</button>
        </form>
      </div>
    `;
  }

  function renderHomeHtml() {
    const coding = homeData.domains.coding;
    const finance = homeData.domains.finance;

    return `
      <div class="stack-md">
        <div class="lab-home-banner">
          <div>
            <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
              <h2 style="margin:0; font-size:1.35rem;">SAARTH Skill Lab</h2>
              <span class="status-badge status-badge--active">${esc(homeData.student?.gradeOrLevel || 'Learner')}</span>
            </div>
            <p class="form-hint" style="margin:0.2rem 0 0;">
              Hands-on Coding Studio and Financial Literacy Studio.
            </p>
          </div>
          ${userId && getCapabilitySnapshot().level !== 'offline' ? `<button type="button" id="${containerId}-dl-skill" class="btn btn--secondary btn--sm">Download Offline Pack</button>` : ''}
        </div>

        <div class="lab-two-col">
          <!-- Coding Studio Card -->
          <article class="cnv-card lab-exp-card">
            <div class="cnv-card-head">
              <div class="cnv-card-title-row">
                <span class="cnv-support-pill cnv-pill--mild">Coding Studio</span>
                <span class="cnv-support-pill cnv-pill--minimal">${esc(coding.currentLevel.toUpperCase())}</span>
              </div>
              <h3 class="cnv-card-title" style="margin:0.15rem 0 0;">${esc(coding.title)}</h3>
              <div class="form-hint" style="margin:0; font-size:0.78rem;">${coding.solvedProblemsCount} Exercises · ${coding.completedProjectsCount} Projects</div>
            </div>
            <div class="cnv-meter" aria-hidden="true">
              <div class="cnv-meter-fill" style="width:${Math.min(100, Math.max(6, (coding.solvedProblemsCount || 0) * 10))}%;"></div>
            </div>
            <p class="cnv-takeaway card-summary-clamp">Write, run, and verify step-by-step programs across six guided tracks.</p>
            <div class="clean-card-foot">
              <span class="form-hint" style="margin:0; font-size:0.78rem;">Next: ${esc(coding.recommendedNext?.title)}</span>
              <button type="button" id="${containerId}-enter-coding" class="btn btn--primary btn--sm">Open Studio</button>
            </div>
          </article>

          <!-- Finance Studio Card -->
          <article class="cnv-card lab-exp-card">
            <div class="cnv-card-head">
              <div class="cnv-card-title-row">
                <span class="cnv-support-pill cnv-pill--mild">Finance Studio</span>
                <span class="cnv-support-pill cnv-pill--minimal">${esc(finance.currentLevel.toUpperCase())}</span>
              </div>
              <h3 class="cnv-card-title" style="margin:0.15rem 0 0;">${esc(finance.title)}</h3>
              <div class="form-hint" style="margin:0; font-size:0.78rem;">${finance.completedLessonsCount}/7 Modules · ${finance.completedSimulationsCount} Simulations</div>
            </div>
            <div class="cnv-meter" aria-hidden="true">
              <div class="cnv-meter-fill" style="width:${Math.max(6, Math.round(((finance.completedLessonsCount || 0) / 7) * 100))}%;"></div>
            </div>
            <p class="cnv-takeaway card-summary-clamp">Simulate SIPs, inflation, compounding, and balanced portfolio decisions.</p>
            <div class="clean-card-foot">
              <span class="form-hint" style="margin:0; font-size:0.78rem;">Next: ${esc(finance.recommendedNext?.title)}</span>
              <button type="button" id="${containerId}-enter-finance" class="btn btn--primary btn--sm">Open Studio</button>
            </div>
          </article>
        </div>

        ${(coding.demonstratedCompetencies.length || finance.demonstratedCompetencies.length) ? `
          <div class="portal-block stack-sm">
            <strong>Verified Practical Competencies</strong>
            <div class="tutor-refs">
              ${[...coding.demonstratedCompetencies, ...finance.demonstratedCompetencies].map((c) => `
                <span class="tutor-ref-pill">${esc(c.label)}</span>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  function render() {
    if (!homeData) return;
    const cnvFlags = homeData.cnvAdaptations?.flags || {};
    const useLarge = largeText !== null ? largeText : Boolean(cnvFlags.readableCards);
    const useContrast = highContrast !== null ? highContrast : Boolean(cnvFlags.highContrastDefault);

    root.innerHTML = `
      <div class="lab-shell ${useLarge ? 'assess-large' : ''} ${useContrast ? 'assess-contrast' : ''} stack-md">
        ${activeStudio !== 'home' ? `
          <div class="lesson-topbar">
            <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
              <button type="button" id="${containerId}-back-home" class="btn btn--secondary btn--sm">← Skill Lab Home</button>
              <strong>${activeStudio === 'coding' ? 'Coding Studio' : 'Finance Studio'}</strong>
              <span class="status-badge status-badge--active">Level: ${esc(homeData.domains[activeStudio].currentLevel)}</span>
            </div>
            <div class="lesson-topbar-utils">
              <button type="button" id="${containerId}-tog-text" class="btn btn--secondary btn--sm">${useLarge ? 'Standard Text' : 'Larger Text'}</button>
              <button type="button" id="${containerId}-tog-contrast" class="btn btn--secondary btn--sm">${useContrast ? 'Normal Contrast' : 'High Contrast'}</button>
              <button type="button" id="${containerId}-tog-mentor" class="btn btn--primary btn--sm">${mentorOpen ? 'Hide AI Mentor' : 'Ask AI Mentor'}</button>
            </div>
          </div>
        ` : ''}

        ${renderMentorDrawerHtml()}
        ${activeStudio === 'home' ? renderHomeHtml() : ''}
        ${activeStudio === 'coding' ? `<div id="${codingHostId}"></div>` : ''}
        ${activeStudio === 'finance' ? `<div id="${financeHostId}"></div>` : ''}
      </div>
    `;

    if (activeStudio === 'coding') {
      codingView.render(homeData);
      setSarthiAppState('codingStudio', codingView.getMentorContext());
    } else if (activeStudio === 'finance') {
      financeView.render(homeData);
      setSarthiAppState('financeStudio', { level: homeData.domains.finance.currentLevel });
    } else {
      setSarthiAppState('skillHome', { codingLevel: homeData.domains.coding.currentLevel, financeLevel: homeData.domains.finance.currentLevel });
    }

    bindTopEvents();
  }

  function bindTopEvents() {
    document.getElementById(`${containerId}-dl-skill`)?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Saving...';
      try {
        await downloadLearningPackage({ userId, packageType: 'skill_lab', contentId: 'skill_lab_core' });
        btn.textContent = 'Offline Ready ';
      } catch (_) {
        btn.disabled = false;
        btn.textContent = 'Retry Download';
      }
    });
    document.getElementById(`${containerId}-enter-coding`)?.addEventListener('click', () => {
      activeStudio = 'coding';
      mentorDomain = 'coding';
      render();
    });
    document.getElementById(`${containerId}-enter-finance`)?.addEventListener('click', () => {
      activeStudio = 'finance';
      mentorDomain = 'finance';
      render();
    });
    document.getElementById(`${containerId}-back-home`)?.addEventListener('click', () => {
      codingView.destroyAce();
      activeStudio = 'home';
      mentorOpen = false;
      refreshData().catch(() => {});
    });
    document.getElementById(`${containerId}-tog-text`)?.addEventListener('click', () => {
      largeText = !(largeText !== null ? largeText : Boolean(homeData?.cnvAdaptations?.flags?.readableCards));
      render();
    });
    document.getElementById(`${containerId}-tog-contrast`)?.addEventListener('click', () => {
      highContrast = !(highContrast !== null ? highContrast : Boolean(homeData?.cnvAdaptations?.flags?.highContrastDefault));
      render();
    });
    document.getElementById(`${containerId}-tog-mentor`)?.addEventListener('click', () => {
      if (!mentorOpen) {
        if (activeStudio === 'coding') mentorContext = codingView.getMentorContext();
        else mentorContext = { domain: 'finance', simulatorType: 'general' };
      }
      mentorOpen = !mentorOpen;
      render();
    });
    document.getElementById(`${containerId}-hint-tier`)?.addEventListener('change', (e) => {
      mentorHintTier = Number(e.target.value);
    });
    document.getElementById(`${containerId}-mentor-stop`)?.addEventListener('click', stopAudio);

    root.querySelectorAll('[data-play-skill-msg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = mentorMessages[Number(btn.dataset.playSkillMsg)];
        if (m) speakText(m.voice_text || m.message, m.language || 'en');
      });
    });

    const sendMentorQuestion = async (qText, modality = 'text') => {
      if (!qText.trim() || mentorLoading) return;
      mentorLoading = true;
      mentorMessages.push({ role: 'student', message: qText.trim() });
      render();
      try {
        const liveCtx = activeStudio === 'coding' ? codingView.getMentorContext() : mentorContext;
        const res = await apiRequest('/skills/mentor', {
          method: 'POST',
          body: JSON.stringify({
            domain: mentorDomain,
            question: qText.trim(),
            contextPayload: liveCtx,
            hintTier: mentorHintTier,
            conversationId: mentorConversationId
          })
        });
        mentorConversationId = res.data.conversationId;
        const r = res.data.reply || {};
        mentorMessages.push({
          role: 'tutor',
          message: r.message || 'Here is a step to guide you.',
          steps: r.steps || [],
          voice_text: r.voice_text || r.message || '',
          language: r.language || 'en'
        });
        mentorLoading = false;
        render();
        if (modality === 'voice' && r.voice_text) {
          await speakText(r.voice_text, r.language || 'en');
        }
      } catch (err) {
        mentorLoading = false;
        mentorMessages.push({ role: 'tutor', message: err.message });
        render();
      }
    };

    document.getElementById(`${containerId}-mentor-form`)?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById(`${containerId}-mentor-in`)?.value || '';
      sendMentorQuestion(val, 'text');
    });

    document.getElementById(`${containerId}-mentor-mic`)?.addEventListener('click', async () => {
      if (isRecordingVoice && mediaRecorder) { mediaRecorder.stop(); return; }
      if (!navigator.mediaDevices?.getUserMedia) return;
      try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioChunks = [];
        mediaRecorder = new MediaRecorder(micStream);
        isRecordingVoice = true;
        render();
        mediaRecorder.ondataavailable = (ev) => { if (ev.data.size > 0) audioChunks.push(ev.data); };
        mediaRecorder.onstop = async () => {
          isRecordingVoice = false;
          if (micStream) { micStream.getTracks().forEach((t) => t.stop()); micStream = null; }
          const fd = new FormData();
          fd.append('audio', new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' }), 'skill_voice.webm');
          fd.append('language', 'unknown');
          try {
            const tr = await apiRequest('/tutor/voice/transcribe', { method: 'POST', body: fd });
            if (tr.data?.transcript) await sendMentorQuestion(tr.data.transcript, 'voice');
          } catch (_) {}
        };
        mediaRecorder.start();
      } catch (_) {
        isRecordingVoice = false;
      }
    });
  }

  window.addEventListener('saarthi:open-skill-studio', async (ev) => {
    const { studio = 'coding', pathId = null, openFirstLesson = false } = ev?.detail || {};
    if (!homeData) {
      await refreshData().catch(() => {});
    }
    activeStudio = studio === 'finance' ? 'finance' : 'coding';
    render();
    if (activeStudio === 'coding' && pathId && typeof codingView.openPath === 'function') {
      await codingView.openPath(pathId, { openFirstLesson }).catch(() => {});
    }
  });

  return {
    loadHome: refreshData,
    stopMedia
  };
}
