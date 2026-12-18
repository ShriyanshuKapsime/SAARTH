import { apiRequest, getCsrfToken, refreshSessionOnce } from '../services/apiClient.js';
import { APP_CONFIG } from '../config/appConfig.js';
import { isFeatureAvailable } from '../offline/capabilityManager.js';
import { getDownloadedPackages, getDownloadedChapterContent } from '../offline/downloadManager.js';
import { answerTutorFromDownloadedContent } from '../offline/localAssessmentEngine.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMessageText(text) {
  const safe = escapeHtml(String(text || '').trim());
  return safe
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\n{2,}/g, '</p><p>')
    .replace(/\n/g, '<br />');
}

function base64ToBlobUrl(base64, mimeType = 'audio/wav') {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}

export function initStudentAiTutor(containerId, { userId = null, onOpenRecommendedBlock = null, onBackToLearning = null } = {}) {
  const root = document.getElementById(containerId);
  if (!root) {
    return {
      loadOverview: async () => {},
      openWithContext: async () => {},
      stopAudioPlayback: () => {}
    };
  }

  let overview = null;
  let conversations = [];
  let activeConversation = null;
  let pendingContext = {
    documentId: null,
    chapterTitle: null,
    subtopicId: null,
    subtopicTitle: null,
    blockId: null,
    blockFormat: null,
    conceptId: null,
    subject: null
  };

  let selectedLanguage = 'auto';
  let userPinnedLanguage = false;
  let autoSpeakEnabled = true;
  let voicePace = 1.0;
  let isBusy = false;
  let voiceState = 'idle'; // idle | recording | transcribing | thinking | speaking

  let mediaRecorder = null;
  let audioChunks = [];
  let activeMicStream = null;
  let recordTimer = null;
  let recordStartTs = 0;

  let currentAudio = null;
  let currentAudioUrl = null;
  let playbackToken = 0;
  let activeTurnAbortController = null;
  let isAudioPaused = false;
  let draftInputText = '';
  let statusNotice = null; // { type: 'info' | 'warning' | 'error', text: string }

  const siteLangSyncHandler = (ev) => {
    const next = String(ev?.detail?.language || '').trim().toLowerCase();
    if (!next || userPinnedLanguage) return;
    selectedLanguage = next === 'en' ? 'auto' : next;
    const sel = document.getElementById(`${containerId}-lang-select`);
    if (sel) sel.value = selectedLanguage;
  };
  window.addEventListener('saarth:site-language-changed', siteLangSyncHandler);

  function stopAudioPlayback() {
    playbackToken += 1;
    isAudioPaused = false;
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
    if (voiceState === 'speaking' || voiceState === 'paused') {
      voiceState = 'idle';
      updateVoiceUiState();
    }
  }

  function pauseOrResumeOrStopTutorMidway() {
    // 1. If audio is actively playing, pause right in place so student can resume or stop
    if (voiceState === 'speaking' && currentAudio && !currentAudio.paused) {
      currentAudio.pause();
      isAudioPaused = true;
      voiceState = 'paused';
      statusNotice = { type: 'info', text: 'Tutor voice paused. Click Resume Audio or ask a follow-up anytime.' };
      updateVoiceUiState();
      return;
    }

    // 2. If audio was paused, clicking Resume continues from exact position
    if (voiceState === 'paused' && currentAudio) {
      isAudioPaused = false;
      voiceState = 'speaking';
      statusNotice = null;
      currentAudio.play().catch(() => {});
      updateVoiceUiState();
      return;
    }

    // 3. Otherwise tutor is recording, transcribing, thinking, streaming, or loading TTS — abort immediately!
    playbackToken += 1;
    if (activeTurnAbortController) {
      try {
        activeTurnAbortController.abort();
      } catch (_) {}
      activeTurnAbortController = null;
    }
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      mediaRecorder._abortedByUser = true;
      try {
        mediaRecorder.stop();
      } catch (_) {}
      stopRecordingStream();
    }
    stopAudioPlayback();
    isBusy = false;
    voiceState = 'idle';
    statusNotice = { type: 'info', text: 'Tutor stopped midway. Your question is still ready below if you want to edit or resend.' };
    render();
  }

  function stopRecordingStream() {
    if (recordTimer) {
      clearInterval(recordTimer);
      recordTimer = null;
    }
    if (activeMicStream) {
      activeMicStream.getTracks().forEach((t) => t.stop());
      activeMicStream = null;
    }
  }

  function splitIntoSpeechChunks(text, maxLen = 820) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    if (clean.length <= maxLen) return [clean];
    const sentences = clean.split(/(?<=[.!?।॥])\s+/);
    const chunks = [];
    let buf = '';
    for (const sent of sentences) {
      if (!sent) continue;
      if (sent.length > maxLen) {
        if (buf) { chunks.push(buf.trim()); buf = ''; }
        for (let i = 0; i < sent.length; i += maxLen) {
          chunks.push(sent.slice(i, i + maxLen).trim());
        }
        continue;
      }
      if ((buf ? `${buf} ${sent}` : sent).length > maxLen) {
        if (buf) chunks.push(buf.trim());
        buf = sent;
      } else {
        buf = buf ? `${buf} ${sent}` : sent;
      }
    }
    if (buf) chunks.push(buf.trim());
    return chunks;
  }

  function buildClientSpeakableMessage(m) {
    if (!m) return '';
    const sr = m.structuredResponse || {};
    const steps = Array.isArray(sr.steps) ? sr.steps : [];
    const formulas = Array.isArray(sr.formulas) ? sr.formulas : [];
    const examples = Array.isArray(sr.examples) ? sr.examples : [];
    const parts = [];
    if (m.text) parts.push(m.text);
    steps.forEach((s, idx) => {
      const clean = String(s || '').trim();
      if (!clean) return;
      const hasNum = /^(?:\d+[\).:\s]|step\s*\d+|ಹಂತ\s*\d+|चरण\s*\d+|படி\s*\d+|దశ\s*\d+)/i.test(clean);
      parts.push(hasNum ? clean : `${idx + 1}. ${clean}`);
    });
    formulas.slice(0, 3).forEach((f) => {
      const line = [f.title, f.expression, f.explanation].filter(Boolean).join(': ');
      if (line) parts.push(line);
    });
    examples.slice(0, 2).forEach((ex) => {
      if (ex) parts.push(ex);
    });
    if (sr.checkUnderstanding) parts.push(sr.checkUnderstanding);
    const full = parts.join('. ').trim();
    if (m.voiceText && (steps.length === 0 || m.voiceText.length >= full.length * 0.7)) {
      return m.voiceText;
    }
    return full || m.voiceText || m.text || '';
  }

  async function speakTextWithVoice(text, lang = 'en') {
    const clean = String(text || '').trim();
    if (!clean) return;
    const myToken = ++playbackToken;
    isAudioPaused = false;
    voiceState = 'speaking';
    updateVoiceUiState();

    const chunks = splitIntoSpeechChunks(clean, 820);
    if (!chunks.length) {
      voiceState = 'idle';
      updateVoiceUiState();
      return;
    }

    const controller = new AbortController();
    activeTurnAbortController = controller;

    const fetchChunkAudio = (chunkText) =>
      apiRequest('/tutor/voice/synthesize', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({ text: chunkText, language: lang, pace: voicePace })
      });

    try {
      let nextPromise = fetchChunkAudio(chunks[0]);

      for (let i = 0; i < chunks.length; i += 1) {
        if (myToken !== playbackToken) return;
        const res = await nextPromise;
        if (myToken !== playbackToken) return;

        // Prefetch next chunk while current chunk plays for gapless step-by-step playback
        nextPromise = (i + 1 < chunks.length) ? fetchChunkAudio(chunks[i + 1]) : null;

        const audioBase64 = res.data?.audioBase64;
        if (!audioBase64) continue;

        if (currentAudioUrl) URL.revokeObjectURL(currentAudioUrl);
        currentAudioUrl = base64ToBlobUrl(audioBase64, res.data.mimeType || 'audio/wav');
        const audio = new Audio(currentAudioUrl);
        currentAudio = audio;

        await new Promise((resolve) => {
          audio.onended = () => resolve();
          audio.onerror = () => resolve();
          audio.play().catch(() => resolve());
        });
      }

      if (myToken === playbackToken) {
        voiceState = 'idle';
        updateVoiceUiState();
      }
    } catch (err) {
      if (activeTurnAbortController === controller) activeTurnAbortController = null;
      if (err?.name === 'AbortError' || myToken !== playbackToken) {
        voiceState = 'idle';
        updateVoiceUiState();
        return;
      }
      voiceState = 'idle';
      statusNotice = { type: 'warning', text: `${err.message} Text explanation remains available below.` };
      render();
    } finally {
      if (activeTurnAbortController === controller) activeTurnAbortController = null;
    }
  }

  function updateVoiceUiState() {
    const badge = document.getElementById(`${containerId}-voice-state`);
    const micBtn = document.getElementById(`${containerId}-mic-btn`);
    const pauseTutorBtn = document.getElementById(`${containerId}-pause-tutor-btn`);
    const stopSpeakBtn = document.getElementById(`${containerId}-stop-speak-btn`);
    if (badge) {
      const labels = {
        idle: 'Ready (Text or Voice)',
        recording: 'Listening... Tap Stop to send',
        transcribing: 'Transcribing speech...',
        thinking: 'Tutor thinking...',
        speaking: 'Tutor speaking...',
        paused: 'Tutor paused'
      };
      badge.textContent = labels[voiceState] || 'Ready';
      badge.className = `tutor-voice-state tutor-voice-state--${voiceState}`;
    }
    if (micBtn) {
      micBtn.textContent = voiceState === 'recording' ? 'Stop & Send Voice' : 'Speak Question';
      micBtn.className = voiceState === 'recording' ? 'btn btn--secondary btn--sm' : 'btn btn--primary btn--sm';
      micBtn.disabled = voiceState === 'transcribing' || voiceState === 'thinking';
    }
    if (pauseTutorBtn) {
      const canPauseOrStop = isBusy || ['recording', 'transcribing', 'thinking', 'speaking', 'paused'].includes(voiceState);
      pauseTutorBtn.classList.toggle('hidden', !canPauseOrStop);
      pauseTutorBtn.textContent = voiceState === 'paused'
        ? 'Resume Audio'
        : (voiceState === 'speaking' ? 'Pause Tutor' : 'Pause / Stop');
    }
    if (stopSpeakBtn) {
      stopSpeakBtn.classList.toggle('hidden', !['speaking', 'paused'].includes(voiceState));
    }
  }

  async function loadOverview() {
    const cloudCap = isFeatureAvailable('ai_tutor_cloud');
    if (!cloudCap.available && userId) {
      const pkgs = await getDownloadedPackages(userId).catch(() => []);
      overview = {
        chapters: pkgs.filter((p) => p.packageType === 'chapter').map((p) => ({ documentId: p.contentId, title: p.title, subject: p.subject })),
        capabilities: { voiceConfigured: false }
      };
      statusNotice = { type: 'info', text: 'Cloud AI Tutor is offline. Using local study assistant grounded in your downloaded chapters.' };
      render();
      return;
    }
    try {
      const [ctxRes, listRes] = await Promise.all([
        apiRequest('/tutor/context'),
        apiRequest('/tutor/conversations')
      ]);
      overview = ctxRes.data;
      conversations = listRes.data?.conversations || [];
      if (!activeConversation && conversations.length > 0 && !pendingContext.documentId) {
        await openExistingConversation(conversations[0].conversationId);
        return;
      }
      render();
    } catch (_) {
      overview = { chapters: [], capabilities: { voiceConfigured: false } };
      statusNotice = { type: 'info', text: 'Cloud AI Tutor unavailable offline — showing downloaded study reference fallback.' };
      render();
    }
  }

  async function openExistingConversation(conversationId) {
    stopAudioPlayback();
    const res = await apiRequest(`/tutor/conversations/${encodeURIComponent(conversationId)}`);
    activeConversation = res.data?.conversation || null;
    if (activeConversation?.contextBinding) {
      pendingContext = {
        documentId: activeConversation.contextBinding.documentId || null,
        chapterTitle: activeConversation.contextBinding.chapterTitle || null,
        subtopicId: activeConversation.contextBinding.subtopicId || null,
        subtopicTitle: activeConversation.contextBinding.subtopicTitle || null,
        blockId: activeConversation.contextBinding.activeBlockId || null,
        blockFormat: activeConversation.contextBinding.activeBlockFormat || null,
        conceptId: activeConversation.contextBinding.activeConceptIds?.[0] || null,
        subject: activeConversation.contextBinding.subject || null
      };
    }
    statusNotice = null;
    render();
  }

  async function openWithContext(ctx = {}) {
    stopAudioPlayback();
    if (!overview) {
      const ctxRes = await apiRequest('/tutor/context');
      overview = ctxRes.data;
    }
    pendingContext = {
      documentId: ctx.documentId || null,
      chapterTitle: ctx.chapterTitle || null,
      subtopicId: ctx.subtopicId || null,
      subtopicTitle: ctx.subtopicTitle || null,
      blockId: ctx.blockId || null,
      blockFormat: ctx.blockFormat || null,
      conceptId: ctx.conceptId || null,
      subject: ctx.subject || null
    };
    const res = await apiRequest('/tutor/conversations', {
      method: 'POST',
      body: JSON.stringify({
        documentId: pendingContext.documentId,
        subtopicId: pendingContext.subtopicId,
        blockId: pendingContext.blockId,
        blockFormat: pendingContext.blockFormat,
        conceptId: pendingContext.conceptId,
        subject: pendingContext.subject,
        reuseExisting: true
      })
    });
    activeConversation = res.data?.conversation || null;
    const listRes = await apiRequest('/tutor/conversations');
    conversations = listRes.data?.conversations || [];
    statusNotice = null;
    render();
  }

  async function startNewConversation() {
    stopAudioPlayback();
    const res = await apiRequest('/tutor/conversations', {
      method: 'POST',
      body: JSON.stringify({
        documentId: pendingContext.documentId,
        subtopicId: pendingContext.subtopicId,
        blockId: pendingContext.blockId,
        subject: pendingContext.subject,
        reuseExisting: false
      })
    });
    activeConversation = res.data?.conversation || null;
    const listRes = await apiRequest('/tutor/conversations');
    conversations = listRes.data?.conversations || [];
    statusNotice = null;
    render();
  }

  async function sendTutorMessage(questionText, { inputModality = 'text', rawTranscript = null, detectedLang = null } = {}) {
    const clean = String(questionText || '').trim();
    if (!clean || isBusy) return;

    stopAudioPlayback();
    isBusy = true;
    voiceState = 'thinking';
    statusNotice = null;
    draftInputText = clean;
    const turnController = new AbortController();
    activeTurnAbortController = turnController;

    const payload = {
      conversationId: activeConversation?.conversationId || null,
      question: clean,
      documentId: pendingContext.documentId,
      subtopicId: pendingContext.subtopicId,
      blockId: pendingContext.blockId,
      conceptId: pendingContext.conceptId,
      language: detectedLang || selectedLanguage,
      inputModality,
      rawTranscript
    };

    render();
    appendTemporaryStudentBubble(clean, inputModality);

    const cloudCap = isFeatureAvailable('ai_tutor_cloud');
    if (!cloudCap.available) {
      const dlPkgs = userId ? await getDownloadedPackages(userId).catch(() => []) : [];
      const chaps = [];
      for (const p of dlPkgs.filter((x) => x.packageType === 'chapter')) {
        const c = await getDownloadedChapterContent(userId, p.contentId);
        if (c) chaps.push(c);
      }
      const localAns = answerTutorFromDownloadedContent({ question: clean, downloadedChapters: chaps });
      if (!activeConversation) activeConversation = { conversationId: 'offline_local', messages: [] };
      activeConversation.messages = [
        ...(activeConversation.messages || []),
        { role: 'student', text: clean, language: selectedLanguage, createdAt: new Date().toISOString() },
        { role: 'tutor', text: localAns.message, steps: localAns.steps || [], language: selectedLanguage, createdAt: new Date().toISOString() }
      ];
      isBusy = false;
      voiceState = 'idle';
      statusNotice = { type: 'info', text: cloudCap.reason };
      render();
      scrollChatBottom();
      return;
    }

    try {
      const doneData = await sendStreamingOrJson(payload, turnController.signal);
      if (activeTurnAbortController === turnController) activeTurnAbortController = null;
      draftInputText = '';
      if (!activeConversation || activeConversation.conversationId !== doneData.conversationId) {
        const convRes = await apiRequest(`/tutor/conversations/${encodeURIComponent(doneData.conversationId)}`);
        activeConversation = convRes.data.conversation;
      } else {
        activeConversation.messages = [
          ...(activeConversation.messages || []),
          doneData.studentMessage,
          doneData.tutorMessage
        ];
      }

      const listRes = await apiRequest('/tutor/conversations').catch(() => null);
      if (listRes?.data?.conversations) conversations = listRes.data.conversations;

      if (doneData.reply?.provider_error) {
        statusNotice = {
          type: 'warning',
          text: `Model (${doneData.reply.provider_error.model || 'Groq'}) reported an error (${doneData.reply.provider_error.message}). Showing syllabus-grounded fallback.`
        };
      }

      if (doneData.reply?.language && doneData.reply.language !== selectedLanguage) {
        selectedLanguage = doneData.reply.language;
      }

      isBusy = false;
      voiceState = 'idle';
      render();
      scrollChatBottom();

      if (autoSpeakEnabled && overview?.capabilities?.voiceConfigured) {
        const speakScript = doneData.reply?.voice_text || buildClientSpeakableMessage(doneData.tutorMessage);
        if (speakScript) {
          await speakTextWithVoice(speakScript, doneData.reply?.language || selectedLanguage);
        }
      }
    } catch (err) {
      if (activeTurnAbortController === turnController) activeTurnAbortController = null;
      isBusy = false;
      voiceState = 'idle';
      if (err?.name === 'AbortError') {
        statusNotice = { type: 'info', text: 'Tutor paused midway. Edit or resend your question below whenever ready.' };
        render();
        return;
      }
      // Never lose student's typed question if provider fails
      statusNotice = { type: 'error', text: `${err.message} Your question was preserved below.` };
      render();
    }
  }

  async function sendStreamingOrJson(payload, signal = undefined) {
    try {
      const doStreamFetch = () => {
        const hdrs = new Headers({ 'Content-Type': 'application/json' });
        const tok = getCsrfToken();
        if (tok) hdrs.set('X-CSRF-Token', tok);
        return fetch(`${APP_CONFIG.apiBase}/tutor/chat/stream`, {
          method: 'POST',
          headers: hdrs,
          credentials: 'include',
          signal,
          body: JSON.stringify(payload)
        });
      };

      let resp = await doStreamFetch();
      if (resp.status === 401) {
        const ok = await refreshSessionOnce();
        if (ok) resp = await doStreamFetch();
      }

      const contentType = resp.headers.get('content-type') || '';
      if (!resp.ok || !contentType.includes('text/event-stream') || !resp.body) {
        throw new Error('FALLBACK_TO_JSON');
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let streamPreviewEl = document.getElementById(`${containerId}-stream-preview`);
      let finalDonePayload = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';
        for (const frame of frames) {
          const eventMatch = frame.match(/^event:\s*(.+)$/m);
          const dataMatch = frame.match(/^data:\s*(.+)$/m);
          if (!dataMatch) continue;
          const evName = eventMatch ? eventMatch[1].trim() : 'message';
          const parsed = JSON.parse(dataMatch[1]);
          if (evName === 'delta' && streamPreviewEl) {
            streamPreviewEl.classList.remove('hidden');
            streamPreviewEl.textContent = 'Tutor is composing structured explanation...';
          } else if (evName === 'done') {
            finalDonePayload = parsed;
          } else if (evName === 'error') {
            throw new Error(parsed.message || 'Tutor stream interrupted.');
          }
        }
      }
      if (finalDonePayload) return finalDonePayload;
      throw new Error('FALLBACK_TO_JSON');
    } catch (streamErr) {
      if (streamErr.message && streamErr.message !== 'FALLBACK_TO_JSON') {
        throw streamErr;
      }
      const res = await apiRequest('/tutor/chat', {
        method: 'POST',
        signal,
        body: JSON.stringify(payload)
      });
      return res.data;
    }
  }

  function appendTemporaryStudentBubble(text, modality) {
    const inner = root.querySelector('.tutor-chat-inner') || document.getElementById(`${containerId}-chat-log`);
    if (!inner) return;
    inner.querySelector('.tutor-empty-state')?.remove();
    const div = document.createElement('div');
    div.className = 'tutor-msg tutor-msg--student';
    div.innerHTML = `
      <div class="tutor-msg-meta">You · ${modality === 'voice' ? 'Voice' : 'Text'}</div>
      <div class="tutor-msg-body"><p>${formatMessageText(text)}</p></div>
    `;
    inner.appendChild(div);
    const pending = document.createElement('div');
    pending.id = `${containerId}-stream-preview`;
    pending.className = 'tutor-msg tutor-msg--tutor form-hint';
    pending.textContent = 'Thinking with your learning profile & syllabus...';
    inner.appendChild(pending);
    scrollChatBottom();
  }

  function scrollChatBottom() {
    const log = document.getElementById(`${containerId}-chat-log`);
    if (log) log.scrollTop = log.scrollHeight;
  }

  async function toggleVoiceRecording() {
    stopAudioPlayback();

    if (voiceState === 'recording' && mediaRecorder) {
      try {
        mediaRecorder.stop();
      } catch (_) {}
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      statusNotice = { type: 'warning', text: 'Microphone recording is not supported in this browser. Please type your question below.' };
      render();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      activeMicStream = stream;
      audioChunks = [];
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : (MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '');

      mediaRecorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      recordStartTs = Date.now();
      voiceState = 'recording';
      updateVoiceUiState();

      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunks.push(ev.data);
      };

      mediaRecorder.onstop = async () => {
        const wasAborted = Boolean(mediaRecorder._abortedByUser);
        const durationSec = Math.max(1, Math.round((Date.now() - recordStartTs) / 1000));
        stopRecordingStream();
        if (wasAborted) {
          voiceState = 'idle';
          updateVoiceUiState();
          return;
        }
        const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
        if (blob.size < 200) {
          voiceState = 'idle';
          statusNotice = { type: 'warning', text: 'No speech detected. Please speak clearly or type your question.' };
          render();
          return;
        }
        await transcribeAndSendAudio(blob, durationSec);
      };

      mediaRecorder.start(250);
      // Enforce 28s ceiling safely under 30s REST limit
      recordTimer = setInterval(() => {
        const elapsed = (Date.now() - recordStartTs) / 1000;
        if (elapsed >= 28 && mediaRecorder && mediaRecorder.state === 'recording') {
          mediaRecorder.stop();
        }
      }, 500);
    } catch (err) {
      stopRecordingStream();
      voiceState = 'idle';
      statusNotice = { type: 'warning', text: 'Microphone access denied or unavailable. Text mode remains fully functional.' };
      render();
    }
  }

  async function transcribeAndSendAudio(blob, durationSec) {
    voiceState = 'transcribing';
    updateVoiceUiState();
    const sttController = new AbortController();
    activeTurnAbortController = sttController;
    try {
      const fd = new FormData();
      fd.append('audio', blob, 'tutor_question.webm');
      fd.append('language', selectedLanguage === 'auto' ? 'unknown' : selectedLanguage);
      fd.append('durationSec', String(durationSec));

      const res = await apiRequest('/tutor/voice/transcribe', {
        method: 'POST',
        signal: sttController.signal,
        body: fd
      });
      if (activeTurnAbortController === sttController) activeTurnAbortController = null;

      const transcript = String(res.data?.transcript || '').trim();
      const detectedLang = res.data?.detectedLanguage || selectedLanguage;
      if (!transcript) {
        voiceState = 'idle';
        statusNotice = { type: 'warning', text: 'Could not catch speech clearly. Please retry voice or type your question.' };
        render();
        return;
      }

      await sendTutorMessage(transcript, {
        inputModality: 'voice',
        rawTranscript: transcript,
        detectedLang
      });
    } catch (err) {
      if (activeTurnAbortController === sttController) activeTurnAbortController = null;
      voiceState = 'idle';
      if (err?.name === 'AbortError') {
        statusNotice = { type: 'info', text: 'Voice transcription cancelled midway.' };
        render();
        return;
      }
      statusNotice = { type: 'warning', text: `${err.message} You can edit or type your question directly.` };
      render();
    }
  }

  function renderStructuredTutorBubble(m, idx) {
    const sr = m.structuredResponse || {};
    const steps = Array.isArray(sr.steps) ? sr.steps : [];
    const formulas = Array.isArray(sr.formulas) ? sr.formulas : [];
    const examples = Array.isArray(sr.examples) ? sr.examples : [];
    const refs = Array.isArray(sr.sourceReferences) ? sr.sourceReferences : [];
    const rec = sr.recommendedBlock;

    return `
      <div class="tutor-msg tutor-msg--tutor">
        <div class="tutor-msg-head">
          <span class="tutor-msg-meta">SAARTH Tutor · ${escapeHtml((sr.adaptationStrategy || 'personalized').replace(/_/g, ' '))}${sr.beyondCurrentSyllabus ? ' · Preview Only' : ''}</span>
          <button type="button" class="btn btn--ghost btn--sm" data-speak-msg="${idx}" title="Listen to this response">Play Voice</button>
        </div>
        <div class="tutor-msg-body">
          <p>${formatMessageText(m.text)}</p>

          ${steps.length ? `
            <div class="tutor-subcard">
              <strong>Step-by-step reasoning</strong>
              <ol class="tutor-step-list">
                ${steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}
              </ol>
            </div>
          ` : ''}

          ${formulas.length ? `
            <div class="tutor-subcard tutor-subcard--formula">
              <strong>Key formulas</strong>
              ${formulas.map((f) => `
                <div class="tutor-formula-row">
                  <div class="tutor-formula-expr">${escapeHtml(f.title)}: <code>${escapeHtml(f.expression)}</code></div>
                  ${f.explanation ? `<div class="form-hint">${escapeHtml(f.explanation)}</div>` : ''}
                </div>
              `).join('')}
            </div>
          ` : ''}

          ${examples.length ? `
            <div class="tutor-subcard tutor-subcard--example">
              <strong>Examples</strong>
              <ul class="tutor-bullet-list">
                ${examples.map((ex) => `<li>${escapeHtml(ex)}</li>`).join('')}
              </ul>
            </div>
          ` : ''}

          ${sr.checkUnderstanding ? `
            <div class="tutor-check-box">
              <div><strong>Quick Check:</strong> ${escapeHtml(sr.checkUnderstanding)}</div>
              <div class="tutor-check-actions">
                <button type="button" class="btn btn--secondary btn--sm" data-comprehend="true" data-msg-idx="${idx}">Got it</button>
                <button type="button" class="btn btn--ghost btn--sm" data-reexplain="${idx}">Explain another way</button>
              </div>
            </div>
          ` : ''}

          ${rec?.blockId && onOpenRecommendedBlock && pendingContext.documentId && pendingContext.subtopicId ? `
            <div class="tutor-rec-bar">
              <span>${escapeHtml(rec.reason || 'Suggested alternative representation:')}</span>
              <button type="button" class="btn btn--secondary btn--sm" data-open-rec-block="${escapeHtml(rec.blockId)}">Open ${escapeHtml((rec.format || '').replace(/_/g, ' '))} →</button>
            </div>
          ` : ''}

          ${refs.length ? `
            <div class="tutor-refs">
              ${refs.map((r) => `<span class="tutor-ref-pill">${escapeHtml(r.label || r.subtopicTitle || r.chapterTitle)}</span>`).join('')}
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  function render() {
    const stu = overview?.student || {};
    const chapters = overview?.chapters || [];
    const voiceEnabledServer = Boolean(overview?.capabilities?.voiceConfigured);
    const messages = activeConversation?.messages || [];
    const visibleConversations = (conversations || []).filter((c) => (c.messageCount || 0) > 0);
    const currentChatTitle = messages.length > 0 && activeConversation?.title
      ? activeConversation.title
      : 'New Chat';

    root.innerHTML = `
      <div class="tutor-shell tutor-shell--fullscreen">
        <div class="tutor-topbar-slim">
          <div class="tutor-topbar-left">
            <select id="${containerId}-conv-select" class="form-select tutor-header-pill" aria-label="Chat history">
              <option value="" ${!activeConversation || messages.length === 0 ? 'selected' : ''}>${escapeHtml(messages.length === 0 ? 'New Chat' : 'New Chat...')}</option>
              ${visibleConversations.map((c) => `
                <option value="${escapeHtml(c.conversationId)}" ${activeConversation?.conversationId === c.conversationId ? 'selected' : ''}>${escapeHtml(c.title)}</option>
              `).join('')}
            </select>

            <select id="${containerId}-chapter-bind" class="form-select tutor-header-pill" aria-label="Study topic">
              <option value="">All Subjects (${escapeHtml(stu.gradeOrLevel || 'School')})</option>
              ${chapters.map((ch) => `
                <option value="${escapeHtml(ch.documentId)}" ${pendingContext.documentId === ch.documentId ? 'selected' : ''}>${escapeHtml(ch.title)}</option>
              `).join('')}
            </select>
          </div>

          <div class="tutor-topbar-right">
            <select id="${containerId}-lang-select" class="form-select tutor-header-pill" data-no-site-translate="true" aria-label="Tutor language">
              ${(APP_CONFIG.voiceLanguages || []).map((l) => `
                <option value="${escapeHtml(l.code)}" ${selectedLanguage === l.code ? 'selected' : ''}>${escapeHtml(l.label || l.nativeLabel)}</option>
              `).join('')}
            </select>
            <label class="tutor-toggle-pill" title="Speak tutor replies automatically">
              <input type="checkbox" id="${containerId}-autospeak" ${autoSpeakEnabled ? 'checked' : ''} ${!voiceEnabledServer ? 'disabled' : ''} />
              <span>Voice</span>
            </label>
            ${pendingContext.documentId ? `<button type="button" id="${containerId}-back-lesson" class="btn btn--ghost btn--sm">Lesson</button>` : ''}
            ${activeConversation && messages.length > 0 ? `<button type="button" id="${containerId}-del-conv" class="btn btn--ghost btn--sm" title="Delete chat">Delete</button>` : ''}
            <button type="button" id="${containerId}-new-chat" class="btn btn--secondary btn--sm">+ New Chat</button>
          </div>
        </div>

        ${statusNotice ? `<div class="alert alert--${statusNotice.type === 'error' ? 'error' : 'info'}" style="margin:0.5rem auto 0; max-width:780px; width:calc(100% - 2rem);">${escapeHtml(statusNotice.text)}</div>` : ''}

        <div id="${containerId}-chat-log" class="tutor-chat-log tutor-chat-log--full" aria-live="polite">
          <div class="tutor-chat-inner ${messages.length === 0 ? 'tutor-chat-inner--empty' : ''}">
            ${messages.length === 0 ? `
              <div class="tutor-empty-state">
                <h2 class="tutor-welcome-title">${escapeHtml(currentChatTitle === 'New Chat' ? 'Where should we start today?' : currentChatTitle)}</h2>
                <p class="form-hint tutor-welcome-sub">
                  ${pendingContext.subtopicTitle
                    ? `Focused on <strong>${escapeHtml(pendingContext.subtopicTitle)}</strong> · Speak or write in English, ಕನ್ನಡ, हिन्दी, தமிழ், తెలుగు, or any Indian language.`
                    : `${escapeHtml(stu.gradeOrLevel || 'School')} Academic Companion · Ask anything across your subjects in English or any Indian language.`}
                </p>
              </div>
            ` : messages.map((m, idx) => m.role === 'student'
              ? `
                <div class="tutor-msg tutor-msg--student">
                  <div class="tutor-msg-meta">You · ${m.inputModality === 'voice' ? 'Voice' : 'Text'} · ${escapeHtml(m.language || 'en')}</div>
                  <div class="tutor-msg-body"><p>${formatMessageText(m.text)}</p></div>
                </div>
              `
              : renderStructuredTutorBubble(m, idx)).join('')}
          </div>
        </div>

        <div class="tutor-composer-dock">
          <div class="tutor-composer-inner">
            <form id="${containerId}-text-form" class="tutor-composer-pill">
              <textarea id="${containerId}-input" class="tutor-pill-textarea" rows="1" placeholder="Ask SAARTH Tutor in English, ಕನ್ನಡ, हिन्दी, தமிழ், తెలుగు..." maxlength="2000">${escapeHtml(draftInputText)}</textarea>
              <div class="tutor-pill-footer">
                <div class="tutor-pill-left">
                  <button type="button" id="${containerId}-mic-btn" class="btn btn--secondary btn--sm" ${!voiceEnabledServer ? 'disabled' : ''}>Speak Question</button>
                  <button type="button" id="${containerId}-pause-tutor-btn" class="btn btn--secondary btn--sm ${isBusy || ['recording', 'transcribing', 'thinking', 'speaking', 'paused'].includes(voiceState) ? '' : 'hidden'}">${voiceState === 'paused' ? 'Resume' : (voiceState === 'speaking' ? 'Pause' : 'Stop')}</button>
                  <button type="button" id="${containerId}-stop-speak-btn" class="btn btn--ghost btn--sm ${['speaking', 'paused'].includes(voiceState) ? '' : 'hidden'}">Mute</button>
                  <span id="${containerId}-voice-state" class="tutor-voice-state tutor-voice-state--${voiceState}">Ready</span>
                </div>
                <div class="tutor-pill-right">
                  <select id="${containerId}-pace" class="form-select tutor-pace-select" aria-label="Voice speed">
                    <option value="0.85" ${voicePace === 0.85 ? 'selected' : ''}>0.85x</option>
                    <option value="1" ${voicePace === 1 ? 'selected' : ''}>1.0x</option>
                    <option value="1.15" ${voicePace === 1.15 ? 'selected' : ''}>1.15x</option>
                  </select>
                  ${isBusy
                    ? `<button type="button" id="${containerId}-stop-inline-btn" class="btn btn--secondary btn--sm">Stop</button>`
                    : '<button type="submit" class="btn btn--primary btn--sm tutor-send-btn">Send</button>'}
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>
    `;

    updateVoiceUiState();
    scrollChatBottom();

    // Bind controls
    document.getElementById(`${containerId}-mic-btn`)?.addEventListener('click', toggleVoiceRecording);
    document.getElementById(`${containerId}-pause-tutor-btn`)?.addEventListener('click', pauseOrResumeOrStopTutorMidway);
    document.getElementById(`${containerId}-stop-inline-btn`)?.addEventListener('click', pauseOrResumeOrStopTutorMidway);
    document.getElementById(`${containerId}-stop-speak-btn`)?.addEventListener('click', stopAudioPlayback);

    document.getElementById(`${containerId}-lang-select`)?.addEventListener('change', (e) => {
      selectedLanguage = e.target.value;
      userPinnedLanguage = true;
    });
    document.getElementById(`${containerId}-autospeak`)?.addEventListener('change', (e) => {
      autoSpeakEnabled = e.target.checked;
      if (!autoSpeakEnabled) stopAudioPlayback();
    });
    document.getElementById(`${containerId}-pace`)?.addEventListener('change', (e) => {
      voicePace = Number(e.target.value) || 1.0;
    });

    document.getElementById(`${containerId}-chapter-bind`)?.addEventListener('change', async (e) => {
      const docId = e.target.value || null;
      const ch = chapters.find((c) => c.documentId === docId);
      await openWithContext({
        documentId: docId,
        chapterTitle: ch?.title || null,
        subject: ch?.subject || null,
        subtopicId: ch?.subtopics?.[0]?.subtopicId || null,
        subtopicTitle: ch?.subtopics?.[0]?.title || null
      });
    });

    document.getElementById(`${containerId}-conv-select`)?.addEventListener('change', async (e) => {
      if (e.target.value) await openExistingConversation(e.target.value);
    });
    document.getElementById(`${containerId}-new-chat`)?.addEventListener('click', startNewConversation);
    document.getElementById(`${containerId}-del-conv`)?.addEventListener('click', async () => {
      if (!activeConversation) return;
      await apiRequest(`/tutor/conversations/${encodeURIComponent(activeConversation.conversationId)}`, { method: 'DELETE' });
      activeConversation = null;
      await loadOverview();
    });
    document.getElementById(`${containerId}-back-lesson`)?.addEventListener('click', () => {
      stopAudioPlayback();
      if (onBackToLearning) onBackToLearning(pendingContext);
    });

    const inputEl = document.getElementById(`${containerId}-input`);
    const autoSizeInput = () => {
      if (!inputEl) return;
      inputEl.style.height = 'auto';
      inputEl.style.height = `${Math.min(120, Math.max(36, inputEl.scrollHeight))}px`;
    };
    autoSizeInput();
    inputEl?.addEventListener('input', (e) => {
      draftInputText = e.target.value;
      autoSizeInput();
    });
    inputEl?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendTutorMessage(inputEl.value, { inputModality: 'text' });
      }
    });

    document.getElementById(`${containerId}-text-form`)?.addEventListener('submit', (e) => {
      e.preventDefault();
      sendTutorMessage(inputEl?.value || '', { inputModality: 'text' });
    });

    root.querySelectorAll('[data-speak-msg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const msg = messages[Number(btn.dataset.speakMsg)];
        if (msg) speakTextWithVoice(buildClientSpeakableMessage(msg), msg.language || selectedLanguage);
      });
    });

    root.querySelectorAll('[data-reexplain]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sendTutorMessage('Explain this in a different, simpler way.', { inputModality: 'text' });
      });
    });

    root.querySelectorAll('[data-comprehend]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!activeConversation) return;
        const msg = messages[Number(btn.dataset.msgIdx)];
        await apiRequest(`/tutor/conversations/${encodeURIComponent(activeConversation.conversationId)}/feedback`, {
          method: 'POST',
          body: JSON.stringify({ understood: true, conceptIds: msg?.conceptIds || [] })
        }).catch(() => {});
        btn.textContent = 'Saved ';
        btn.disabled = true;
      });
    });

    root.querySelectorAll('[data-open-rec-block]').forEach((btn) => {
      btn.addEventListener('click', () => {
        stopAudioPlayback();
        if (onOpenRecommendedBlock && pendingContext.documentId && pendingContext.subtopicId) {
          onOpenRecommendedBlock(pendingContext.documentId, pendingContext.subtopicId, btn.dataset.openRecBlock);
        }
      });
    });
  }

  return {
    loadOverview,
    openWithContext,
    stopAudioPlayback
  };
}
