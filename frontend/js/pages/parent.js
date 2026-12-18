import { apiRequest } from '../services/apiClient.js';
import { requirePortalSession } from '../core/authState.js';
import { initPortalShell, bindProfileSettingsForm } from '../components/portalShell.js';
import { renderCnvProfilePanel } from '../components/cnvProfileView.js';
import { saveRoleCachedDashboard, getAuthorizedOfflineUser } from '../offline/localDb.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function openChildLearningProfile(studentUserId, targetBox) {
  targetBox.classList.remove('hidden');
  targetBox.innerHTML = '<div class="portal-block"><p class="form-hint">Loading child’s Stage 1 Learning Profile...</p></div>';

  try {
    const [detailRes, profileRes] = await Promise.all([
      apiRequest(`/parents/children/${studentUserId}`),
      apiRequest(`/assessments/profile/${studentUserId}`).catch(() => ({ data: null }))
    ]);

    const resources = detailRes.data.recentClassResources || [];
    const resHtml = resources.length
      ? `<div class="portal-block stack-sm"><strong>Class Resources</strong><div class="form-hint">${resources.map((r) => `${escapeHtml(r.title)} (${escapeHtml(r.subject)})`).join(' · ')}</div></div>`
      : '<div class="portal-block"><div class="form-hint">No class resources published yet.</div></div>';

    const profileWrap = document.createElement('div');
    profileWrap.className = 'stack-md';
    renderCnvProfilePanel(profileWrap, profileRes.data, {
      role: 'parent',
      studentId: studentUserId,
      onReviewSaved: async () => {
        await refreshParentDashboard();
      }
    });

    targetBox.innerHTML = resHtml;
    targetBox.appendChild(profileWrap);
  } catch (err) {
    targetBox.innerHTML = `<div class="alert alert--error">${escapeHtml(err.message)}</div>`;
  }
}

async function loadParentPortal() {
  const user = await requirePortalSession('parent');
  if (!user) return;

  const sections = ['children', 'progress', 'linking', 'settings'];

  initPortalShell(user, (section) => {
    sections.forEach((s) => {
      const el = document.getElementById(`section-${s}`);
      if (el) el.classList.toggle('hidden', s !== section);
    });
    document.querySelectorAll('.portal-nav button[data-section]').forEach((btn) => {
      btn.setAttribute('aria-current', btn.dataset.section === section ? 'page' : 'false');
    });
  });

  bindProfileSettingsForm(user, {});

  document.getElementById('guardian-link-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const alertEl = document.getElementById('parent-alert');
    const studentIdentifier = document.getElementById('link-student-id').value.trim();

    try {
      const res = await apiRequest('/guardians/link-request', {
        method: 'POST',
        body: JSON.stringify({ studentIdentifier })
      });
      e.target.reset();
      alertEl.className = 'alert alert--success';
      alertEl.textContent = res.message;
      alertEl.classList.remove('hidden');
      await refreshParentDashboard();
    } catch (err) {
      alertEl.className = 'alert alert--error';
      alertEl.textContent = err.message;
      alertEl.classList.remove('hidden');
    }
  });

  await refreshParentDashboard();
}

async function refreshParentDashboard() {
  let parData = null;
  try {
    const res = await apiRequest('/parents/dashboard');
    parData = res.data;
    const offUser = await getAuthorizedOfflineUser('parent').catch(() => null);
    if (offUser?.id && parData) {
      await saveRoleCachedDashboard(offUser.id, 'parentDashboard', parData).catch(() => {});
    }
  } catch (err) {
    const offUser = await getAuthorizedOfflineUser('parent').catch(() => null);
    const cached = offUser?.cachedDashboards?.parentDashboard;
    if (cached?.data) {
      parData = cached.data;
    } else {
      throw err;
    }
  }
  const { overview, linkedChildren = [], pendingRequests = [] } = parData;

  document.getElementById('parent-welcome-heading').textContent = `Welcome, ${overview.fullName}`;
  const listEl = document.getElementById('linked-children-list');
  const progressEl = document.getElementById('parent-progress-summary');
  listEl.innerHTML = '';

  if (linkedChildren.length === 0) {
    listEl.innerHTML = '<p class="form-hint">No linked children yet. Use Guardian Linking to connect to your child’s account.</p>';
    if (progressEl) {
      progressEl.innerHTML = '<p class="form-hint">No verified linked children yet.</p>';
    }
  } else {
    linkedChildren.forEach((child) => {
      const item = document.createElement('div');
      item.className = 'portal-block stack-sm';

      const topRow = document.createElement('div');
      topRow.className = 'portal-row';
      const info = document.createElement('div');
      const classesSummary = child.enrolledClasses?.length
        ? child.enrolledClasses.map((c) => `${c.className}${c.section ? '-' + c.section : ''}`).join(', ')
        : (child.gradeOrCourse || child.studentType);
      info.innerHTML = `
        <strong>${escapeHtml(child.fullName)}</strong>
        <div class="form-hint">
          ${escapeHtml(classesSummary)} · Stage 1 Assessment: <strong>${escapeHtml(child.assessmentStatus || 'not_started')}</strong>
          · Teacher Review: <strong>${escapeHtml(child.teacherReviewStatus || 'pending')}</strong>
        </div>
      `;

      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex; gap:0.4rem; flex-wrap:wrap;';

      const viewBtn = document.createElement('button');
      viewBtn.type = 'button';
      viewBtn.className = 'btn btn--primary btn--sm';
      viewBtn.textContent = 'View 12 CNV Learning Profile';

      const detailBox = document.createElement('div');
      detailBox.className = 'child-detail-box stack-md hidden';

      viewBtn.addEventListener('click', () => openChildLearningProfile(child.studentUserId, detailBox));

      const revokeBtn = document.createElement('button');
      revokeBtn.type = 'button';
      revokeBtn.className = 'btn btn--ghost btn--sm';
      revokeBtn.textContent = 'Revoke Link';
      revokeBtn.addEventListener('click', async () => {
        await apiRequest(`/guardians/${child.relationshipId}`, { method: 'DELETE' });
        await refreshParentDashboard();
      });

      actions.appendChild(viewBtn);
      actions.appendChild(revokeBtn);
      topRow.appendChild(info);
      topRow.appendChild(actions);
      item.appendChild(topRow);
      item.appendChild(detailBox);

      listEl.appendChild(item);
    });

    if (progressEl) {
      progressEl.innerHTML = linkedChildren.map((c) => `
        <div class="portal-row">
          <div>
            <strong>${escapeHtml(c.fullName)}</strong>
            <div class="form-hint">
              Assessment: ${escapeHtml(c.assessmentStatus)} · Teacher Review: ${escapeHtml(c.teacherReviewStatus)} · Parent Status: ${escapeHtml(c.parentReviewStatus)}
            </div>
          </div>
          <span class="status-badge ${c.assessmentStatus === 'completed' ? 'status-badge--active' : 'status-badge--warning'}">${escapeHtml(c.assessmentStatus)}</span>
        </div>
      `).join('');
    }
  }

  const reqEl = document.getElementById('guardian-requests-list');
  reqEl.innerHTML = pendingRequests.length
    ? pendingRequests.map(() => `
      <div class="portal-row">
        <span>Guardian link request</span>
        <span class="status-badge status-badge--warning">Pending Student/Institute Approval</span>
      </div>
    `).join('')
    : '<p class="form-hint">No pending link requests.</p>';
}

loadParentPortal();
