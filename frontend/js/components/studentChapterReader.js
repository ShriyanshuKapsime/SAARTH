import { apiRequest } from '../services/apiClient.js';
import { APP_CONFIG } from '../config/appConfig.js';
import { getActiveSiteLanguage, setSiteLanguage } from './siteTranslator.js';
import { renderLearningBlockContent, bindBlockInteractions } from './blockRenderers.js';
import { setSarthiAppState } from '../sarthi/screenContextCollector.js';
import { getCapabilitySnapshot } from '../offline/capabilityManager.js';
import {
  getDownloadedPackages,
  getDownloadedChapterContent,
  downloadLearningPackage,
  makeStorageKey
} from '../offline/downloadManager.js';
import { idbGet, idbPut } from '../offline/localDb.js';
import { gradeOfflineSubtopicQuiz } from '../offline/localAssessmentEngine.js';
import { enqueueOfflineEvent } from '../offline/syncManager.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let studyAudioEl = null;
let studyAudioUrl = null;
let studyPlaybackToken = 0;

function stopStudyAudio() {
  studyPlaybackToken += 1;
  if (studyAudioEl) {
    try { studyAudioEl.pause(); studyAudioEl.currentTime = 0; } catch (_) {}
    studyAudioEl = null;
  }
  if (studyAudioUrl) {
    URL.revokeObjectURL(studyAudioUrl);
    studyAudioUrl = null;
  }
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    try { window.speechSynthesis.cancel(); } catch (_) {}
  }
}

function splitLessonSpeechChunks(text, maxLen = 820) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];
  const sentences = clean.split(/(?<=[.!?।॥])\s+/);
  const chunks = [];
  let buf = '';
  for (const s of sentences) {
    if (!s) continue;
    if (s.length > maxLen) {
      if (buf) { chunks.push(buf.trim()); buf = ''; }
      for (let i = 0; i < s.length; i += maxLen) chunks.push(s.slice(i, i + maxLen).trim());
      continue;
    }
    if ((buf ? `${buf} ${s}` : s).length > maxLen) {
      if (buf) chunks.push(buf.trim());
      buf = s;
    } else {
      buf = buf ? `${buf} ${s}` : s;
    }
  }
  if (buf) chunks.push(buf.trim());
  return chunks;
}

function base64WavToUrl(base64, mimeType = 'audio/wav') {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}

async function speakStudyText(text, rate = 1, { rootEl = null, listenBtn = null } = {}) {
  const activeLang = getActiveSiteLanguage() || 'en';
  let speakSource = '';
  if (rootEl) {
    const clone = rootEl.querySelector('.lesson-card')?.cloneNode(true);
    if (clone) {
      clone.querySelectorAll('svg, canvas, pre, button, select, .lesson-footer-bar').forEach((n) => n.remove());
      speakSource = String(clone.textContent || '').replace(/\s+/g, ' ').trim();
    }
  }
  let clean = (speakSource && speakSource.length > 25 ? speakSource : String(text || '')).trim();
  if (!clean) return;

  if (studyPlaybackToken > 0 && studyAudioEl && !studyAudioEl.paused) {
    stopStudyAudio();
    if (listenBtn) listenBtn.textContent = 'Listen';
    return;
  }

  stopStudyAudio();
  const myToken = studyPlaybackToken;
  if (listenBtn) listenBtn.textContent = 'Stop Audio';

  // If user chose a regional language and the script isn't yet translated into that script, translate once
  if (activeLang !== 'en' && !/[^\x00-\x7F]/.test(clean.slice(0, 120)) && navigator.onLine !== false) {
    try {
      const trRes = await apiRequest('/translate/batch', {
        method: 'POST',
        body: JSON.stringify({ texts: [clean.slice(0, 1800)], targetLanguage: activeLang, sourceLanguage: 'en', pageContext: 'student-lesson' })
      });
      if (trRes?.data?.translations?.[0]) clean = trRes.data.translations[0];
    } catch (_) {}
  }

  const chunks = splitLessonSpeechChunks(clean.slice(0, 3200), 820);
  if (navigator.onLine !== false && chunks.length) {
    try {
      for (const chunk of chunks) {
        if (myToken !== studyPlaybackToken) return;
        const res = await apiRequest('/tutor/voice/synthesize', {
          method: 'POST',
          body: JSON.stringify({ text: chunk, language: activeLang, pace: rate || 1 })
        });
        if (myToken !== studyPlaybackToken) return;
        const b64 = res.data?.audioBase64;
        if (!b64) continue;
        if (studyAudioUrl) URL.revokeObjectURL(studyAudioUrl);
        studyAudioUrl = base64WavToUrl(b64, res.data?.mimeType || 'audio/wav');
        const audio = new Audio(studyAudioUrl);
        studyAudioEl = audio;
        await new Promise((resolve) => {
          audio.onended = () => resolve();
          audio.onerror = () => resolve();
          audio.play().catch(() => resolve());
        });
      }
      if (myToken === studyPlaybackToken && listenBtn) listenBtn.textContent = 'Listen';
      return;
    } catch (_) {
      // Fallback safely to browser synthesis below if Sarvam is unavailable
    }
  }

  if (myToken !== studyPlaybackToken) return;
  if (window.speechSynthesis) {
    const u = new SpeechSynthesisUtterance(clean.slice(0, 2000));
    u.rate = rate || 1;
    u.onend = () => { if (listenBtn) listenBtn.textContent = 'Listen'; };
    window.speechSynthesis.speak(u);
  } else if (listenBtn) {
    listenBtn.textContent = 'Listen';
  }
}

function scrollLessonTop(root) {
  try {
    if (root && typeof root.scrollIntoView === 'function') {
      root.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  } catch (_) {}
}

function formatStatusBadge(st) {
  if (st.passed) {
    return `<span class="status-badge status-badge--active">Completed · ${st.bestScorePct ?? 100}%</span>`;
  }
  if (st.lessonStatus === 'remediation_needed') {
    return `<span class="status-badge status-badge--warning">Needs Review</span>`;
  }
  if (st.lessonStatus === 'in_progress' || st.lessonStatus === 'quiz_ready') {
    return `<span class="status-badge status-badge--warning">In Progress</span>`;
  }
  return `<span class="status-badge">Not Started</span>`;
}

/**
 * Clean, Focused, Responsive Student Learning Player:
 * - Opens cleanly at the top of the screen with balanced typography and whitespace.
 * - Shows ONE primary CNV-matched representation per subtopic.
 * - Explains briefly why the format matched the student's CNV scores.
 * - Optional "Try another explanation" without forcing multiple formats.
 * - Mandatory subtopic quiz gate + remediation + persistent chapter progress tracking.
 */
export function initStudentChapterReader(containerId, { userId = null, onOpenTutor = null } = {}) {
  const root = document.getElementById(containerId);
  if (!root) return { renderChapterList: () => {}, openChapter: async () => {}, openSubtopic: async () => {} };

  let currentChapters = [];
  let userTextScale = null;
  let userContrast = null;

  window.addEventListener('saarth:site-language-changed', (ev) => {
    const el = document.getElementById(`${containerId}-lesson-lang`);
    if (el && ev?.detail?.language) el.value = ev.detail.language;
  });

  async function getLocalChapterOverlay(docId) {
    if (!userId || !docId) return null;
    return idbGet('localProgress', makeStorageKey(userId, `chapter::${docId}`));
  }

  async function saveLocalChapterOverlay(docId, overlay) {
    if (!userId || !docId) return;
    await idbPut('localProgress', {
      storageKey: makeStorageKey(userId, `chapter::${docId}`),
      ownerUserId: String(userId),
      kind: 'chapter_progress',
      documentId: String(docId),
      ...overlay,
      updatedAt: new Date().toISOString()
    });
  }

  async function renderChapterList(chapters) {
    currentChapters = chapters || [];
    const dlList = userId ? await getDownloadedPackages(userId).catch(() => []) : [];
    const dlSet = new Set(dlList.filter((d) => d.packageType === 'chapter').map((d) => d.contentId));
    const cap = getCapabilitySnapshot();

    const visibleChapters = cap.level === 'offline'
      ? currentChapters.filter((ch) => dlSet.has(String(ch.documentId)))
      : currentChapters;

    if (!visibleChapters.length) {
      root.innerHTML = cap.level === 'offline'
        ? '<p class="form-hint">You are in Device Offline mode. Download a chapter when online to read it here without internet.</p>'
        : '<p class="form-hint">Teacher-uploaded chapters for your enrolled classes will appear here once published.</p>';
      return;
    }

    root.innerHTML = visibleChapters.map((ch) => {
      const ready = ch.processingStatus === 'completed';
      const total = ch.subtopicCount || 0;
      const done = ch.completedSubtopics || 0;
      const pct = ch.progressPct || 0;
      const isDownloaded = dlSet.has(String(ch.documentId));

      return `
        <div class="portal-row" style="gap:0.75rem;">
          <div style="flex:1; min-width:210px;">
            <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
              <strong>${escapeHtml(ch.title)}</strong>
              ${!ready ? `<span class="status-badge status-badge--warning">${escapeHtml(ch.processingStatus)}</span>` : ''}
            </div>
            <div class="form-hint" style="margin-top:0.2rem;">
              ${escapeHtml(ch.subject || 'General')} · ${escapeHtml(ch.gradeOrLevel || '')}
              ${ch.targetClasses?.length ? ` · ${escapeHtml(ch.targetClasses.join(', '))}` : ''}
            </div>
            ${ready && total > 0 ? `
              <div class="chapter-progress-inline">
                <div class="assess-progress-track chapter-progress-bar" aria-label="Chapter completion">
                  <div class="assess-progress-fill" style="width:${pct}%;"></div>
                </div>
                <span class="chapter-progress-pct">${ch.isChapterCompleted ? '100% Complete' : `${pct}% · ${done}/${total}`}</span>
              </div>
            ` : ''}
          </div>
          <div style="display:flex; gap:0.4rem; align-items:center; flex-wrap:wrap;">
            ${ready && userId && cap.level !== 'offline' ? `
              <button type="button" class="btn btn--ghost btn--sm" data-dl-chapter="${escapeHtml(ch.documentId)}">
                ${isDownloaded ? 'Refresh Offline' : 'Download Offline'}
              </button>
            ` : ''}
            ${ready
              ? `<button type="button" class="btn btn--primary btn--sm" data-open-chapter="${escapeHtml(ch.documentId)}">${done > 0 && !ch.isChapterCompleted ? 'Resume Chapter →' : 'Open Chapter →'}</button>`
              : `<span class="form-hint">Processing...</span>`}
          </div>
        </div>
      `;
    }).join('');

    root.querySelectorAll('[data-open-chapter]').forEach((btn) => {
      btn.addEventListener('click', () => openChapter(btn.dataset.openChapter));
    });
    root.querySelectorAll('[data-dl-chapter]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = 'Downloading...';
        try {
          await downloadLearningPackage({ userId, packageType: 'chapter', contentId: btn.dataset.dlChapter });
          await renderChapterList(currentChapters);
        } catch (err) {
          btn.disabled = false;
          btn.textContent = 'Retry Download';
          root.insertAdjacentHTML('afterbegin', `<div class="alert alert--error">${escapeHtml(err.message)}</div>`);
        }
      });
    });
  }

  function renderChapterCompletionBanner(chapterTitle, chapterProgress) {
    const subs = chapterProgress?.subtopicProgress || [];
    return `
      <div class="portal-block stack-md" style="border:2px solid #86efac; background:#f0fdf4;">
        <div>
          <span class="status-badge status-badge--active">Chapter Completed · 100%</span>
          <h3 style="margin:0.4rem 0 0.2rem;">${escapeHtml(chapterTitle)} Complete</h3>
          <p class="form-hint" style="margin:0;">All ${chapterProgress.completedSubtopics} subtopic quizzes passed · Average score: ${chapterProgress.averageBestScorePct || 100}%.</p>
        </div>
        ${subs.length ? `
          <div class="stack-sm">
            ${subs.map((s) => `
              <div class="portal-row" style="background:#ffffff;">
                <span><strong>${s.order}. ${escapeHtml(s.sectionCode ? s.sectionCode + ' ' : '')}${escapeHtml(s.title)}</strong></span>
                <span class="status-badge status-badge--active">Passed · ${s.bestScorePct ?? 100}%</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
        <div>
          <button type="button" id="${containerId}-comp-back-list" class="btn btn--primary btn--sm">← Back to All Chapters</button>
        </div>
      </div>
    `;
  }

  async function buildOfflineWorkspaceData(docId) {
    const pkg = userId ? await getDownloadedChapterContent(userId, docId) : null;
    if (!pkg) return null;
    const overlay = (await getLocalChapterOverlay(docId)) || { subtopics: {} };
    const subs = pkg.subtopics || [];
    const subtopicProgress = subs.map((st, idx) => {
      const base = st.progressSnapshot || { lessonStatus: 'not_started', quizState: { passed: false, bestScorePct: 0 } };
      const ov = overlay.subtopics?.[st.subtopicId] || {};
      const passed = Boolean(ov.passed ?? base.quizState?.passed);
      return {
        order: idx + 1,
        subtopicId: st.subtopicId,
        sectionCode: st.sectionCode || '',
        title: st.title,
        lessonStatus: passed ? 'completed' : (ov.lessonStatus || base.lessonStatus || 'not_started'),
        passed,
        bestScorePct: Math.max(Number(base.quizState?.bestScorePct || 0), Number(ov.bestScorePct || 0))
      };
    });
    const completed = subtopicProgress.filter((s) => s.passed).length;
    const total = subs.length;
    const resume = subtopicProgress.find((s) => !s.passed);
    return {
      isOfflinePackage: true,
      contentVersion: pkg.contentVersion,
      document: { _id: pkg.contentId, title: pkg.title, educationalMetadata: { subject: pkg.subject, gradeOrLevel: pkg.gradeOrLevel } },
      chapter: { title: pkg.title },
      subtopics: subs,
      chapterProgress: {
        totalSubtopics: total,
        completedSubtopics: completed,
        progressPct: total > 0 ? Math.round((completed / total) * 100) : 0,
        isChapterCompleted: total > 0 && completed === total,
        resumeSubtopicId: resume?.subtopicId || subs[0]?.subtopicId || null,
        subtopicProgress
      },
      packageData: pkg
    };
  }

  async function openChapter(docId) {
    root.innerHTML = '<p class="form-hint">Loading chapter...</p>';
    scrollLessonTop(root);
    try {
      const cap = getCapabilitySnapshot();
      let workspaceData = null;
      if (cap.level === 'offline') {
        workspaceData = await buildOfflineWorkspaceData(docId);
      } else {
        try {
          const res = await apiRequest(`/documents/${docId}/chapter-workspace`);
          workspaceData = res.data;
        } catch (netErr) {
          workspaceData = await buildOfflineWorkspaceData(docId);
          if (!workspaceData) throw netErr;
        }
      }
      if (!workspaceData) {
        throw new Error('This chapter is not downloaded for offline viewing yet.');
      }
      const { document: doc, chapter, subtopics = [], chapterProgress = null } = workspaceData;
      const progMap = new Map((chapterProgress?.subtopicProgress || []).map((p) => [p.subtopicId, p]));
      const total = chapterProgress?.totalSubtopics ?? subtopics.length;
      const done = chapterProgress?.completedSubtopics ?? 0;
      const pct = chapterProgress?.progressPct ?? 0;
      const chapterTitle = chapter?.title || doc?.title;

      root.innerHTML = `
        <div class="lesson-shell stack-md">
          <div class="lesson-topbar">
            <button type="button" id="${containerId}-back-list" class="btn btn--ghost btn--sm">← All Chapters</button>
            <div style="display:flex; align-items:center; gap:0.6rem; flex-wrap:wrap;">
              <div class="lesson-progress-inline">
                <span>${done} / ${total} Completed (${pct}%)</span>
                <div class="assess-progress-track" style="width:120px;">
                  <div class="assess-progress-fill" style="width:${pct}%;"></div>
                </div>
              </div>
              ${onOpenTutor ? `<button type="button" id="${containerId}-ch-tutor" class="btn btn--secondary btn--sm">Ask AI Tutor</button>` : ''}
            </div>
          </div>

          <div>
            <h2 style="margin:0 0 0.25rem; font-size:1.35rem;">${escapeHtml(chapterTitle)}</h2>
            <p class="form-hint" style="margin:0;">${escapeHtml(doc?.educationalMetadata?.subject || '')} · ${total} Subtopics</p>
          </div>

          ${chapterProgress?.resumeSubtopicId && !chapterProgress?.isChapterCompleted ? `
            <div>
              <button type="button" id="${containerId}-resume-ch" class="btn btn--primary btn--sm">Resume Next Subtopic →</button>
            </div>
          ` : ''}

          ${chapterProgress?.isChapterCompleted ? renderChapterCompletionBanner(chapterTitle, chapterProgress) : ''}

          <div class="stack-sm">
            ${subtopics.length ? subtopics.map((st, idx) => {
              const pInfo = progMap.get(st.subtopicId) || { lessonStatus: 'not_started', passed: false };
              const ctaLabel = pInfo.passed
                ? 'Review'
                : (pInfo.lessonStatus === 'remediation_needed'
                    ? 'Review & Retry →'
                    : (pInfo.lessonStatus === 'in_progress' || pInfo.lessonStatus === 'quiz_ready' ? 'Resume →' : 'Start Lesson →'));
              return `
                <div class="portal-row">
                  <div style="flex:1; min-width:200px;">
                    <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                      <strong>${idx + 1}. ${escapeHtml(st.sectionCode ? st.sectionCode + ' ' : '')}${escapeHtml(st.title)}</strong>
                      ${formatStatusBadge(pInfo)}
                    </div>
                    <div class="form-hint" style="margin-top:0.2rem;">${escapeHtml(st.overview || '')} (pp. ${st.pageStart || 1}–${st.pageEnd || 1})</div>
                  </div>
                  <button type="button" class="btn ${pInfo.passed ? 'btn--ghost' : 'btn--primary'} btn--sm" data-open-sub="${escapeHtml(st.subtopicId)}">${ctaLabel}</button>
                </div>
              `;
            }).join('') : '<p class="form-hint">No subtopics extracted yet for this chapter.</p>'}
          </div>
        </div>
      `;

      document.getElementById(`${containerId}-back-list`)?.addEventListener('click', () => renderChapterList(currentChapters));
      document.getElementById(`${containerId}-ch-tutor`)?.addEventListener('click', () => {
        if (onOpenTutor) {
          onOpenTutor({
            documentId: docId,
            chapterTitle,
            subject: doc?.educationalMetadata?.subject || null,
            subtopicId: chapterProgress?.resumeSubtopicId || subtopics[0]?.subtopicId || null,
            subtopicTitle: (subtopics.find((s) => s.subtopicId === (chapterProgress?.resumeSubtopicId || subtopics[0]?.subtopicId)) || subtopics[0])?.title || null
          });
        }
      });
      document.getElementById(`${containerId}-comp-back-list`)?.addEventListener('click', () => renderChapterList(currentChapters));
      document.getElementById(`${containerId}-resume-ch`)?.addEventListener('click', () => openAdaptedSubtopic(docId, chapterProgress.resumeSubtopicId));
      root.querySelectorAll('[data-open-sub]').forEach((btn) => {
        btn.addEventListener('click', () => openAdaptedSubtopic(docId, btn.dataset.openSub));
      });
    } catch (err) {
      root.innerHTML = `<div class="alert alert--error">${escapeHtml(err.message)}</div>`;
    }
  }

  async function openAdaptedSubtopic(docId, subtopicId, requestedBlockId = null) {
    root.innerHTML = '<p class="form-hint">Loading personalized lesson...</p>';
    scrollLessonTop(root);
    try {
      const cap = getCapabilitySnapshot();
      let subData = null;

      const buildOfflineSubtopicData = async () => {
        const ws = await buildOfflineWorkspaceData(docId);
        if (!ws) return null;
        const st = (ws.subtopics || []).find((s) => s.subtopicId === subtopicId);
        if (!st) return null;
        const blocks = st.blocks || [];
        const overlay = (await getLocalChapterOverlay(docId)) || { subtopics: {} };
        const stOv = overlay.subtopics?.[subtopicId] || {};
        const targetId = requestedBlockId || stOv.activeBlockId || st.primaryBlockId || blocks[0]?.blockId;
        const activeBlock = blocks.find((b) => b.blockId === targetId) || blocks[0];
        const passed = Boolean(stOv.passed ?? st.progressSnapshot?.quizState?.passed);
        return {
          isOfflinePackage: true,
          contentVersion: ws.contentVersion,
          breadcrumb: { chapterTitle: ws.chapter.title, subtopicTitle: st.title },
          subtopic: st,
          learningBlocks: activeBlock ? [activeBlock] : [],
          studentAdaptation: { preferredModality: st.primaryFormat || activeBlock?.format || 'summary' },
          cnvPersonalization: st.cnvPersonalization || null,
          alternativeBlocksAvailable: blocks.filter((b) => b.blockId !== activeBlock?.blockId).map((b) => ({
            blockId: b.blockId,
            format: b.format,
            title: b.title,
            isPrimaryRecommendation: b.blockId === st.primaryBlockId
          })),
          primaryBlockMeta: {
            format: st.primaryFormat || activeBlock?.format || 'summary',
            isViewingPrimary: !activeBlock || activeBlock.blockId === st.primaryBlockId
          },
          quizState: {
            passed,
            bestScorePct: Math.max(Number(st.progressSnapshot?.quizState?.bestScorePct || 0), Number(stOv.bestScorePct || 0))
          },
          chapterProgress: ws.chapterProgress,
          awaitingTeacherApproval: false,
          draftBlockCount: 0
        };
      };

      if (cap.level === 'offline') {
        subData = await buildOfflineSubtopicData();
      } else {
        try {
          const qs = requestedBlockId ? `?adapt=true&blockId=${encodeURIComponent(requestedBlockId)}` : '?adapt=true';
          const res = await apiRequest(`/documents/${docId}/subtopics/${encodeURIComponent(subtopicId)}${qs}`);
          subData = res.data;
        } catch (netErr) {
          subData = await buildOfflineSubtopicData();
          if (!subData) throw netErr;
        }
      }
      if (!subData) {
        throw new Error('This subtopic is not available offline. Download the chapter while connected.');
      }

      const {
        breadcrumb,
        subtopic,
        learningBlocks = [],
        studentAdaptation = {},
        cnvPersonalization = null,
        alternativeBlocksAvailable = [],
        primaryBlockMeta = {},
        quizState = {},
        chapterProgress = null,
        awaitingTeacherApproval = false,
        draftBlockCount = 0
      } = subData;
      setSarthiAppState('chapterReader', {
        documentId: docId,
        subtopicId,
        blockId: learningBlocks[0]?.blockId || null,
        title: subtopic?.title || '',
        primaryFormat: primaryBlockMeta?.format || learningBlocks[0]?.format || ''
      });

      if (awaitingTeacherApproval && learningBlocks.length === 0) {
        root.innerHTML = `
          <div class="lesson-shell stack-md">
            <div class="lesson-topbar">
              <button type="button" id="${containerId}-back-ch" class="btn btn--ghost btn--sm">← Back to Chapter</button>
            </div>
            <div class="portal-block stack-sm">
              <h3>${escapeHtml(breadcrumb.subtopicTitle)}</h3>
              <p class="form-hint">Your teacher generated ${draftBlockCount} learning block(s) for this subtopic and is reviewing them before publishing.</p>
            </div>
          </div>
        `;
        document.getElementById(`${containerId}-back-ch`)?.addEventListener('click', () => openChapter(docId));
        return;
      }

      const b = learningBlocks[0];
      if (!b) {
        root.innerHTML = `
          <div class="lesson-shell stack-md">
            <div class="lesson-topbar">
              <button type="button" id="${containerId}-back-ch" class="btn btn--ghost btn--sm">← Back to Chapter</button>
            </div>
            <div class="portal-block"><p>${escapeHtml(subtopic.detailedExplanation || subtopic.overview)}</p></div>
          </div>
        `;
        document.getElementById(`${containerId}-back-ch`)?.addEventListener('click', () => openChapter(docId));
        return;
      }

      const flags = studentAdaptation.flags || {};
      const largeOn = userTextScale !== null ? userTextScale : Boolean(flags.comfortableText);
      const contrastOn = userContrast !== null ? userContrast : Boolean(flags.highContrast);
      const ap = b.adaptedPresentation || {};
      const chunkOn = Boolean(flags.chunkedReading);
      const chDone = chapterProgress?.completedSubtopics || 0;
      const chTotal = chapterProgress?.totalSubtopics || 0;
      const chPct = chapterProgress?.progressPct || 0;

      const renderedBlockHtml = renderLearningBlockContent(b, {
        docId,
        mode: 'student',
        adaptedPresentation: ap,
        chunked: chunkOn
      });

      const topCnvLine = (cnvPersonalization?.topCnvFocus || []).slice(0, 2).join(' · ');
      const tutorSummary = cnvPersonalization?.tutorSummary || '';

      root.innerHTML = `
        <div class="lesson-shell ${largeOn ? 'assess-large' : ''} ${contrastOn ? 'assess-contrast' : ''}">
          <div class="lesson-topbar">
            <button type="button" id="${containerId}-back-ch" class="btn btn--ghost btn--sm">← ${escapeHtml(breadcrumb.chapterTitle)}</button>
            <div class="lesson-progress-inline">
              <span>${chDone}/${chTotal} Complete · ${chPct}%</span>
              <div class="assess-progress-track" style="width:96px;" aria-label="Chapter progress">
                <div class="assess-progress-fill" style="width:${chPct}%;"></div>
              </div>
            </div>
            <div class="lesson-topbar-utils">
              <label class="sr-only" for="${containerId}-lesson-lang">Explain lesson in language</label>
              <select id="${containerId}-lesson-lang" class="form-select" data-no-site-translate="true" style="width:auto; max-width:155px; padding:0.28rem 0.5rem; font-size:0.8rem;" title="Explain &amp; listen in regional language">
                ${(APP_CONFIG.languages || []).map((l) => `
                  <option value="${escapeHtml(l.code)}" ${getActiveSiteLanguage() === l.code ? 'selected' : ''}>${escapeHtml(l.nativeLabel || l.label)}</option>
                `).join('')}
              </select>
              <button type="button" id="${containerId}-tog-text" class="btn btn--ghost btn--sm" title="Toggle text size">${largeOn ? 'Standard' : 'Larger Text'}</button>
              <button type="button" id="${containerId}-tog-contrast" class="btn btn--ghost btn--sm" title="Toggle contrast">${contrastOn ? 'Normal' : 'Contrast'}</button>
              <button type="button" id="${containerId}-listen-blk" class="btn btn--secondary btn--sm">Listen</button>
              ${onOpenTutor ? `<button type="button" id="${containerId}-sub-tutor" class="btn btn--primary btn--sm">AI Tutor</button>` : ''}
            </div>
          </div>

          <article class="lesson-card stack-md">
            <header class="lesson-card-head">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                <span class="status-badge status-badge--warning">${escapeHtml((b.format || 'lesson').replace(/_/g, ' '))}${primaryBlockMeta?.isViewingPrimary ? ' · Personalized Match' : ' · Alternative Format'}</span>
                <span class="form-hint">pp. ${escapeHtml(subtopic.pageStart || 1)}–${escapeHtml(subtopic.pageEnd || 1)}${quizState?.passed ? ` · Quiz Passed (${quizState.bestScorePct}%)` : ''}</span>
              </div>
              <h2 class="lesson-title">${escapeHtml(b.title)}</h2>
              ${b.learningObjective ? `<p class="lesson-goal">${escapeHtml(b.learningObjective)}</p>` : ''}
              ${(topCnvLine || tutorSummary) ? `
                <div class="lesson-cnv-strip">
                  ${primaryBlockMeta?.isViewingPrimary === false
                    ? `<strong>Alternative Format (${escapeHtml((b.format || '').replace(/_/g, ' '))}):</strong> <span>Showing all concepts in this modality. Your primary CNV match (${escapeHtml(topCnvLine || 'Profile')}) is <em>${escapeHtml((primaryBlockMeta.format || '').replace(/_/g, ' '))}</em>.</span>`
                    : `${topCnvLine ? `<strong>CNV Focus (${escapeHtml(topCnvLine)}):</strong> ` : ''}<span>${escapeHtml(tutorSummary)}</span>`}
                </div>
              ` : ''}
            </header>

            <div class="lesson-body">
              ${renderedBlockHtml}
            </div>

            <footer class="lesson-footer-bar">
              <div class="lesson-footer-alt">
                ${alternativeBlocksAvailable.length ? `
                  <label class="form-hint" for="${containerId}-alt-select" style="white-space:nowrap;">Other formats:</label>
                  <select id="${containerId}-alt-select" class="form-select" aria-label="Try another explanation">
                    <option value="">Try another explanation (optional)...</option>
                    ${alternativeBlocksAvailable.map((alt) => `
                      <option value="${escapeHtml(alt.blockId)}">${escapeHtml((alt.format || '').replace(/_/g, ' '))}${alt.isPrimaryRecommendation ? ' (Recommended)' : ''}: ${escapeHtml(alt.title)}</option>
                    `).join('')}
                  </select>
                ` : '<span></span>'}
              </div>
              <button type="button" id="${containerId}-go-quiz" class="btn btn--primary">${quizState?.passed ? 'Retake Subtopic Quiz →' : 'Continue to Quiz →'}</button>
            </footer>
          </article>
        </div>
      `;

      bindBlockInteractions(root, { onSpeakText: (t, r) => speakStudyText(t, r, { rootEl: root }) });

      document.getElementById(`${containerId}-lesson-lang`)?.addEventListener('change', (ev) => {
        stopStudyAudio();
        setSiteLanguage(ev.target.value);
      });
      document.getElementById(`${containerId}-back-ch`)?.addEventListener('click', () => {
        stopStudyAudio();
        openChapter(docId);
      });
      document.getElementById(`${containerId}-tog-text`)?.addEventListener('click', () => {
        userTextScale = !largeOn;
        openAdaptedSubtopic(docId, subtopicId, b.blockId);
      });
      document.getElementById(`${containerId}-tog-contrast`)?.addEventListener('click', () => {
        userContrast = !contrastOn;
        openAdaptedSubtopic(docId, subtopicId, b.blockId);
      });
      const listenBtn = document.getElementById(`${containerId}-listen-blk`);
      listenBtn?.addEventListener('click', () =>
        speakStudyText(ap.audioNarrationText || b.audioReadyScript || b.explanation, ap.suggestedAudioRate || 1, { rootEl: root, listenBtn })
      );
      document.getElementById(`${containerId}-sub-tutor`)?.addEventListener('click', () => {
        if (onOpenTutor) {
          onOpenTutor({
            documentId: docId,
            chapterTitle: breadcrumb.chapterTitle,
            subtopicId,
            subtopicTitle: breadcrumb.subtopicTitle,
            blockId: b.blockId,
            blockFormat: b.format,
            conceptId: b.linkedConceptIds?.[0] || null
          });
        }
      });

      document.getElementById(`${containerId}-alt-select`)?.addEventListener('change', async (ev) => {
        const altId = ev.target.value;
        if (!altId) return;
        const curOverlay = (await getLocalChapterOverlay(docId)) || { subtopics: {} };
        curOverlay.subtopics = curOverlay.subtopics || {};
        curOverlay.subtopics[subtopicId] = { ...(curOverlay.subtopics[subtopicId] || {}), activeBlockId: altId };
        await saveLocalChapterOverlay(docId, curOverlay);

        const capNow = getCapabilitySnapshot();
        let syncedDirectly = false;
        if (capNow.level !== 'offline') {
          try {
            await apiRequest(`/documents/${docId}/subtopics/${encodeURIComponent(subtopicId)}/progress`, {
              method: 'POST',
              body: JSON.stringify({ action: 'switch_block', blockId: altId })
            });
            syncedDirectly = true;
          } catch (_) {}
        }
        if (!syncedDirectly && userId) {
          await enqueueOfflineEvent({
            userId,
            eventType: 'SUBTOPIC_PROGRESS',
            targetId: docId,
            contentVersion: subData.contentVersion || '',
            payload: { documentId: docId, subtopicId, action: 'switch_block', blockId: altId }
          }).catch(() => {});
        }
        await openAdaptedSubtopic(docId, subtopicId, altId);
      });

      document.getElementById(`${containerId}-go-quiz`)?.addEventListener('click', async () => {
        const capNow = getCapabilitySnapshot();
        let syncedDirectly = false;
        if (capNow.level !== 'offline') {
          try {
            await apiRequest(`/documents/${docId}/subtopics/${encodeURIComponent(subtopicId)}/progress`, {
              method: 'POST',
              body: JSON.stringify({ action: 'ready_for_quiz' })
            });
            syncedDirectly = true;
          } catch (_) {}
        }
        if (!syncedDirectly && userId) {
          await enqueueOfflineEvent({
            userId,
            eventType: 'SUBTOPIC_PROGRESS',
            targetId: docId,
            contentVersion: subData.contentVersion || '',
            payload: { documentId: docId, subtopicId, action: 'ready_for_quiz' }
          }).catch(() => {});
        }
        await openSubtopicQuiz(docId, subtopicId, breadcrumb.chapterTitle);
      });
    } catch (err) {
      root.innerHTML = `<div class="alert alert--error">${escapeHtml(err.message)}</div>`;
    }
  }

  async function openSubtopicQuiz(docId, subtopicId, chapterTitle = '') {
    root.innerHTML = '<p class="form-hint">Loading quiz...</p>';
    scrollLessonTop(root);
    try {
      const cap = getCapabilitySnapshot();
      const wsOffline = userId ? await buildOfflineWorkspaceData(docId) : null;
      const offlineSub = wsOffline?.subtopics?.find((s) => s.subtopicId === subtopicId) || null;
      let quizPayload = null;
      let isOfflineQuiz = false;

      if (cap.level === 'offline') {
        if (!offlineSub?.quizDefinition) throw new Error('Quiz not available offline. Download this chapter while online.');
        const ov = (await getLocalChapterOverlay(docId))?.subtopics?.[subtopicId] || {};
        quizPayload = {
          ...offlineSub.quizDefinition,
          passed: Boolean(ov.passed ?? offlineSub.progressSnapshot?.quizState?.passed),
          bestScorePct: Math.max(Number(offlineSub.progressSnapshot?.quizState?.bestScorePct || 0), Number(ov.bestScorePct || 0))
        };
        isOfflineQuiz = true;
      } else {
        try {
          const res = await apiRequest(`/documents/${docId}/subtopics/${encodeURIComponent(subtopicId)}/quiz`);
          quizPayload = res.data;
        } catch (netErr) {
          if (!offlineSub?.quizDefinition) throw netErr;
          const ov = (await getLocalChapterOverlay(docId))?.subtopics?.[subtopicId] || {};
          quizPayload = {
            ...offlineSub.quizDefinition,
            passed: Boolean(ov.passed ?? offlineSub.progressSnapshot?.quizState?.passed),
            bestScorePct: Math.max(Number(offlineSub.progressSnapshot?.quizState?.bestScorePct || 0), Number(ov.bestScorePct || 0))
          };
          isOfflineQuiz = true;
        }
      }

      const { subtopicTitle, passingThreshold = 60, bestScorePct = 0, passed = false, questions = [] } = quizPayload;

      root.innerHTML = `
        <div class="lesson-shell stack-md">
          <div class="lesson-topbar">
            <button type="button" id="${containerId}-quiz-back-lesson" class="btn btn--ghost btn--sm">← Back to Lesson</button>
            <button type="button" id="${containerId}-quiz-to-ch" class="btn btn--ghost btn--sm">Chapter Overview</button>
          </div>

          <div class="lesson-card stack-md">
            <div>
              <span class="status-badge status-badge--warning">Subtopic Check · Pass ≥ ${passingThreshold}%</span>
              <h2 class="lesson-title" style="margin-top:0.35rem;">Quiz: ${escapeHtml(subtopicTitle)}</h2>
              <p class="form-hint" style="margin:0;">${passed ? `Previously passed (${bestScorePct}%). You can retry anytime to improve.` : 'Pass this short quiz to mark the subtopic complete.'}</p>
            </div>

            <form id="${containerId}-quiz-form" class="stack-md">
              ${questions.map((q, idx) => `
                <div class="blk-quiz-card stack-sm">
                  <div><strong>Q${idx + 1}.</strong> ${escapeHtml(q.questionText)}</div>
                  ${(q.options || []).length >= 2 ? `
                    <div class="stack-sm">
                      ${q.options.map((opt) => `
                        <label class="blk-quiz-opt">
                          <input type="radio" name="subquiz_q_${idx}" value="${escapeHtml(opt)}" required />
                          <span>${escapeHtml(opt)}</span>
                        </label>
                      `).join('')}
                    </div>
                  ` : `<input type="text" class="form-input" name="subquiz_q_${idx}" required placeholder="Enter your answer..." />`}
                  ${q.hint ? `<button type="button" class="btn btn--ghost btn--sm" data-sq-hint="${idx}" style="align-self:flex-start;">Show Hint</button><div class="portal-callout hidden" data-sq-hint-box="${idx}">${escapeHtml(q.hint)}</div>` : ''}
                </div>
              `).join('')}

              <div class="lesson-footer-bar">
                <span class="form-hint">${questions.length} question(s)</span>
                <button type="submit" class="btn btn--primary">Submit Quiz Answers </button>
              </div>
            </form>

            <div id="${containerId}-quiz-result" class="stack-md hidden"></div>
          </div>
        </div>
      `;

      document.getElementById(`${containerId}-quiz-back-lesson`)?.addEventListener('click', () => openAdaptedSubtopic(docId, subtopicId));
      document.getElementById(`${containerId}-quiz-to-ch`)?.addEventListener('click', () => openChapter(docId));

      root.querySelectorAll('[data-sq-hint]').forEach((hBtn) => {
        hBtn.addEventListener('click', () => {
          root.querySelector(`[data-sq-hint-box="${hBtn.dataset.sqHint}"]`)?.classList.toggle('hidden');
        });
      });

      document.getElementById(`${containerId}-quiz-form`)?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const form = ev.currentTarget;
        const answers = questions.map((_, idx) => {
          const checked = form.querySelector(`input[name="subquiz_q_${idx}"]:checked`);
          const textInput = form.querySelector(`input[type="text"][name="subquiz_q_${idx}"]`);
          return { questionIndex: idx, answer: checked ? checked.value : (textInput ? textInput.value : '') };
        });

        try {
          let out = null;
          let savedLocallyOnly = false;
          const capSubmit = getCapabilitySnapshot();

          const handleOfflineQuizSubmit = async () => {
            if (!offlineSub?.quizDefinition) throw new Error('Offline quiz definition missing.');
            const graded = gradeOfflineSubtopicQuiz({
              quizDef: offlineSub.quizDefinition,
              answers,
              previousBestPct: bestScorePct,
              previousPassed: passed
            });
            const attemptId = `qa_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
            const curOverlay = (await getLocalChapterOverlay(docId)) || { subtopics: {} };
            curOverlay.subtopics = curOverlay.subtopics || {};
            curOverlay.subtopics[subtopicId] = {
              ...(curOverlay.subtopics[subtopicId] || {}),
              lessonStatus: graded.passed ? 'completed' : 'remediation_needed',
              passed: graded.subtopicCompleted,
              bestScorePct: graded.bestScorePct
            };
            await saveLocalChapterOverlay(docId, curOverlay);

            // Preserve full historical quiz attempt in IndexedDB
            if (userId) {
              await idbPut('quizAttempts', {
                attemptId,
                userId: String(userId),
                targetKey: `${docId}::${subtopicId}`,
                documentId: String(docId),
                subtopicId,
                contentVersion: wsOffline?.contentVersion || '',
                scorePct: graded.scorePct,
                passed: graded.passed,
                answers,
                submittedAt: new Date().toISOString(),
                syncStatus: 'pending'
              });
              await enqueueOfflineEvent({
                userId,
                eventType: 'SUBTOPIC_QUIZ_ATTEMPT',
                targetId: docId,
                contentVersion: wsOffline?.contentVersion || '',
                attemptId,
                payload: { documentId: docId, subtopicId, answers, contentVersion: wsOffline?.contentVersion || '' }
              });
            }

            const updatedWs = await buildOfflineWorkspaceData(docId);
            const nextSt = (updatedWs?.subtopics || []).find((s, idx) => idx > (updatedWs.subtopics || []).findIndex((x) => x.subtopicId === subtopicId));
            const remBlk = (offlineSub.blocks || []).find((b) => b.blockId !== offlineSub.primaryBlockId) || null;
            savedLocallyOnly = true;
            return {
              ...graded,
              chapterProgress: updatedWs?.chapterProgress || null,
              nextSubtopic: nextSt ? { subtopicId: nextSt.subtopicId, title: nextSt.title } : null,
              remediationBlock: remBlk ? { blockId: remBlk.blockId, format: remBlk.format } : null
            };
          };

          if (capSubmit.level === 'offline' || isOfflineQuiz) {
            out = await handleOfflineQuizSubmit();
          } else {
            try {
              const subRes = await apiRequest(`/documents/${docId}/subtopics/${encodeURIComponent(subtopicId)}/quiz/submit`, {
                method: 'POST',
                body: JSON.stringify({ answers })
              });
              out = subRes.data;
            } catch (_) {
              out = await handleOfflineQuizSubmit();
            }
          }

          const resBox = document.getElementById(`${containerId}-quiz-result`);
          form.classList.add('hidden');
          resBox.classList.remove('hidden');
          scrollLessonTop(root);
          if (savedLocallyOnly) {
            resBox.insertAdjacentHTML('beforebegin', '<div class="alert alert--success" style="margin-bottom:0.5rem;">Saved locally on this device and queued to synchronize once reconnected.</div>');
          }

          const feedbackHtml = (out.feedback || []).map((f) => `
            <div class="portal-callout">
              <div><strong>Q${f.questionIndex + 1}:</strong> ${f.isCorrect ? ' Correct' : ' Review'}</div>
              <div class="form-hint">${escapeHtml(f.feedback)}</div>
            </div>
          `).join('');

          if (out.passed) {
            const cp = out.chapterProgress || {};
            resBox.innerHTML = `
              <div class="portal-block stack-md" style="border:2px solid #86efac; background:#f0fdf4;">
                <div>
                  <span class="status-badge status-badge--active">Quiz Passed · ${out.scorePct}%</span>
                  <h3 style="margin:0.35rem 0 0.15rem;">"${escapeHtml(subtopicTitle)}" Completed</h3>
                  <p class="form-hint" style="margin:0;">Chapter Progress: ${cp.completedSubtopics || 0} of ${cp.totalSubtopics || 0} subtopics completed (${cp.progressPct || 0}%).</p>
                </div>
                <div class="stack-sm">${feedbackHtml}</div>
                <div class="lesson-footer-bar" style="border-top:none; padding-top:0;">
                  <button type="button" id="${containerId}-res-ch-ov" class="btn btn--ghost btn--sm">Chapter Overview</button>
                  ${out.nextSubtopic
                    ? `<button type="button" id="${containerId}-next-subtopic" class="btn btn--primary">Continue to Next Subtopic: ${escapeHtml(out.nextSubtopic.title)} →</button>`
                    : `<button type="button" id="${containerId}-view-ch-done" class="btn btn--primary">View Chapter Completion </button>`}
                </div>
              </div>
              ${cp.isChapterCompleted ? renderChapterCompletionBanner(chapterTitle || 'Chapter', cp) : ''}
            `;

            document.getElementById(`${containerId}-next-subtopic`)?.addEventListener('click', () =>
              openAdaptedSubtopic(docId, out.nextSubtopic.subtopicId)
            );
            document.getElementById(`${containerId}-view-ch-done`)?.addEventListener('click', () => openChapter(docId));
            document.getElementById(`${containerId}-res-ch-ov`)?.addEventListener('click', () => openChapter(docId));
            document.getElementById(`${containerId}-comp-back-list`)?.addEventListener('click', () => renderChapterList(currentChapters));
          } else {
            resBox.innerHTML = `
              <div class="portal-block stack-md" style="border:2px solid #fca5a5; background:#fef2f2;">
                <div>
                  <span class="status-badge status-badge--error">Score: ${out.scorePct}% (Need ${out.passingThreshold}% to Pass)</span>
                  <h3 style="margin:0.35rem 0 0.15rem;">Let's review this with another explanation</h3>
                  <p class="form-hint" style="margin:0;">Subtopic progress updates only after passing. Review the recommended explanation, then retry.</p>
                </div>
                <div class="stack-sm">${feedbackHtml}</div>
                <div class="lesson-footer-bar" style="border-top:none; padding-top:0;">
                  <button type="button" id="${containerId}-retry-quiz" class="btn btn--secondary">Retry Quiz</button>
                  ${out.remediationBlock
                    ? `<button type="button" id="${containerId}-go-remediate" class="btn btn--primary">Try Targeted Remediation (${escapeHtml((out.remediationBlock.format || '').replace(/_/g, ' '))}) →</button>`
                    : ''}
                </div>
              </div>
            `;

            document.getElementById(`${containerId}-go-remediate`)?.addEventListener('click', () =>
              openAdaptedSubtopic(docId, subtopicId, out.remediationBlock.blockId)
            );
            document.getElementById(`${containerId}-retry-quiz`)?.addEventListener('click', () =>
              openSubtopicQuiz(docId, subtopicId, chapterTitle)
            );
          }
        } catch (err) {
          root.insertAdjacentHTML('beforeend', `<div class="alert alert--error">${escapeHtml(err.message)}</div>`);
        }
      });
    } catch (err) {
      root.innerHTML = `<div class="alert alert--error">${escapeHtml(err.message)}</div>`;
    }
  }

  return {
    renderChapterList,
    openChapter,
    openSubtopic: openAdaptedSubtopic
  };
}
