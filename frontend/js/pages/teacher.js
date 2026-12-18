import { apiRequest } from '../services/apiClient.js';
import { requirePortalSession } from '../core/authState.js';
import { initPortalShell, renderAvatar, bindProfileSettingsForm } from '../components/portalShell.js';
import { initDocumentManager } from '../components/documentManager.js';
import { renderCnvProfilePanel } from '../components/cnvProfileView.js';
import { setSarthiAppState } from '../sarthi/screenContextCollector.js';
import { saveRoleCachedDashboard, getAuthorizedOfflineUser } from '../offline/localDb.js';

let cachedTeacherClasses = [];
let docManager = null;
let switchSectionFn = null;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showAlert(el, type, msg) {
  el.className = `alert alert--${type}`;
  el.textContent = msg;
  el.classList.remove('hidden');
}

async function openStudentCnvProfile(studentUserId) {
  const viewer = document.getElementById('teacher-student-profile-viewer');
  const alertEl = document.getElementById('teacher-action-alert');
  if (!viewer) return;

  viewer.classList.remove('hidden');
  viewer.innerHTML = '<div class="portal-block"><p class="form-hint">Loading student Stage 1 12-CNV profile...</p></div>';
  setSarthiAppState('teacherPortal', { selectedStudentId: studentUserId, selectedClassId: cachedTeacherClasses[0]?.classId || null });
  if (switchSectionFn) switchSectionFn('students');

  try {
    const res = await apiRequest(`/assessments/profile/${studentUserId}`);
    renderCnvProfilePanel(viewer, res.data, {
      role: 'teacher',
      studentId: studentUserId,
      onReviewSaved: async () => {
        await refreshTeacherDashboard();
        await openStudentCnvProfile(studentUserId);
      }
    });
    viewer.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    viewer.innerHTML = '';
    viewer.classList.add('hidden');
    showAlert(alertEl, 'error', err.message);
  }
}

async function loadTeacherPortal() {
  const user = await requirePortalSession('teacher');
  if (!user) return;

  const sections = ['classes', 'students', 'resources', 'activities', 'settings'];

  switchSectionFn = (section) => {
    sections.forEach((s) => {
      const el = document.getElementById(`section-${s}`);
      if (el) el.classList.toggle('hidden', s !== section);
    });
    document.querySelectorAll('.portal-nav button[data-section]').forEach((btn) => {
      btn.setAttribute('aria-current', btn.dataset.section === section ? 'page' : 'false');
    });
  };

  initPortalShell(user, switchSectionFn);

  docManager = initDocumentManager({
    containerId: 'teacher-pdf-pipeline',
    canUpload: true,
    roleMode: 'teacher',
    getClassOptions: () => cachedTeacherClasses.map((c) => ({
      id: c.classId,
      label: `${c.className}${c.section ? ' - ' + c.section : ''} (${c.subject})`
    }))
  });

  bindProfileSettingsForm(user, {
    onAvatarUpdated: (updatedUser) => renderAvatar(document.getElementById('portal-avatar'), updatedUser)
  });

  document.getElementById('teacher-join-inst-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const alertEl = document.getElementById('teacher-action-alert');
    const institutionCode = document.getElementById('tch-join-code').value.trim();
    try {
      const res = await apiRequest('/institutions/join', {
        method: 'POST',
        body: JSON.stringify({ institutionCode })
      });
      e.target.reset();
      showAlert(alertEl, 'success', res.message);
      await refreshTeacherDashboard();
    } catch (err) {
      showAlert(alertEl, 'error', err.message);
    }
  });

  document.getElementById('teacher-join-class-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const alertEl = document.getElementById('teacher-action-alert');
    const fd = new FormData(e.target);
    try {
      const res = await apiRequest('/classes/teacher-join', {
        method: 'POST',
        body: JSON.stringify({
          classCode: fd.get('classCode'),
          subject: fd.get('subject')
        })
      });
      e.target.reset();
      showAlert(alertEl, 'success', res.message);
      await refreshTeacherDashboard();
    } catch (err) {
      showAlert(alertEl, 'error', err.message);
    }
  });

  document.getElementById('teacher-publish-resource-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const alertEl = document.getElementById('teacher-action-alert');
    const fd = new FormData(e.target);
    const classId = fd.get('classId');
    if (!classId) {
      showAlert(alertEl, 'error', 'Join an assigned class before publishing resources.');
      return;
    }
    fd.delete('classId');
    try {
      const res = await apiRequest(`/resources/class/${classId}`, {
        method: 'POST',
        body: fd
      });
      e.target.reset();
      showAlert(alertEl, 'success', res.message);
      await refreshTeacherDashboard();
    } catch (err) {
      showAlert(alertEl, 'error', err.message);
    }
  });

  document.getElementById('teacher-assign-lab-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const alertEl = document.getElementById('teacher-action-alert');
    const body = Object.fromEntries(new FormData(e.target).entries());
    try {
      const res = await apiRequest('/labs/teacher/assignments', {
        method: 'POST',
        body: JSON.stringify(body)
      });
      e.target.reset();
      showAlert(alertEl, 'success', res.message);
      await refreshTeacherLabs();
    } catch (err) {
      showAlert(alertEl, 'error', err.message);
    }
  });

  await refreshTeacherDashboard();
}

async function refreshTeacherLabs() {
  const clsSel = document.getElementById('tch-lab-class');
  const expSel = document.getElementById('tch-lab-exp');
  const listEl = document.getElementById('teacher-lab-progress-list');
  if (!clsSel || !expSel || !listEl) return;

  try {
    const res = await apiRequest('/labs/teacher/overview');
    const { classes = [], availableExperiments = [], assignments = [], studentProgress = [] } = res.data;

    clsSel.innerHTML = classes.length
      ? classes.map((c) => `<option value="${escapeHtml(c.classId)}">${escapeHtml(c.label)}</option>`).join('')
      : '<option value="">No assigned classes</option>';
    expSel.innerHTML = availableExperiments.map((e) => `<option value="${escapeHtml(e.experimentId)}">[${escapeHtml(e.subject)}] ${escapeHtml(e.title)}</option>`).join('');

    const assignRows = assignments.map((a) => `
      <div class="portal-row">
        <div><strong>Assigned:</strong> ${escapeHtml(a.experimentTitle)} <span class="form-hint">(${escapeHtml(a.classLabel)})</span></div>
        <span class="status-badge status-badge--active">${escapeHtml(a.subject)}</span>
      </div>
    `);
    const progRows = studentProgress.map((s) => `
      <div class="portal-row">
        <div>
          <strong>${escapeHtml(s.studentName)}</strong>: ${escapeHtml(s.experimentTitle)}
          <div class="form-hint">Stage: ${escapeHtml(s.currentStage)} · Trials: ${s.trialsCount} · Calculation: ${s.calculationAccurate ? 'Verified' : 'Pending'}</div>
        </div>
        <span class="status-badge ${s.assessmentPassed ? 'status-badge--active' : 'status-badge--warning'}">
          ${s.assessmentPassed ? `Completed (${s.bestScorePct}%)` : escapeHtml(s.status)}
        </span>
      </div>
    `);
    listEl.innerHTML = (assignRows.length || progRows.length)
      ? [...assignRows, ...progRows].join('')
      : '<p class="form-hint">No experiments assigned or completed in your classes yet.</p>';
  } catch (_) {
    listEl.innerHTML = '<p class="form-hint">Digital Lab overview unavailable right now.</p>';
  }

  const skillListEl = document.getElementById('teacher-skill-progress-list');
  if (skillListEl) {
    try {
      const sRes = await apiRequest('/skills/teacher/overview');
      const rows = sRes.data?.studentSkillProgress || [];
      skillListEl.innerHTML = rows.length
        ? rows.map((r) => `
          <div class="portal-row">
            <div>
              <strong>${escapeHtml(r.studentName)}</strong>
              <div class="form-hint">Coding: ${escapeHtml(r.codingLevel)} (${r.codingProblemsSolved} solved, ${r.codingProjectsCompleted} projects) · Finance: ${escapeHtml(r.financeLevel)} (${r.financeSimulationsCompleted} simulations)</div>
            </div>
            <span class="status-badge status-badge--active">Skill Active</span>
          </div>
        `).join('')
        : '<p class="form-hint">No Skill Lab activity recorded by enrolled students yet.</p>';
    } catch (_) {
      skillListEl.innerHTML = '<p class="form-hint">Skill Lab overview unavailable right now.</p>';
    }
  }
}

async function refreshTeacherDashboard() {
  let dashData = null;
  let cachedAtNote = '';
  try {
    const dashRes = await apiRequest('/teachers/dashboard');
    dashData = dashRes.data;
    const offUser = await getAuthorizedOfflineUser('teacher').catch(() => null);
    if (offUser?.id && dashData) {
      await saveRoleCachedDashboard(offUser.id, 'teacherDashboard', dashData).catch(() => {});
    }
  } catch (err) {
    const offUser = await getAuthorizedOfflineUser('teacher').catch(() => null);
    const cached = offUser?.cachedDashboards?.teacherDashboard;
    if (cached?.data) {
      dashData = cached.data;
      cachedAtNote = ` · Cached offline (${new Date(cached.cachedAt).toLocaleString()})`;
    } else {
      throw err;
    }
  }
  const { overview, memberships, classes, students = [], publishedResources } = dashData;
  cachedTeacherClasses = classes;
  setSarthiAppState('teacherPortal', {
    selectedClassId: classes[0]?.classId || null,
    classesCount: classes.length,
    studentsCount: students.length
  });

  document.getElementById('teacher-welcome-heading').textContent = `Welcome, ${overview.fullName}`;
  document.getElementById('teacher-profile-summary').textContent =
    `${overview.teachingRole || 'Educator'} | ${overview.subjectArea || 'General'}${cachedAtNote}`;

  const memEl = document.getElementById('teacher-memberships');
  memEl.innerHTML = memberships.length
    ? memberships.map((m) => `
      <div class="portal-row">
        <strong>${escapeHtml(m.institutionName)}</strong>
        <span class="status-badge ${m.status === 'active' ? 'status-badge--active' : 'status-badge--warning'}">${escapeHtml(m.status)}</span>
      </div>
    `).join('')
    : '<p class="form-hint">No institutional memberships linked yet.</p>';

  const classMap = new Map(classes.map((c) => [c.classId, `${c.className}${c.section ? ' - ' + c.section : ''}`]));

  const classListEl = document.getElementById('teacher-classes-list');
  const classSelectEl = document.getElementById('tch-res-class');
  if (classes.length) {
    classListEl.innerHTML = classes.map((c) => `
      <div class="portal-row">
        <div><strong>${escapeHtml(c.className)}${c.section ? ' - ' + escapeHtml(c.section) : ''}</strong> <span class="form-hint">(${escapeHtml(c.subject)})</span></div>
        <span class="form-hint">${escapeHtml(c.institutionName)} · ${escapeHtml(c.academicYear)} · Code: <strong>${escapeHtml(c.classCode)}</strong></span>
      </div>
    `).join('');
    classSelectEl.innerHTML = classes.map((c) => `<option value="${escapeHtml(c.classId)}">${escapeHtml(c.className)}${c.section ? ' - ' + escapeHtml(c.section) : ''} (${escapeHtml(c.subject)})</option>`).join('');
  } else {
    classListEl.innerHTML = '<p class="form-hint">No classes joined yet. Enter a Class Code below or await assignment.</p>';
    classSelectEl.innerHTML = '<option value="">No assigned classes</option>';
  }

  const stuListEl = document.getElementById('teacher-students-list');
  stuListEl.innerHTML = students.length
    ? students.map((s) => `
      <div class="portal-row">
        <div>
          <strong>${escapeHtml(s.fullName)}</strong>
          <div class="form-hint">${escapeHtml(classMap.get(s.classId) || 'Class')}${s.gradeOrCourse ? ` · ${escapeHtml(s.gradeOrCourse)}` : ''} · Lang: ${escapeHtml(s.preferredLanguage)}</div>
        </div>
        <div style="display:flex; gap:0.4rem; align-items:center; flex-wrap:wrap;">
          <span class="status-badge ${s.assessmentStatus === 'completed' ? 'status-badge--active' : 'status-badge--warning'}">
            Stage 1: ${escapeHtml(s.assessmentStatus)}
          </span>
          <span class="status-badge ${s.teacherReviewStatus === 'reviewed' ? 'status-badge--active' : 'status-badge--warning'}">
            ${s.teacherReviewStatus === 'reviewed' ? 'Reviewed' : 'Review Pending'}
          </span>
          <button type="button" class="btn btn--secondary btn--sm" data-open-stu-profile="${escapeHtml(s.studentUserId)}">View 12 CNV Profile</button>
        </div>
      </div>
    `).join('')
    : '<p class="form-hint">No students enrolled in your assigned classes yet.</p>';

  stuListEl.querySelectorAll('[data-open-stu-profile]').forEach((btn) => {
    btn.addEventListener('click', () => openStudentCnvProfile(btn.dataset.openStuProfile));
  });

  const actEl = document.getElementById('teacher-activities-list');
  if (actEl) {
    actEl.innerHTML = students.length
      ? students.map((s) => `
        <div class="portal-row">
          <div>
            <strong>${escapeHtml(s.fullName)}</strong>
            <div class="form-hint">Class: ${escapeHtml(classMap.get(s.classId) || 'Assigned')} · Assessment: ${escapeHtml(s.assessmentStatus)} · Teacher Review: ${escapeHtml(s.teacherReviewStatus)}</div>
          </div>
          <button type="button" class="btn btn--ghost btn--sm" data-act-open="${escapeHtml(s.studentUserId)}">Inspect &amp; Review →</button>
        </div>
      `).join('')
      : '<p class="form-hint">Enroll students in your assigned classes to view Stage 1 assessment readiness.</p>';

    actEl.querySelectorAll('[data-act-open]').forEach((btn) => {
      btn.addEventListener('click', () => openStudentCnvProfile(btn.dataset.actOpen));
    });
  }

  const resListEl = document.getElementById('teacher-resources-list');
  resListEl.innerHTML = publishedResources.length
    ? publishedResources.map((r) => `
      <div class="portal-row">
        <div><strong>${escapeHtml(r.title)}</strong> <span class="form-hint">(${escapeHtml(r.subject)} · ${escapeHtml(r.classId?.className || '')})</span></div>
        ${r.attachment?.filename ? `<a class="text-link" href="/api/resources/${r._id}/attachment" target="_blank">Attachment</a>` : ''}
      </div>
    `).join('')
    : '<p class="form-hint">No resources published yet.</p>';

  if (docManager) await docManager.refresh();
  await refreshTeacherLabs();
}

loadTeacherPortal();
