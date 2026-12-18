import { apiRequest } from '../services/apiClient.js';
import { APP_CONFIG } from '../config/appConfig.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatFileSize(bytes) {
  const n = Number(bytes || 0);
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Global topbar Notes trigger + capture-only floating quick-note drawer (Voice, Text, PDF/Image).
 * Saved notes & files are viewed/managed in the dedicated Personal Library / My Notes sidebar tab.
 */
export function initStudentNotesWidget(user, { getContextHint, onNoteSaved, onOpenLibraryTab } = {}) {
  const actionsBar = document.querySelector('.portal-topbar-actions');
  if (!actionsBar) {
    return { openDrawer: () => {}, setNotesCount: () => {} };
  }

  const triggerBtn = document.createElement('button');
  triggerBtn.type = 'button';
  triggerBtn.id = 'student-notes-trigger';
  triggerBtn.className = 'notes-topbar-btn';
  triggerBtn.setAttribute('aria-expanded', 'false');
  triggerBtn.setAttribute('aria-controls', 'student-notes-drawer');
  triggerBtn.title = 'Quick Study Note (Voice, Text, PDF/Image)';
  actionsBar.prepend(triggerBtn);

  const drawer = document.createElement('aside');
  drawer.id = 'student-notes-drawer';
  drawer.className = 'notes-floating-drawer hidden';
  drawer.setAttribute('role', 'dialog');
  drawer.setAttribute('aria-label', 'Quick Study Note');
  document.body.appendChild(drawer);

  let isOpen = false;
  let notesCount = 0;
  let statusAlert = null; // { type, msg }
  let isSaving = false;
  let isRecording = false;
  let isTranscribing = false;
  let voiceLang = 'auto';
  let mediaRecorder = null;
  let micStream = null;
  let audioChunks = [];
  let recordStartedAt = 0;

  let draftTitle = '';
  let draftSubject = '';
  let draftText = '';
  let selectedFile = null;

  function renderTrigger() {
    const countBadge = notesCount > 0 ? `<span class="notes-count-badge">${notesCount}</span>` : '';
    triggerBtn.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 20h9"></path>
        <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
      </svg>
      <span>Notes</span>
      ${countBadge}
    `;
    triggerBtn.setAttribute('aria-expanded', String(isOpen));
    triggerBtn.classList.toggle('is-open', isOpen);
  }

  function stopMicStream() {
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
  }

  async function toggleVoiceDictation() {
    if (isTranscribing) return;
    if (isRecording && mediaRecorder) {
      try { mediaRecorder.stop(); } catch (_) {}
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      statusAlert = { type: 'error', msg: 'Microphone dictation is not supported in this browser.' };
      renderDrawer();
      return;
    }

    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : (MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '');
      mediaRecorder = mimeType ? new MediaRecorder(micStream, { mimeType }) : new MediaRecorder(micStream);
      audioChunks = [];
      recordStartedAt = Date.now();

      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunks.push(ev.data);
      };

      mediaRecorder.onstop = async () => {
        stopMicStream();
        isRecording = false;
        const durationSec = Math.max(1, Math.round((Date.now() - recordStartedAt) / 1000));
        const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' });

        if (!blob || blob.size < 350) {
          statusAlert = { type: 'info', msg: 'Recording was too short. Tap Voice Note and speak clearly.' };
          renderDrawer();
          return;
        }

        isTranscribing = true;
        statusAlert = null;
        renderDrawer();

        try {
          // Backend /api/tutor/voice/transcribe expects multipart/form-data with field 'audio'
          const fd = new FormData();
          fd.append('audio', blob, 'study_note.webm');
          fd.append('language', voiceLang === 'auto' ? 'unknown' : voiceLang);
          fd.append('durationSec', String(durationSec));

          const res = await apiRequest('/tutor/voice/transcribe', {
            method: 'POST',
            body: fd
          });
          const transcript = String(res.data?.transcript || '').trim();
          if (transcript) {
            draftText = draftText ? `${draftText.trimEnd()}\n${transcript}` : transcript;
            statusAlert = { type: 'success', msg: 'Voice note transcribed and added.' };
          } else {
            statusAlert = { type: 'info', msg: 'No speech detected. Try speaking closer to the microphone.' };
          }
        } catch (err) {
          statusAlert = { type: 'error', msg: err.message || 'Voice transcription failed.' };
        } finally {
          isTranscribing = false;
          renderDrawer();
        }
      };

      mediaRecorder.start(250);
      isRecording = true;
      statusAlert = null;
      renderDrawer();
    } catch (err) {
      stopMicStream();
      isRecording = false;
      statusAlert = { type: 'error', msg: err.message || 'Microphone permission denied.' };
      renderDrawer();
    }
  }

  function renderDrawer() {
    drawer.classList.toggle('hidden', !isOpen);
    renderTrigger();
    if (!isOpen) return;

    const hint = typeof getContextHint === 'function' ? getContextHint() : '';
    const langChoices = (APP_CONFIG.voiceLanguages || []).map((l) => {
      const lbl = l.code === 'auto' ? 'Auto' : (l.code === 'hinglish' ? 'Hinglish' : l.label);
      return `<option value="${esc(l.code)}" ${voiceLang === l.code ? 'selected' : ''}>${esc(lbl)}</option>`;
    }).join('');

    drawer.innerHTML = `
      <div class="notes-drawer-head">
        <div>
          <strong>Quick Study Note</strong>
          <div class="form-hint" style="margin:0; font-size:0.75rem;">Save a typed, voice, PDF, or image note directly to Personal Library.</div>
        </div>
        <button type="button" id="notes-drawer-close" class="btn btn--ghost btn--sm" aria-label="Close Notes">Close</button>
      </div>

      ${statusAlert ? `<div class="alert alert--${esc(statusAlert.type)}" style="margin:0; padding:0.45rem 0.65rem; font-size:0.82rem;">${esc(statusAlert.msg)}</div>` : ''}

      <form id="floating-notes-form" class="notes-drawer-form">
        <div class="notes-row-2">
          <div class="form-field">
            <label class="form-label" for="fn-title">Title</label>
            <input id="fn-title" class="form-input" name="title" type="text" value="${esc(draftTitle)}" placeholder="e.g., Bohr's Model Summary" required />
          </div>
          <div class="form-field">
            <label class="form-label" for="fn-subject">Subject / Topic</label>
            <input id="fn-subject" class="form-input" name="subject" type="text" value="${esc(draftSubject)}" placeholder="${esc(hint || 'e.g., Chemistry')}" />
          </div>
        </div>

        <div class="form-field">
          <div class="notes-label-row">
            <label class="form-label" for="fn-content" style="margin:0;">Notes (Text or Voice)</label>
            <div class="notes-voice-bar">
              <select id="fn-voice-lang" class="form-select notes-lang-sel" data-no-site-translate="true" aria-label="Voice Note Language">
                ${langChoices}
              </select>
              <button type="button" id="notes-voice-btn" class="btn btn--sm ${isRecording ? 'btn--primary' : 'btn--secondary'}" ${isTranscribing ? 'disabled' : ''}>
                ${isTranscribing ? 'Transcribing...' : (isRecording ? 'Stop & Transcribe' : 'Voice Note')}
              </button>
            </div>
          </div>
          <textarea id="fn-content" class="form-input" name="contentText" rows="4" placeholder="Type your notes or tap Voice Note to dictate in any language...">${esc(draftText)}</textarea>
        </div>

        <div class="notes-file-row">
          <label for="fn-file" class="btn btn--secondary btn--sm">Attach PDF / Image</label>
          <input id="fn-file" type="file" name="attachment" accept=".pdf,application/pdf,image/jpeg,image/png,image/webp,.txt" class="hidden" />
          <span class="form-hint notes-file-label">
            ${selectedFile ? `${esc(selectedFile.name)} (${formatFileSize(selectedFile.size)})` : 'Optional: PDF, JPG, PNG, WebP (max 5 MB)'}
          </span>
          ${selectedFile ? `<button type="button" id="fn-file-clear" class="btn btn--ghost btn--sm">Remove</button>` : ''}
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap; margin-top:0.2rem;">
          <button type="button" id="fn-open-library-tab" class="btn btn--ghost btn--sm">View All Notes (${notesCount}) →</button>
          <button type="submit" class="btn btn--primary btn--sm" ${isSaving ? 'disabled' : ''}>
            ${isSaving ? 'Saving...' : 'Save Note'}
          </button>
        </div>
      </form>
    `;

    document.getElementById('notes-drawer-close')?.addEventListener('click', () => {
      isOpen = false;
      renderDrawer();
    });

    document.getElementById('fn-open-library-tab')?.addEventListener('click', () => {
      isOpen = false;
      renderDrawer();
      if (typeof onOpenLibraryTab === 'function') onOpenLibraryTab();
    });

    document.getElementById('fn-title')?.addEventListener('input', (e) => { draftTitle = e.target.value; });
    document.getElementById('fn-subject')?.addEventListener('input', (e) => { draftSubject = e.target.value; });
    document.getElementById('fn-content')?.addEventListener('input', (e) => { draftText = e.target.value; });
    document.getElementById('fn-voice-lang')?.addEventListener('change', (e) => { voiceLang = e.target.value; });
    document.getElementById('notes-voice-btn')?.addEventListener('click', toggleVoiceDictation);

    document.getElementById('fn-file')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0] || null;
      selectedFile = f;
      if (f && !draftTitle.trim()) {
        draftTitle = f.name.replace(/\.[^.]+$/, '');
      }
      renderDrawer();
    });
    document.getElementById('fn-file-clear')?.addEventListener('click', () => {
      selectedFile = null;
      renderDrawer();
    });

    document.getElementById('floating-notes-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isSaving) return;
      const title = draftTitle.trim();
      const subject = (draftSubject.trim() || hint || 'General').trim();
      const contentText = draftText.trim();
      if (title.length < 2) {
        statusAlert = { type: 'error', msg: 'Please enter a note title (at least 2 characters).' };
        renderDrawer();
        return;
      }

      isSaving = true;
      statusAlert = null;
      renderDrawer();
      try {
        const fd = new FormData();
        fd.append('title', title);
        fd.append('subject', subject);
        fd.append('contentText', contentText);
        if (selectedFile) {
          fd.append('attachment', selectedFile);
        }
        await apiRequest('/resources/independent', {
          method: 'POST',
          body: fd
        });
        draftTitle = '';
        draftSubject = '';
        draftText = '';
        selectedFile = null;
        notesCount += 1;
        statusAlert = { type: 'success', msg: 'Saved to Personal Library!' };
        if (typeof onNoteSaved === 'function') {
          await onNoteSaved().catch(() => {});
        }
      } catch (err) {
        statusAlert = { type: 'error', msg: err.message || 'Failed to save study note.' };
      } finally {
        isSaving = false;
        renderDrawer();
      }
    });
  }

  triggerBtn.addEventListener('click', () => {
    isOpen = !isOpen;
    if (isOpen && !draftSubject && typeof getContextHint === 'function') {
      const h = getContextHint();
      if (h) draftSubject = h;
    }
    renderDrawer();
  });

  renderTrigger();

  return {
    openDrawer: () => {
      isOpen = true;
      renderDrawer();
    },
    setNotesCount: (count = 0) => {
      notesCount = Number(count || 0);
      renderTrigger();
      if (isOpen) {
        const btn = document.getElementById('fn-open-library-tab');
        if (btn) btn.textContent = `View All Notes (${notesCount}) →`;
      }
    }
  };
}
