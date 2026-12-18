import { apiRequest } from '../services/apiClient.js';
import { requirePortalSession } from '../core/authState.js';
import { initPortalShell, renderAvatar, bindProfileSettingsForm } from '../components/portalShell.js';
import { initUniversalAssessment } from '../components/universalAssessment.js';
import { initStudentChapterReader } from '../components/studentChapterReader.js';
import { initStudentAiTutor } from '../components/studentAiTutor.js';
import { initStudentDigitalLab } from '../components/studentDigitalLab.js';
import { initStudentSkillLab } from '../components/studentSkillLab.js';
import { initStudentNotesWidget } from '../components/studentNotesWidget.js';
import { APP_CONFIG } from '../config/appConfig.js';
import { saveRoleCachedDashboard, getAuthorizedOfflineUser } from '../offline/localDb.js';
import { getDownloadedPackages } from '../offline/downloadManager.js';

let assessmentEngine = null;
let chapterReader = null;
let aiTutor = null;
let digitalLab = null;
let skillLab = null;
let notesWidget = null;
let initialAssessmentRedirectHandled = false;

function showAlert(el, type, msg) {
  el.className = `alert alert--${type}`;
  el.textContent = msg;
  el.classList.remove('hidden');
}

async function loadStudentPortal() {
  const user = await requirePortalSession('student');
  if (!user) return;

  const sections = ['overview', 'labs', 'skills', 'tutor', 'classes', 'my-learning', 'progress', 'settings'];

  const portalLayout = document.querySelector('.portal-layout');

  const switchPortalSection = (section) => {
    sections.forEach((s) => {
      const el = document.getElementById(`section-${s}`);
      if (el) el.classList.toggle('hidden', s !== section);
    });
    if (portalLayout) portalLayout.classList.toggle('is-tutor-active', section === 'tutor');
    document.body.classList.toggle('is-tutor-fullscreen', section === 'tutor');
    document.querySelectorAll('.portal-nav button[data-section]').forEach((btn) => {
      btn.setAttribute('aria-current', btn.dataset.section === section ? 'page' : 'false');
    });
    if (section !== 'tutor' && aiTutor) {
      aiTutor.stopAudioPlayback();
    }
    if (section !== 'labs' && digitalLab) {
      digitalLab.stopLabMedia();
    }
    if (section !== 'skills' && skillLab) {
      skillLab.stopMedia();
    }
    if (section === 'tutor' && aiTutor) {
      aiTutor.loadOverview().catch(() => {});
    }
    if (section === 'labs' && digitalLab) {
      digitalLab.loadCatalog().catch(() => {});
    }
    if (section === 'skills' && skillLab) {
      skillLab.loadHome().catch(() => {});
    }
  };

  initPortalShell(user, switchPortalSection);
  notesWidget = initStudentNotesWidget(user, {
    getContextHint: () => {
      const h = document.querySelector('.portal-section:not(.hidden) h2, .portal-section:not(.hidden) h3')?.textContent?.trim();
      return h && !/welcome/i.test(h) ? h : 'Study Notes';
    },
    onNoteSaved: () => refreshDashboard(),
    onOpenLibraryTab: () => switchPortalSection('my-learning')
  });
  document.getElementById('btn-library-new-note')?.addEventListener('click', () => {
    notesWidget?.openDrawer();
  });
  digitalLab = initStudentDigitalLab('student-digital-lab-root', user.id);
  skillLab = initStudentSkillLab('student-skill-lab-root', user.id);
  aiTutor = initStudentAiTutor('student-ai-tutor-root', {
    userId: user.id,
    onOpenRecommendedBlock: async (docId, subtopicId, blockId) => {
      switchPortalSection('overview');
      await chapterReader.openSubtopic(docId, subtopicId, blockId);
    },
    onBackToLearning: async (ctx) => {
      switchPortalSection('overview');
      if (ctx?.documentId && ctx?.subtopicId) {
        await chapterReader.openSubtopic(ctx.documentId, ctx.subtopicId, ctx.blockId || null);
      }
    }
  });
  chapterReader = initStudentChapterReader('student-assigned-chapters', {
    userId: user.id,
    onOpenTutor: async (ctx) => {
      switchPortalSection('tutor');
      await aiTutor.openWithContext(ctx);
    }
  });

  window.addEventListener('saarthi:open-chapter', (ev) => {
    const docId = ev?.detail?.documentId;
    const subtopicId = ev?.detail?.subtopicId || null;
    if (docId && chapterReader) {
      switchPortalSection('overview');
      if (subtopicId) {
        chapterReader.openSubtopic(docId, subtopicId).catch(() => {});
      } else {
        chapterReader.openChapter(docId).catch(() => {});
      }
    }
  });

  assessmentEngine = initUniversalAssessment({
    rootId: 'universal-assessment-root',
    bannerId: 'student-assessment-banner',
    onNavigateToAssessment: () => switchPortalSection('progress'),
    onReturnToLearning: () => switchPortalSection('overview'),
    onAssessmentCompleted: async () => {
      await refreshDashboard();
      switchPortalSection('overview');
    }
  });

  bindProfileSettingsForm(user, {
    onAvatarUpdated: (updatedUser) => renderAvatar(document.getElementById('portal-avatar'), updatedUser)
  });

  const joinWrap = document.getElementById('student-join-forms-wrap');
  const toggleJoinBtn = document.getElementById('btn-toggle-join-class');
  if (toggleJoinBtn && joinWrap) {
    toggleJoinBtn.addEventListener('click', () => {
      const opening = joinWrap.classList.toggle('hidden');
      toggleJoinBtn.textContent = opening ? '+ Join Another Class' : 'Hide Join Form';
    });
  }

  document.getElementById('student-join-inst-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const alertEl = document.getElementById('student-action-alert');
    const institutionCode = document.getElementById('stu-join-inst-code').value.trim();
    try {
      const res = await apiRequest('/institutions/join', {
        method: 'POST',
        body: JSON.stringify({ institutionCode })
      });
      e.target.reset();
      showAlert(alertEl, 'success', res.message);
      await refreshDashboard();
    } catch (err) {
      showAlert(alertEl, 'error', err.message);
    }
  });

  document.getElementById('student-enrol-class-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const alertEl = document.getElementById('student-action-alert');
    const classCode = document.getElementById('stu-class-code').value.trim();
    try {
      const res = await apiRequest('/classes/enrol', {
        method: 'POST',
        body: JSON.stringify({ classCode })
      });
      e.target.reset();
      showAlert(alertEl, 'success', res.message);
      await refreshDashboard();
    } catch (err) {
      showAlert(alertEl, 'error', err.message);
    }
  });

  await refreshDashboard();
}

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getInitials(name, fallback = 'S') {
  const parts = String(name || fallback).trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() || '').join('') || fallback;
}

function renderAvatarChipHtml(fullName, avatarUrl) {
  if (avatarUrl) {
    return `<span class="avatar-circle"><img src="${escHtml(avatarUrl)}" alt="${escHtml(fullName)}" /></span>`;
  }
  return `<span class="avatar-circle">${escHtml(getInitials(fullName))}</span>`;
}

function renderClassMaterialsHtml(assignedChapters = [], classResources = []) {
  if (!assignedChapters.length && !classResources.length) {
    return '<p class="form-hint">Published chapters and study materials for your class will appear here.</p>';
  }

  const chapterItems = assignedChapters.map((ch) => {
    const pct = Number.isFinite(Number(ch.progressPct)) ? Number(ch.progressPct) : 0;
    const clsLabel = (ch.targetClasses || []).join(', ');
    const meta = [ch.subject, ch.gradeOrLevel, clsLabel, ch.subtopicCount ? `${ch.completedSubtopics || 0}/${ch.subtopicCount} topics (${pct}%)` : null]
      .filter(Boolean)
      .join(' · ');
    return `
      <div class="material-row">
        <div>
          <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap; margin-bottom:0.2rem;">
            <span class="material-kind-pill">Interactive Chapter</span>
            <strong>${escHtml(ch.title)}</strong>
          </div>
          <div class="form-hint">${escHtml(meta || 'Class chapter')}</div>
        </div>
        <button type="button" class="btn btn--primary btn--sm" data-open-class-chapter="${escHtml(ch.documentId)}" data-resume-subtopic="${escHtml(ch.resumeSubtopicId || '')}">
          Open Chapter →
        </button>
      </div>
    `;
  });

  const resourceItems = classResources.map((r) => `
    <div class="material-row">
      <div>
        <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap; margin-bottom:0.2rem;">
          <span class="material-kind-pill">Class Note</span>
          <strong>${escHtml(r.title)}</strong>
        </div>
        <div class="form-hint">${escHtml([r.subject, r.classId?.className].filter(Boolean).join(' · '))}</div>
        ${r.contentText ? `<div class="form-hint" style="margin-top:0.25rem;">${escHtml(r.contentText)}</div>` : ''}
      </div>
      ${r.attachment?.filename ? `<a class="btn btn--secondary btn--sm" href="/api/resources/${escHtml(r._id)}/attachment" target="_blank">Open File</a>` : ''}
    </div>
  `);

  return [...chapterItems, ...resourceItems].join('');
}

async function refreshDashboard() {
  let dashData = null;
  let isOfflineCachedView = false;
  let currentUserId = null;

  try {
    const dashRes = await apiRequest('/students/dashboard');
    dashData = dashRes.data;
    const offlineSnap = await getAuthorizedOfflineUser('student').catch(() => null);
    currentUserId = offlineSnap?.id || null;
    if (currentUserId && dashData) {
      await saveRoleCachedDashboard(currentUserId, 'studentDashboard', dashData).catch(() => {});
    }
  } catch (err) {
    const cachedUser = await getAuthorizedOfflineUser('student').catch(() => null);
    currentUserId = cachedUser?.id || null;
    const cached = cachedUser?.cachedDashboards?.studentDashboard?.data || null;
    if (cached) {
      dashData = cached;
      isOfflineCachedView = true;
    } else if (currentUserId) {
      // Minimal offline dashboard built purely from locally downloaded chapters
      const dlPkgs = await getDownloadedPackages(currentUserId).catch(() => []);
      dashData = {
        overview: { fullName: cachedUser.fullName || 'Student', studentType: 'institution' },
        enrolledClasses: [],
        assignedChapters: dlPkgs
          .filter((p) => p.packageType === 'chapter')
          .map((p) => ({
            documentId: p.contentId,
            title: p.title,
            subject: p.subject,
            gradeOrLevel: p.gradeOrLevel,
            processingStatus: 'completed',
            subtopicCount: 0,
            completedSubtopics: 0,
            progressPct: 0,
            isOfflineDownloaded: true
          })),
        classTeachers: [],
        classmates: [],
        classResources: [],
        independentLibrary: [],
        guardians: []
      };
      isOfflineCachedView = true;
    } else {
      throw err;
    }
  }

  const {
    overview,
    enrolledClasses = [],
    assignedChapters = [],
    classTeachers = [],
    classmates = [],
    classResources = [],
    independentLibrary = [],
    guardians = []
  } = dashData;

  document.getElementById('student-welcome-heading').textContent = `Welcome, ${overview.fullName}`;
  document.getElementById('student-pathway-text').textContent =
    (isOfflineCachedView ? 'Device Offline Mode · ' : '')
    + (overview.studentType === 'independent'
      ? `Independent Learner · ${overview.educationalStage || 'Self-paced'}`
      : `Enrolled Student · ${overview.gradeOrCourse || 'Institution pathway'}`);

  if (chapterReader) {
    chapterReader.renderChapterList(assignedChapters);
  }

  // Hide redundant class/institution enrol boxes once student is already enrolled
  const isEnrolled = enrolledClasses.length > 0;
  const joinFormsWrap = document.getElementById('student-join-forms-wrap');
  const toggleJoinBtn = document.getElementById('btn-toggle-join-class');
  const classesSub = document.getElementById('student-classes-subtitle');
  if (joinFormsWrap) joinFormsWrap.classList.toggle('hidden', isEnrolled);
  if (toggleJoinBtn) {
    toggleJoinBtn.classList.toggle('hidden', !isEnrolled);
    toggleJoinBtn.textContent = '+ Join Another Class';
  }
  if (classesSub) {
    classesSub.textContent = isEnrolled
      ? 'Your classroom, teachers, classmates, and shared study materials.'
      : 'Enrol in a class using a Class Code or join an institution.';
  }

  const classesEl = document.getElementById('student-classes-list');
  classesEl.innerHTML = isEnrolled
    ? enrolledClasses.map((c) => `
      <div class="class-summary-banner">
        <div>
          <div class="class-summary-title">${escHtml(c.className)}${c.section ? ' - ' + escHtml(c.section) : ''}</div>
          <div class="form-hint">${escHtml([c.institutionName, c.academicYear].filter(Boolean).join(' · '))}</div>
        </div>
        ${c.subjects?.length ? `<span class="status-badge status-badge--active">${escHtml(c.subjects.join(', '))}</span>` : ''}
      </div>
    `).join('')
    : '<p class="form-hint">No enrolled classes yet.</p>';

  const teachersBlock = document.getElementById('student-teachers-block');
  const teachersEl = document.getElementById('student-teachers-list');
  if (teachersBlock && teachersEl) {
    teachersBlock.classList.toggle('hidden', !isEnrolled);
    teachersEl.innerHTML = classTeachers.length
      ? classTeachers.map((t) => `
        <div class="person-chip person-chip--teacher">
          ${renderAvatarChipHtml(t.fullName, t.avatarUrl)}
          <div class="person-chip-meta">
            <strong>${escHtml(t.fullName)}</strong>
            <span>${escHtml(t.subject || 'Subject Teacher')}${t.assignmentRole === 'class_teacher' ? ' · Class Teacher' : ''}</span>
          </div>
        </div>
      `).join('')
      : '<p class="form-hint">Teacher assignments will appear here once assigned by your institute.</p>';
  }

  const classmatesBlock = document.getElementById('student-classmates-block');
  const classmatesEl = document.getElementById('student-classmates-list');
  if (classmatesBlock && classmatesEl) {
    classmatesBlock.classList.toggle('hidden', !isEnrolled);
    classmatesEl.innerHTML = classmates.length
      ? classmates.map((m) => `
        <div class="person-chip">
          ${renderAvatarChipHtml(m.fullName, m.avatarUrl)}
          <div class="person-chip-meta">
            <strong>${escHtml(m.fullName)}</strong>
            <span>Classmate</span>
          </div>
        </div>
      `).join('')
      : '<p class="form-hint">Other students in your class will appear here as they join.</p>';
  }

  const resEl = document.getElementById('student-class-resources');
  if (resEl) {
    resEl.innerHTML = renderClassMaterialsHtml(assignedChapters, classResources);
    resEl.querySelectorAll('[data-open-class-chapter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const docId = btn.dataset.openClassChapter;
        const subId = btn.dataset.resumeSubtopic || null;
        if (!docId || !chapterReader) return;
        document.querySelector('.portal-nav button[data-section="overview"]')?.click();
        if (subId) {
          chapterReader.openSubtopic(docId, subId).catch(() => {});
        } else {
          chapterReader.openChapter(docId).catch(() => {});
        }
      });
    });
  }

  if (notesWidget) {
    notesWidget.setNotesCount(independentLibrary.length);
  }
  const indListEl = document.getElementById('independent-library-list');
  if (indListEl) {
    indListEl.innerHTML = independentLibrary.length
      ? independentLibrary.map((r) => `
        <div class="material-row">
          <div style="flex:1 1 auto; min-width:220px;">
            <div style="display:flex; align-items:center; gap:0.45rem; flex-wrap:wrap; margin-bottom:0.2rem;">
              <strong>${escHtml(r.title)}</strong>
              ${r.subject ? `<span class="material-kind-pill">${escHtml(r.subject)}</span>` : ''}
            </div>
            ${r.contentText ? `<div class="form-hint" style="white-space:pre-wrap; margin-top:0.2rem;">${escHtml(r.contentText)}</div>` : ''}
            ${r.attachment?.originalName ? `<div class="form-hint" style="margin-top:0.2rem;">Attachment: ${escHtml(r.attachment.originalName)}</div>` : ''}
          </div>
          <div style="display:flex; gap:0.4rem; align-items:center; flex-wrap:wrap;">
            ${r.attachment?.filename
              ? `<a class="btn btn--secondary btn--sm" href="/api/resources/${escHtml(r._id)}/attachment" target="_blank" rel="noopener">${String(r.attachment.mimeType || '').includes('pdf') ? 'Open PDF' : 'Open File'}</a>`
              : ''}
            <button type="button" class="btn btn--ghost btn--sm" data-delete-note="${escHtml(r._id)}">Delete</button>
          </div>
        </div>
      `).join('')
      : '<p class="form-hint">Your personal library is empty. Tap the Notes button in the top bar anytime to save text, voice, PDFs, or images.</p>';

    indListEl.querySelectorAll('[data-delete-note]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const noteId = btn.dataset.deleteNote;
        if (!noteId) return;
        btn.disabled = true;
        try {
          await apiRequest(`/resources/${noteId}`, { method: 'DELETE' });
          const alertEl = document.getElementById('ind-lib-alert');
          if (alertEl) showAlert(alertEl, 'success', 'Note removed from your Personal Library.');
          await refreshDashboard();
        } catch (err) {
          btn.disabled = false;
          const alertEl = document.getElementById('ind-lib-alert');
          if (alertEl) showAlert(alertEl, 'error', err.message || 'Could not remove note.');
        }
      });
    });
  }

  renderGuardianRequests(guardians);

  if (assessmentEngine) {
    const statusData = await assessmentEngine.load().catch(() => null);
    if (statusData && !initialAssessmentRedirectHandled && statusData.needsInitialAssessment) {
      initialAssessmentRedirectHandled = true;
      document.querySelector('.portal-nav button[data-section="progress"]')?.click();
    }
  }
}

function renderGuardianRequests(guardians) {
  const container = document.getElementById('student-guardian-list');
  if (!guardians || guardians.length === 0) {
    container.innerHTML = '<p class="form-hint">No parent or guardian link requests.</p>';
    return;
  }

  container.innerHTML = '';
  guardians.forEach((g) => {
    const row = document.createElement('div');
    row.className = 'portal-row';
    const label = document.createElement('span');
    label.textContent = `${g.guardianName} (${g.status})`;
    row.appendChild(label);

    if (g.status === 'pending') {
      const approveBtn = document.createElement('button');
      approveBtn.type = 'button';
      approveBtn.className = 'btn btn--primary btn--sm';
      approveBtn.textContent = 'Approve';
      approveBtn.addEventListener('click', async () => {
        await apiRequest(`/guardians/${g.id}/respond`, {
          method: 'PATCH',
          body: JSON.stringify({ decision: 'approved' })
        });
        await refreshDashboard();
      });
      row.appendChild(approveBtn);
    } else if (g.status === 'approved') {
      const revokeBtn = document.createElement('button');
      revokeBtn.type = 'button';
      revokeBtn.className = 'btn btn--ghost btn--sm';
      revokeBtn.textContent = 'Revoke';
      revokeBtn.addEventListener('click', async () => {
        await apiRequest(`/guardians/${g.id}`, { method: 'DELETE' });
        await refreshDashboard();
      });
      row.appendChild(revokeBtn);
    }
    container.appendChild(row);
  });
}

loadStudentPortal();
