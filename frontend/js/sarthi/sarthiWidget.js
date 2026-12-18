import { apiRequest } from '../services/apiClient.js';
import { APP_CONFIG } from '../config/appConfig.js';
import { collectScreenContext } from './screenContextCollector.js';
import { executeValidatedUiActions } from './uiActionExecutor.js';
import { getCapabilitySnapshot, isFeatureAvailable } from '../offline/capabilityManager.js';
import { getDownloadedPackages, getDownloadedChapterContent } from '../offline/downloadManager.js';
import { getSyncStatus } from '../offline/syncManager.js';
import { handleOfflineSarthiCommand } from '../offline/localAssessmentEngine.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatSarthiMessageHtml(text) {
  let html = esc(String(text || '').trim());
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  html = html.replace(/(^|\n)[-•]\s+/g, '$1<br>- ');
  return html.replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>').replace(/^<br>/, '');
}

function base64ToBlobUrl(base64, mimeType = 'audio/wav') {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}

export function initSarthiFloatingWidget(user) {
  if (!user || document.getElementById('sarthi-floating-root')) return;

  const root = document.createElement('aside');
  root.id = 'sarthi-floating-root';
  root.className = 'sarthi-floating-root';
  root.setAttribute('aria-label', 'SAARTHI Voice & Screen Assistant');
  document.body.appendChild(root);

  let isOpen = false;
  let stateLabel = 'Idle'; // Idle | Listening | Transcribing | Thinking | Executing | Awaiting Confirmation | Speaking | Error
  let languagePref = 'auto';
  let userPinnedLanguage = false;
  let turns = [];
  let pendingConfirm = null;
  let editableTranscript = '';
  let autoSendVoice = true;
  let activeVoiceUrl = null;
  let activeAudio = null;
  let mediaRecorder = null;
  let micStream = null;
  let audioChunks = [];
  let syncTimer = null;
  let lastScreenSummary = null;
  let dragPos = null;
  try {
    const saved = sessionStorage.getItem('saarth_sarthi_pos');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Number.isFinite(parsed?.left) && Number.isFinite(parsed?.top)) {
        dragPos = { left: parsed.left, top: parsed.top };
      }
    }
  } catch (_) {}

  const WORKING_STATES = new Set(['Listening', 'Transcribing', 'Thinking', 'Executing', 'Speaking']);

  function clampRootToViewport() {
    if (!dragPos) return;
    const rect = root.getBoundingClientRect();
    const w = rect.width || (isOpen ? 400 : 108);
    const h = rect.height || (isOpen ? 500 : 44);
    const maxL = Math.max(8, window.innerWidth - w - 8);
    const maxT = Math.max(8, window.innerHeight - h - 8);
    const left = Math.min(maxL, Math.max(8, dragPos.left));
    const top = Math.min(maxT, Math.max(8, dragPos.top));
    root.style.left = `${Math.round(left)}px`;
    root.style.top = `${Math.round(top)}px`;
    root.style.right = 'auto';
    root.style.bottom = 'auto';
  }

  function persistDragPos(left, top) {
    dragPos = { left: Math.round(left), top: Math.round(top) };
    try { sessionStorage.setItem('saarth_sarthi_pos', JSON.stringify(dragPos)); } catch (_) {}
  }

  function attachDraggable(handleEl, { onClickOnly } = {}) {
    if (!handleEl) return;
    handleEl.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      if (ev.target.closest('button, select, input, a, label') && ev.currentTarget !== ev.target.closest('#sarthi-fab')) return;
      const startX = ev.clientX;
      const startY = ev.clientY;
      const startRect = root.getBoundingClientRect();
      let moved = false;

      const onMove = (mv) => {
        const dx = mv.clientX - startX;
        const dy = mv.clientY - startY;
        if (!moved && Math.hypot(dx, dy) < 6) return;
        if (!moved) {
          moved = true;
          root.classList.add('is-dragging');
        }
        const maxL = Math.max(8, window.innerWidth - startRect.width - 8);
        const maxT = Math.max(8, window.innerHeight - startRect.height - 8);
        const nextL = Math.min(maxL, Math.max(8, startRect.left + dx));
        const nextT = Math.min(maxT, Math.max(8, startRect.top + dy));
        dragPos = { left: nextL, top: nextT };
        root.style.left = `${Math.round(nextL)}px`;
        root.style.top = `${Math.round(nextT)}px`;
        root.style.right = 'auto';
        root.style.bottom = 'auto';
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        root.classList.remove('is-dragging');
        if (moved && dragPos) {
          persistDragPos(dragPos.left, dragPos.top);
        } else if (!moved && onClickOnly) {
          onClickOnly();
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  }

  function stopSpeaking() {
    if (activeAudio) {
      try { activeAudio.pause(); activeAudio.currentTime = 0; } catch (_) {}
      activeAudio = null;
    }
    if (activeVoiceUrl) {
      URL.revokeObjectURL(activeVoiceUrl);
      activeVoiceUrl = null;
    }
    if (stateLabel === 'Speaking') {
      stateLabel = 'Idle';
      render();
    }
  }

  function stopListeningCleanup() {
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
  }

  async function speakTextWithSarthi(text, language) {
    stopSpeaking();
    if (!text) return;
    stateLabel = 'Speaking';
    render();
    try {
      const res = await apiRequest('/sarthi/voice/speak', {
        method: 'POST',
        body: JSON.stringify({ text, language: language || languagePref, pace: 1.0 })
      });
      if (!res.data?.audioBase64) {
        stateLabel = 'Idle';
        render();
        return;
      }
      activeVoiceUrl = base64ToBlobUrl(res.data.audioBase64, res.data.mimeType || 'audio/wav');
      activeAudio = new Audio(activeVoiceUrl);
      activeAudio.onended = () => {
        stateLabel = 'Idle';
        render();
      };
      await activeAudio.play();
    } catch (_) {
      // Never lose textual response if TTS fails
      stateLabel = 'Idle';
      render();
    }
  }

  async function refreshSessionFromServer() {
    try {
      const res = await apiRequest('/sarthi/session');
      turns = (res.data?.turns || []).slice(-12);
      const pending = (res.data?.pendingConfirmations || []).slice(-1)[0] || null;
      pendingConfirm = pending;
    } catch (_) {}
  }

  function scheduleContextSync() {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(async () => {
      const snap = collectScreenContext(user);
      lastScreenSummary = snap;
      if (isOpen) {
        const badge = document.getElementById('sarthi-screen-badge');
        if (badge) {
          badge.textContent = `On: ${snap.activeSection || snap.portal}${snap.visibleContent?.heading ? ` · ${snap.visibleContent.heading.slice(0, 28)}` : ''}`;
        }
        apiRequest('/sarthi/context/screen', {
          method: 'POST',
          body: JSON.stringify({ screenContext: snap })
        }).catch(() => {});
      }
    }, 450);
  }

  async function sendSarthiText(messageText, speakReply = true, explicitLangOverride = null) {
    const clean = String(messageText || '').trim();
    if (!clean) return;
    stopSpeaking();
    stateLabel = 'Thinking';
    const snap = collectScreenContext(user);
    lastScreenSummary = snap;
    turns.push({ role: 'user', text: clean });
    render();

    if (getCapabilitySnapshot().level === 'offline') {
      const pkgs = await getDownloadedPackages(user.id).catch(() => []);
      const dlChaps = [];
      for (const p of pkgs.filter((x) => x.packageType === 'chapter')) {
        const c = await getDownloadedChapterContent(user.id, p.contentId);
        if (c) dlChaps.push(c);
      }
      const offRes = handleOfflineSarthiCommand({
        message: clean,
        screenContext: snap,
        downloadedChapters: dlChaps,
        pendingSyncCount: getSyncStatus().pendingCount
      });
      if (Array.isArray(offRes.uiActions) && offRes.uiActions.length > 0) {
        await executeValidatedUiActions(offRes.uiActions);
      }
      turns.push({ role: 'assistant', text: offRes.responseText });
      stateLabel = 'Idle';
      render();
      return;
    }

    const reqLang = (languagePref === 'auto' && explicitLangOverride && explicitLangOverride !== 'en')
      ? explicitLangOverride
      : languagePref;

    try {
      const res = await apiRequest('/sarthi/agent/message', {
        method: 'POST',
        body: JSON.stringify({
          message: clean,
          screenContext: snap,
          language: reqLang
        })
      });
      const d = res.data;
      if (d.status === 'awaiting_confirmation' && d.confirmation) {
        pendingConfirm = d.confirmation;
        stateLabel = 'Awaiting Confirmation';
        turns.push({ role: 'assistant', text: d.responseText });
        render();
        if (speakReply && d.spokenText) await speakTextWithSarthi(d.spokenText, d.language);
        return;
      }

      pendingConfirm = null;
      if (Array.isArray(d.uiActions) && d.uiActions.length > 0) {
        stateLabel = 'Executing';
        render();
        const uiRes = await executeValidatedUiActions(d.uiActions);
        const failNotes = uiRes.filter((u) => !u.verified && u.message).map((u) => u.message);
        const replyLine = failNotes.length ? `${d.responseText} (${failNotes.join(' ')})` : d.responseText;
        turns.push({ role: 'assistant', text: replyLine });
        scheduleContextSync();
      } else {
        turns.push({ role: 'assistant', text: d.responseText });
      }

      stateLabel = 'Idle';
      render();
      if (speakReply && d.spokenText) await speakTextWithSarthi(d.spokenText, d.language);
    } catch (err) {
      stateLabel = 'Error';
      turns.push({ role: 'assistant', text: `Sarthi notice: ${err.message}` });
      render();
    }
  }

  async function handleConfirm(approve) {
    if (!pendingConfirm) return;
    const cid = pendingConfirm.confirmId;
    stateLabel = 'Executing';
    render();
    try {
      const res = await apiRequest('/sarthi/agent/confirm', {
        method: 'POST',
        body: JSON.stringify({ confirmId: cid, approve })
      });
      const d = res.data;
      pendingConfirm = null;
      if (Array.isArray(d.uiActions) && d.uiActions.length > 0) {
        await executeValidatedUiActions(d.uiActions);
      }
      turns.push({ role: 'assistant', text: d.responseText });
      stateLabel = 'Idle';
      render();
      scheduleContextSync();
      if (d.spokenText) await speakTextWithSarthi(d.spokenText, d.language || languagePref);
    } catch (err) {
      stateLabel = 'Error';
      turns.push({ role: 'assistant', text: `Confirmation error: ${err.message}` });
      pendingConfirm = null;
      render();
    }
  }

  async function toggleMicRecording() {
    if (!isFeatureAvailable('sarvam_speech').available) {
      stateLabel = 'Error';
      turns.push({ role: 'assistant', text: 'Cloud voice recognition is unavailable offline. You can type commands below anytime!' });
      render();
      return;
    }
    if (stateLabel === 'Listening' && mediaRecorder) {
      mediaRecorder.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      stateLabel = 'Error';
      turns.push({ role: 'assistant', text: 'Microphone unavailable in this browser. Type your command below.' });
      render();
      return;
    }

    stopSpeaking();
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunks = [];
      mediaRecorder = new MediaRecorder(micStream);
      stateLabel = 'Listening';
      render();

      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunks.push(ev.data);
      };
      mediaRecorder.onstop = async () => {
        stopListeningCleanup();
        stateLabel = 'Transcribing';
        render();
        const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
        const fd = new FormData();
        fd.append('audio', blob, 'sarthi_voice.webm');
        fd.append('language', languagePref === 'auto' ? 'unknown' : languagePref);

        try {
          const tr = await apiRequest('/sarthi/voice/transcribe', { method: 'POST', body: fd });
          const text = String(tr.data?.transcript || '').trim();
          const detectedLang = tr.data?.detectedLanguage || null;
          if (!text) {
            stateLabel = 'Error';
            turns.push({ role: 'assistant', text: 'Did not catch clear speech. Please speak again or type below.' });
            render();
            return;
          }
          editableTranscript = text;
          if (autoSendVoice) {
            editableTranscript = '';
            await sendSarthiText(text, true, detectedLang);
          } else {
            stateLabel = 'Idle';
            render();
          }
        } catch (err) {
          stateLabel = 'Error';
          turns.push({ role: 'assistant', text: `${err.message} Typed input stays ready.` });
          render();
        }
      };

      mediaRecorder.start();
    } catch (_) {
      stopListeningCleanup();
      stateLabel = 'Error';
      turns.push({ role: 'assistant', text: 'Microphone permission was denied. Use the text box below.' });
      render();
    }
  }

  function render() {
    const isWorking = WORKING_STATES.has(stateLabel);
    if (!isOpen) {
      const fabIcon = stateLabel === 'Listening'
        ? `<svg class="sarthi-fab-icon is-rec" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/></svg>`
        : `<svg class="sarthi-fab-icon ${isWorking ? 'is-working' : ''}" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/></svg>`;
      root.innerHTML = `
        <button type="button" id="sarthi-fab" class="sarthi-fab ${isWorking ? 'sarthi-fab--working' : ''}" title="Drag anywhere or click to open Sarthi (Alt+S)" aria-label="Open Sarthi Voice Assistant (Alt+S)">
          ${fabIcon}
          <span>Sarthi</span>
        </button>
      `;
      const openPanel = async () => {
        // Capture FAB center/position before expanding so clamping preserves user placement
        if (!dragPos) {
          const r = root.getBoundingClientRect();
          dragPos = { left: r.left, top: r.top };
        }
        isOpen = true;
        render();
        requestAnimationFrame(clampRootToViewport);
        await refreshSessionFromServer();
        lastScreenSummary = collectScreenContext(user);
        render();
        scheduleContextSync();
      };
      const fab = document.getElementById('sarthi-fab');
      attachDraggable(fab, { onClickOnly: openPanel });
      fab?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openPanel();
        }
      });
      requestAnimationFrame(clampRootToViewport);
      return;
    }

    const snap = lastScreenSummary || collectScreenContext(user);
    const shortLangLabel = (code) => {
      if (code === 'auto') return 'Auto';
      if (code === 'hinglish') return 'Hinglish';
      const found = (APP_CONFIG.languages || []).find((l) => l.code === code);
      return found?.nativeLabel || found?.label || code;
    };
    const statusText = stateLabel === 'Thinking'
      ? 'Sarthi is thinking...'
      : stateLabel === 'Executing'
        ? 'Sarthi is performing that action...'
        : stateLabel === 'Transcribing'
          ? 'Sarthi is transcribing your voice...'
          : stateLabel === 'Listening'
            ? 'Sarthi is listening...'
            : stateLabel === 'Speaking'
              ? 'Sarthi is speaking...'
              : '';

    root.innerHTML = `
      <div class="sarthi-panel ${isWorking ? 'sarthi-panel--working' : ''}" role="dialog" aria-label="Sarthi Voice and Screen Controller">
        <div class="sarthi-panel-head" title="Drag header to move Sarthi anywhere">
          <div class="sarthi-panel-title">
            <span class="sarthi-drag-grip" aria-hidden="true">::</span>
            <strong>Sarthi</strong>
            <span class="status-badge status-badge--${stateLabel === 'Error' ? 'warning' : 'active'} ${isWorking ? 'sarthi-badge-pulse' : ''}">${esc(stateLabel)}</span>
          </div>
          <div class="sarthi-panel-head-actions">
            <select id="sarthi-lang-sel" class="form-select sarthi-lang-select" data-no-site-translate="true" aria-label="Sarthi Language">
              ${(APP_CONFIG.voiceLanguages || []).map((l) => `
                <option value="${esc(l.code)}" ${languagePref === l.code ? 'selected' : ''}>${esc(shortLangLabel(l.code))}</option>
              `).join('')}
            </select>
            <button type="button" id="sarthi-clear-btn" class="btn btn--ghost btn--sm" title="Clear conversation">Clear</button>
            <button type="button" id="sarthi-close-btn" class="btn btn--ghost btn--sm" aria-label="Minimize Sarthi">Hide</button>
          </div>
        </div>

        <div id="sarthi-screen-badge" class="sarthi-screen-badge">
          On: ${esc(snap.activeSection || snap.portal)}${snap.visibleContent?.heading ? ` · ${esc(snap.visibleContent.heading.slice(0, 28))}` : ''}
        </div>

        <div id="sarthi-log" class="sarthi-log">
          ${turns.length === 0 && !isWorking
            ? `<div class="form-hint" style="margin:0;">Tap <strong>Speak</strong> or type naturally in any language. Drag header to move this window.</div>`
            : turns.slice(-8).map((t) => `
              <div class="sarthi-msg sarthi-msg--${esc(t.role)}">
                <strong>${t.role === 'user' ? 'You' : 'Sarthi'}:</strong>
                ${t.role === 'user' ? esc(t.text) : `<div style="margin-top:0.2rem; line-height:1.45;">${formatSarthiMessageHtml(t.text)}</div>`}
              </div>
            `).join('')}
          ${isWorking && statusText ? `
            <div class="sarthi-msg sarthi-msg--working" aria-live="polite">
              <span class="sarthi-typing-dots" aria-hidden="true"><span></span><span></span><span></span></span>
              <span>${esc(statusText)}</span>
            </div>
          ` : ''}
        </div>

        ${pendingConfirm ? `
          <div class="portal-callout sarthi-confirm-box">
            <strong>Confirm: ${esc(pendingConfirm.previewTitle)}</strong>
            <div class="form-hint" style="margin:0.2rem 0 0.45rem;">${esc(pendingConfirm.impactSummary)}</div>
            <div style="display:flex; gap:0.4rem;">
              <button type="button" id="sarthi-confirm-yes" class="btn btn--primary btn--sm">Confirm</button>
              <button type="button" id="sarthi-confirm-no" class="btn btn--ghost btn--sm">Cancel</button>
            </div>
          </div>
        ` : ''}

        <div class="sarthi-voice-controls">
          <button type="button" id="sarthi-mic-btn" class="btn btn--sm ${stateLabel === 'Listening' ? 'btn--primary' : 'btn--secondary'}">
            ${stateLabel === 'Listening' ? 'Stop Mic' : 'Speak'}
          </button>
          ${stateLabel === 'Speaking' ? `<button type="button" id="sarthi-stop-spk" class="btn btn--ghost btn--sm">Stop Voice</button>` : ''}
          <label class="form-hint sarthi-autosend-lbl">
            <input type="checkbox" id="sarthi-autosend" ${autoSendVoice ? 'checked' : ''} /> Auto-send
          </label>
        </div>

        <form id="sarthi-text-form" class="sarthi-input-row">
          <input id="sarthi-text-in" class="form-input" type="text" value="${esc(editableTranscript)}" placeholder="Ask or command Sarthi..." />
          <button type="submit" class="btn btn--primary btn--sm" ${stateLabel === 'Thinking' || stateLabel === 'Executing' ? 'disabled' : ''}>${stateLabel === 'Thinking' || stateLabel === 'Executing' ? 'Working...' : 'Send'}</button>
        </form>
      </div>
    `;

    attachDraggable(root.querySelector('.sarthi-panel-head'));
    requestAnimationFrame(clampRootToViewport);

    const logBox = document.getElementById('sarthi-log');
    if (logBox) logBox.scrollTop = logBox.scrollHeight;

    document.getElementById('sarthi-close-btn')?.addEventListener('click', () => {
      isOpen = false;
      stopSpeaking();
      render();
    });
    document.getElementById('sarthi-lang-sel')?.addEventListener('change', (e) => {
      languagePref = e.target.value;
      userPinnedLanguage = true;
    });
    document.getElementById('sarthi-clear-btn')?.addEventListener('click', async () => {
      await apiRequest('/sarthi/session', { method: 'DELETE' }).catch(() => {});
      turns = [];
      pendingConfirm = null;
      render();
    });
    document.getElementById('sarthi-mic-btn')?.addEventListener('click', toggleMicRecording);
    document.getElementById('sarthi-stop-spk')?.addEventListener('click', stopSpeaking);
    document.getElementById('sarthi-autosend')?.addEventListener('change', (e) => {
      autoSendVoice = e.target.checked;
    });
    document.getElementById('sarthi-confirm-yes')?.addEventListener('click', () => handleConfirm(true));
    document.getElementById('sarthi-confirm-no')?.addEventListener('click', () => handleConfirm(false));
    document.getElementById('sarthi-text-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = document.getElementById('sarthi-text-in');
      const val = inp?.value || '';
      editableTranscript = '';
      sendSarthiText(val, false);
    });
  }

  // Sync Sarthi language with topbar site language unless manually pinned
  window.addEventListener('saarth:site-language-changed', (ev) => {
    const next = String(ev?.detail?.language || '').trim().toLowerCase();
    if (!next || userPinnedLanguage) return;
    languagePref = next === 'en' ? 'auto' : next;
    const sel = document.getElementById('sarthi-lang-sel');
    if (sel) sel.value = languagePref;
  });

  // Event-driven screen context listeners (lightweight, debounced)
  window.addEventListener('saartha:context-changed', scheduleContextSync);
  document.addEventListener('click', scheduleContextSync, true);
  document.addEventListener('keydown', (ev) => {
    if (ev.altKey && ev.key.toLowerCase() === 's') {
      ev.preventDefault();
      isOpen = !isOpen;
      render();
    }
  });

  window.addEventListener('resize', clampRootToViewport);
  render();
}
