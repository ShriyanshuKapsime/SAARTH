import { apiRequest } from '../services/apiClient.js';
import { requirePortalSession } from '../core/authState.js';
import { initPortalShell, bindProfileSettingsForm } from '../components/portalShell.js';
import { initDocumentManager } from '../components/documentManager.js';
import { saveRoleCachedDashboard, getAuthorizedOfflineUser } from '../offline/localDb.js';

let activeInstitution = null;
let cachedClasses = [];
let docManager = null;

function showAlert(type, msg) {
  const el = document.getElementById('inst-alert');
  el.className = `alert alert--${type}`;
  el.textContent = msg;
  el.classList.remove('hidden');
}

async function loadInstitutionPortal() {
  const user = await requirePortalSession('school_admin');
  if (!user) return;

  const sections = ['overview', 'classes', 'teachers', 'students', 'parents-resources', 'settings'];

  initPortalShell(user, (section) => {
    sections.forEach((s) => {
      const el = document.getElementById(`section-${s}`);
      if (el) el.classList.toggle('hidden', s !== section);
    });
  });

  docManager = initDocumentManager({
    containerId: 'inst-pdf-pipeline',
    canUpload: true,
    roleMode: 'school_admin',
    getClassOptions: () => cachedClasses
      .filter((c) => c.status === 'active')
      .map((c) => ({ id: c._id, label: `${c.className}${c.section ? ' - ' + c.section : ''} (${c.academicYear})` }))
  });

  bindProfileSettingsForm(user, {});

  document.getElementById('inst-profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeInstitution) return;
    const body = Object.fromEntries(new FormData(e.target).entries());
    try {
      const res = await apiRequest(`/institutions/${activeInstitution.id}/profile`, {
        method: 'PATCH',
        body: JSON.stringify(body)
      });
      showAlert('success', res.message);
      await refreshInstitutionData();
    } catch (err) {
      showAlert('error', err.message);
    }
  });

  document.getElementById('add-year-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeInstitution) return;
    const label = document.getElementById('new-year-label').value.trim();
    try {
      const res = await apiRequest(`/institutions/${activeInstitution.id}/academic-years`, {
        method: 'POST',
        body: JSON.stringify({ label })
      });
      e.target.reset();
      showAlert('success', res.message);
      await refreshInstitutionData();
    } catch (err) {
      showAlert('error', err.message);
    }
  });

  document.getElementById('create-class-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeInstitution) return;
    const fd = new FormData(e.target);
    try {
      const res = await apiRequest('/classes', {
        method: 'POST',
        body: JSON.stringify({
          institutionId: activeInstitution.id,
          className: fd.get('className'),
          section: fd.get('section'),
          academicYear: fd.get('academicYear'),
          subjects: fd.get('subjects')
        })
      });
      e.target.reset();
      showAlert('success', `${res.message} Class Code: ${res.data.classItem.classCode}`);
      await refreshInstitutionData();
    } catch (err) {
      showAlert('error', err.message);
    }
  });

  document.getElementById('assign-teacher-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const classId = fd.get('classId');
    try {
      const res = await apiRequest(`/classes/${classId}/teachers`, {
        method: 'POST',
        body: JSON.stringify({
          teacherIdentifier: fd.get('teacherIdentifier'),
          subject: fd.get('subject'),
          assignmentRole: fd.get('assignmentRole')
        })
      });
      e.target.reset();
      showAlert('success', res.message);
      await refreshInstitutionData();
    } catch (err) {
      showAlert('error', err.message);
    }
  });

  document.getElementById('transfer-student-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeInstitution) return;
    const fd = new FormData(e.target);
    const studentId = fd.get('studentId');
    try {
      const res = await apiRequest(`/institutions/${activeInstitution.id}/students/${studentId}/transfer`, {
        method: 'POST',
        body: JSON.stringify({
          fromClassId: fd.get('fromClassId') || null,
          toClassId: fd.get('toClassId')
        })
      });
      showAlert('success', res.message);
      await refreshInstitutionData();
    } catch (err) {
      showAlert('error', err.message);
    }
  });

  await refreshInstitutionData();
}

async function refreshInstitutionData() {
  let bundle = null;
  let offlineNote = '';
  try {
    const myInst = await apiRequest('/institutions/mine');
    const adminRecord = myInst.data.memberships.find((m) => m.role === 'school_admin' && m.status === 'active');
    if (!adminRecord || !adminRecord.institution) {
      document.getElementById('inst-code-banner').textContent = 'No active institution linked to this Institute account.';
      return;
    }
    const instId = adminRecord.institution.id;
    const [classesRes, memRes, enrolRes, assignRes, guardianRes, resRes, reportRes] = await Promise.all([
      apiRequest(`/classes/institution/${instId}`),
      apiRequest(`/institutions/${instId}/memberships`),
      apiRequest(`/institutions/${instId}/enrolments`),
      apiRequest(`/classes/institution/${instId}/assignments`),
      apiRequest(`/institutions/${instId}/guardians`),
      apiRequest(`/institutions/${instId}/resources`),
      apiRequest(`/institutions/${instId}/reports`)
    ]);
    bundle = {
      institution: adminRecord.institution,
      classes: classesRes.data.classes,
      memberships: memRes.data.memberships,
      enrolments: enrolRes.data.enrolments,
      assignments: assignRes.data.assignments,
      relationships: guardianRes.data.relationships,
      resources: resRes.data.resources,
      report: reportRes.data
    };
    const offUser = await getAuthorizedOfflineUser('school_admin').catch(() => null);
    if (offUser?.id) {
      await saveRoleCachedDashboard(offUser.id, 'institutionDashboard', bundle).catch(() => {});
    }
  } catch (err) {
    const offUser = await getAuthorizedOfflineUser('school_admin').catch(() => null);
    const cached = offUser?.cachedDashboards?.institutionDashboard;
    if (cached?.data) {
      bundle = cached.data;
      offlineNote = ` · Cached read-only (${new Date(cached.cachedAt).toLocaleString()})`;
    } else {
      throw err;
    }
  }

  activeInstitution = bundle.institution;
  const instId = activeInstitution.id;
  document.getElementById('inst-heading').textContent = activeInstitution.name;
  document.getElementById('inst-code-banner').textContent =
    `Institution ID: ${activeInstitution.institutionCode} · Status: ${activeInstitution.status}${offlineNote}`;

  const pf = document.getElementById('inst-profile-form');
  pf.elements.name.value = activeInstitution.name || '';
  pf.elements.institutionType.value = activeInstitution.institutionType || 'school';
  pf.elements.status.value = activeInstitution.status || 'active';
  pf.elements.address.value = activeInstitution.address || '';
  pf.elements.city.value = activeInstitution.location?.city || '';
  pf.elements.state.value = activeInstitution.location?.state || '';
  pf.elements.contactEmail.value = activeInstitution.contactInfo?.email || '';
  pf.elements.contactPhone.value = activeInstitution.contactInfo?.phone || '';

  document.getElementById('inst-years-list').innerHTML = (activeInstitution.academicYears || [])
    .map((y) => `<div class="portal-row"><strong>${y.label}</strong> ${y.isCurrent ? '<span class="status-badge status-badge--success">Current</span>' : ''}</div>`)
    .join('');

  cachedClasses = bundle.classes;
  renderReports(bundle.report);
  renderClasses(cachedClasses);
  renderTeachers(bundle.memberships.filter((m) => m.role === 'teacher'), bundle.assignments, instId);
  renderStudents(bundle.memberships.filter((m) => m.role === 'student'), bundle.enrolments, instId);
  renderGuardians(bundle.relationships, instId);
  renderResources(bundle.resources);
  if (docManager) await docManager.refresh();
}

function renderReports(report) {
  const pendingTotal = report.pendingApprovals.teachers + report.pendingApprovals.students +
    report.pendingApprovals.enrolments + report.pendingApprovals.guardians;

  document.getElementById('inst-metric-strip').innerHTML = `
    <div class="metric-item"><strong>${report.studentTotals.active}</strong><span>Active Students</span></div>
    <div class="metric-item"><strong>${report.teacherTotals.active}</strong><span>Active Teachers</span></div>
    <div class="metric-item"><strong>${report.classWiseEnrolments.length}</strong><span>Active Classes</span></div>
    <div class="metric-item"><strong>${pendingTotal}</strong><span>Pending Requests</span></div>
  `;

  const clsEl = document.getElementById('inst-report-classes');
  clsEl.innerHTML = report.classWiseEnrolments.length
    ? report.classWiseEnrolments.map((c) => `
      <div class="portal-row">
        <div><strong>${c.className}${c.section ? ' - ' + c.section : ''}</strong> <span class="form-hint">(${c.academicYear}) · ${c.classCode}</span></div>
        <span class="form-hint">Students: ${c.activeStudents} · Teachers: ${c.assignedTeachers} · Resources: ${c.publishedResources}</span>
      </div>
    `).join('')
    : '<p class="form-hint">No classes created yet.</p>';
}

function renderClasses(classes) {
  const classesListEl = document.getElementById('inst-classes-list');
  const assignClassSel = document.getElementById('assign-class-id');
  const fromSel = document.getElementById('transfer-from-class');
  const toSel = document.getElementById('transfer-to-class');

  if (!classes.length) {
    classesListEl.innerHTML = '<p class="form-hint">No classes created yet.</p>';
    assignClassSel.innerHTML = '<option value="">Create a class first</option>';
    fromSel.innerHTML = '<option value="">None</option>';
    toSel.innerHTML = '<option value="">Create a class first</option>';
    return;
  }

  classesListEl.innerHTML = '';
  classes.forEach((c) => {
    const row = document.createElement('div');
    row.className = 'portal-row';
    const info = document.createElement('div');
    info.innerHTML = `<strong>${c.className}${c.section ? ' - ' + c.section : ''}</strong> (${c.academicYear})<div class="form-hint">Code: <strong>${c.classCode}</strong> · ${c.status}</div>`;
    row.appendChild(info);

    if (c.status === 'active') {
      const archBtn = document.createElement('button');
      archBtn.type = 'button';
      archBtn.className = 'btn btn--ghost btn--sm';
      archBtn.textContent = 'Archive';
      archBtn.addEventListener('click', async () => {
        await apiRequest(`/classes/${c._id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'archived' })
        });
        await refreshInstitutionData();
      });
      row.appendChild(archBtn);
    }
    classesListEl.appendChild(row);
  });

  const activeClasses = classes.filter((c) => c.status === 'active');
  const optionsHtml = activeClasses.map((c) => `<option value="${c._id}">${c.className}${c.section ? ' - ' + c.section : ''} (${c.academicYear})</option>`).join('');
  assignClassSel.innerHTML = optionsHtml || '<option value="">No active classes</option>';
  toSel.innerHTML = optionsHtml || '<option value="">No active classes</option>';
  fromSel.innerHTML = '<option value="">None</option>' + optionsHtml;
}

function renderTeachers(teachers, assignments, instId) {
  const listEl = document.getElementById('inst-teachers-list');
  listEl.innerHTML = '';
  if (!teachers.length) {
    listEl.innerHTML = '<p class="form-hint">No teachers joined yet.</p>';
  } else {
    teachers.forEach((m) => {
      const row = document.createElement('div');
      row.className = 'portal-row';
      const info = document.createElement('div');
      info.innerHTML = `<strong>${m.fullName}</strong> <span class="form-hint">${m.email || m.mobile || ''}</span> <span class="status-badge ${m.status === 'active' ? 'status-badge--success' : 'status-badge--warning'}">${m.status}</span>`;
      row.appendChild(info);

      const btn = document.createElement('button');
      btn.type = 'button';
      if (m.status !== 'active') {
        btn.className = 'btn btn--primary btn--sm';
        btn.textContent = 'Approve';
        btn.addEventListener('click', async () => {
          await apiRequest(`/institutions/${instId}/memberships/${m.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ decision: 'active' })
          });
          await refreshInstitutionData();
        });
      } else {
        btn.className = 'btn btn--ghost btn--sm';
        btn.textContent = 'Deactivate';
        btn.addEventListener('click', async () => {
          await apiRequest(`/institutions/${instId}/memberships/${m.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ decision: 'suspended' })
          });
          await refreshInstitutionData();
        });
      }
      row.appendChild(btn);
      listEl.appendChild(row);
    });
  }

  const assignEl = document.getElementById('inst-assignments-list');
  assignEl.innerHTML = '';
  if (!assignments.length) {
    assignEl.innerHTML = '<p class="form-hint">No class assignments yet.</p>';
  } else {
    assignments.forEach((a) => {
      const row = document.createElement('div');
      row.className = 'portal-row';
      row.innerHTML = `<span><strong>${a.teacherName}</strong> → ${a.className}${a.section ? ' - ' + a.section : ''} (${a.subject})</span>`;
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'btn btn--ghost btn--sm';
      rmBtn.textContent = 'Remove';
      rmBtn.addEventListener('click', async () => {
        await apiRequest(`/classes/${a.classId}/teachers/${a.id}`, { method: 'DELETE' });
        await refreshInstitutionData();
      });
      row.appendChild(rmBtn);
      assignEl.appendChild(row);
    });
  }
}

function renderStudents(students, enrolments, instId) {
  const memEl = document.getElementById('inst-students-list');
  memEl.innerHTML = '';
  if (!students.length) {
    memEl.innerHTML = '<p class="form-hint">No students joined yet.</p>';
  } else {
    students.forEach((m) => {
      const row = document.createElement('div');
      row.className = 'portal-row';
      row.innerHTML = `<span><strong>${m.fullName}</strong> <span class="status-badge ${m.status === 'active' ? 'status-badge--success' : 'status-badge--warning'}">${m.status}</span></span>`;
      if (m.status === 'pending') {
        const approveBtn = document.createElement('button');
        approveBtn.type = 'button';
        approveBtn.className = 'btn btn--primary btn--sm';
        approveBtn.textContent = 'Approve';
        approveBtn.addEventListener('click', async () => {
          await apiRequest(`/institutions/${instId}/memberships/${m.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ decision: 'active' })
          });
          await refreshInstitutionData();
        });
        row.appendChild(approveBtn);
      }
      memEl.appendChild(row);
    });
  }

  const enrolEl = document.getElementById('inst-enrolments-list');
  enrolEl.innerHTML = '';
  if (!enrolments.length) {
    enrolEl.innerHTML = '<p class="form-hint">No class enrolments yet.</p>';
  } else {
    enrolments.forEach((e) => {
      const row = document.createElement('div');
      row.className = 'portal-row';
      row.innerHTML = `<span><strong>${e.studentName}</strong> → ${e.className}${e.section ? ' - ' + e.section : ''} <span class="status-badge ${e.status === 'active' ? 'status-badge--success' : 'status-badge--warning'}">${e.status}</span></span>`;
      if (e.status === 'pending') {
        const approveBtn = document.createElement('button');
        approveBtn.type = 'button';
        approveBtn.className = 'btn btn--primary btn--sm';
        approveBtn.textContent = 'Approve';
        approveBtn.addEventListener('click', async () => {
          await apiRequest(`/institutions/${instId}/enrolments/${e.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ decision: 'active' })
          });
          await refreshInstitutionData();
        });
        row.appendChild(approveBtn);
      }
      enrolEl.appendChild(row);
    });
  }

  const activeStudents = students.filter((s) => s.status === 'active');
  const transferSel = document.getElementById('transfer-student-select');
  transferSel.innerHTML = activeStudents.length
    ? activeStudents.map((s) => `<option value="${s.userId}">${s.fullName}</option>`).join('')
    : '<option value="">No active students</option>';
}

function renderGuardians(relationships, instId) {
  const el = document.getElementById('inst-guardians-list');
  el.innerHTML = '';
  if (!relationships.length) {
    el.innerHTML = '<p class="form-hint">No guardian requests for this institution’s students.</p>';
    return;
  }
  relationships.forEach((r) => {
    const row = document.createElement('div');
    row.className = 'portal-row';
    row.innerHTML = `<span><strong>${r.guardianName}</strong> → ${r.studentName} <span class="status-badge ${r.status === 'approved' ? 'status-badge--success' : 'status-badge--warning'}">${r.status}</span></span>`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = r.status === 'approved' ? 'btn btn--ghost btn--sm' : 'btn btn--primary btn--sm';
    btn.textContent = r.status === 'approved' ? 'Revoke' : 'Verify';
    btn.addEventListener('click', async () => {
      await apiRequest(`/institutions/${instId}/guardians/${r.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ decision: r.status === 'approved' ? 'revoked' : 'approved' })
      });
      await refreshInstitutionData();
    });
    row.appendChild(btn);
    el.appendChild(row);
  });
}

function renderResources(resources) {
  const el = document.getElementById('inst-resources-list');
  el.innerHTML = resources.length
    ? resources.map((r) => `
      <div class="portal-row">
        <div><strong>${r.title}</strong> <span class="form-hint">${r.subject} · ${r.classId?.className || ''}${r.classId?.section ? ' - ' + r.classId.section : ''}</span></div>
      </div>
    `).join('')
    : '<p class="form-hint">No teacher-published resources yet.</p>';
}

loadInstitutionPortal();
