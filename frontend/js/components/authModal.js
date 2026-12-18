import { apiRequest } from '../services/apiClient.js';
import { getPortalUrl, bindTenDigitMobileInputs, validateTenDigitMobileForm } from '../core/authState.js';

export function initAuthModal() {
  const modal = document.getElementById('saarth-auth-modal');
  if (!modal) return;

  const btnOpenLogin = document.getElementById('open-login-modal');
  const btnOpenSignup = document.getElementById('open-signup-modal');
  const navOpenLogin = document.getElementById('nav-open-login');
  const navOpenSignup = document.getElementById('nav-open-signup');
  const btnClose = document.getElementById('close-auth-modal');
  const modeTabs = modal.querySelectorAll('[data-auth-mode]');

  const viewLogin = document.getElementById('modal-view-login');
  const viewSignup = document.getElementById('modal-view-signup');
  const viewForgot = document.getElementById('modal-view-forgot');
  const viewVerify = document.getElementById('modal-view-verify');

  const roleTabs = modal.querySelectorAll('.modal-role-tab');
  const formStudent = document.getElementById('modal-form-student');
  const formTeacher = document.getElementById('modal-form-teacher');
  const formParent = document.getElementById('modal-form-parent');
  const formInstitute = document.getElementById('modal-form-institute');

  const loginAlert = document.getElementById('modal-login-alert');
  const signupAlert = document.getElementById('modal-signup-alert');
  const forgotAlert = document.getElementById('modal-forgot-alert');
  const verifyAlert = document.getElementById('modal-verify-alert');

  function showAlert(el, type, msg) {
    if (!el) return;
    el.className = `alert alert--${type}`;
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function clearAlerts() {
    [loginAlert, signupAlert, forgotAlert, verifyAlert].forEach((el) => {
      if (el) el.classList.add('hidden');
    });
  }

  function switchView(mode) {
    clearAlerts();
    [viewLogin, viewSignup, viewForgot, viewVerify].forEach((v) => {
      if (v) v.classList.add('hidden');
    });
    if (mode === 'login' && viewLogin) viewLogin.classList.remove('hidden');
    else if (mode === 'signup' && viewSignup) viewSignup.classList.remove('hidden');
    else if (mode === 'forgot' && viewForgot) viewForgot.classList.remove('hidden');
    else if (mode === 'verify' && viewVerify) viewVerify.classList.remove('hidden');

    modeTabs.forEach((tab) => {
      const target = tab.dataset.authMode;
      const active = (mode === 'login' || mode === 'forgot' || mode === 'verify')
        ? target === 'login'
        : target === 'signup';
      tab.setAttribute('aria-selected', String(active));
    });
  }

  function selectRole(role) {
    roleTabs.forEach((tab) => {
      tab.setAttribute('aria-selected', String(tab.dataset.role === role));
    });
    if (formStudent) formStudent.classList.toggle('hidden', role !== 'student');
    if (formTeacher) formTeacher.classList.toggle('hidden', role !== 'teacher');
    if (formParent) formParent.classList.toggle('hidden', role !== 'parent');
    if (formInstitute) formInstitute.classList.toggle('hidden', role !== 'institute');
    clearAlerts();
  }

  function openModal(mode = 'login', role = 'student') {
    switchView(mode);
    if (mode === 'signup') selectRole(role);
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    const firstInput = modal.querySelector('section:not(.hidden) input:not([type="hidden"]), section:not(.hidden) select');
    if (firstInput) setTimeout(() => firstInput.focus(), 40);
  }

  function closeModal() {
    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
  }

  if (btnOpenLogin) btnOpenLogin.addEventListener('click', () => openModal('login'));
  if (btnOpenSignup) btnOpenSignup.addEventListener('click', () => openModal('signup', 'student'));
  if (navOpenLogin) navOpenLogin.addEventListener('click', () => openModal('login'));
  if (navOpenSignup) navOpenSignup.addEventListener('click', () => openModal('signup', 'student'));
  if (btnClose) btnClose.addEventListener('click', closeModal);

  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
      closeModal();
    }
  });

  modeTabs.forEach((tab) => {
    tab.addEventListener('click', () => switchView(tab.dataset.authMode));
  });

  roleTabs.forEach((tab) => {
    tab.addEventListener('click', () => selectRole(tab.dataset.role));
  });

  document.getElementById('modal-show-forgot')?.addEventListener('click', () => switchView('forgot'));
  document.getElementById('modal-show-verify')?.addEventListener('click', () => switchView('verify'));
  modal.querySelectorAll('.modal-back-login').forEach((btn) => {
    btn.addEventListener('click', () => switchView('login'));
  });

  // Student pathway toggle (Independent vs Institution)
  const pathwayBtns = modal.querySelectorAll('.modal-pathway-option');
  const stuTypeInput = document.getElementById('modal-studentType');
  const indFields = document.getElementById('modal-independent-fields');
  const instFields = document.getElementById('modal-institution-fields');

  pathwayBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.pathway;
      if (stuTypeInput) stuTypeInput.value = p;
      pathwayBtns.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      if (indFields) indFields.classList.toggle('hidden', p !== 'independent');
      if (instFields) instFields.classList.toggle('hidden', p !== 'institution');
    });
  });

  document.getElementById('modal-stu-age-range')?.addEventListener('change', (e) => {
    const isMinor = ['under_13', '13_to_17'].includes(e.target.value);
    document.getElementById('modal-minor-consent-box')?.classList.toggle('hidden', !isMinor);
  });

  // Login submit
  document.getElementById('modal-login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlerts();
    const identifier = document.getElementById('modal-login-identifier').value.trim();
    const password = document.getElementById('modal-login-password').value;
    try {
      const res = await apiRequest('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password })
      });
      window.location.assign(getPortalUrl(res.data.user.activeRole));
    } catch (err) {
      showAlert(loginAlert, 'error', err.message || 'Unable to sign in.');
    }
  });

  // Forgot & Reset
  document.getElementById('modal-forgot-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const identifier = document.getElementById('modal-forgot-identifier').value.trim();
    try {
      const res = await apiRequest('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ identifier })
      });
      let msg = res.message;
      if (res.data?.recovery?.devToken) {
        msg += ` [Dev Token: ${res.data.recovery.devToken}]`;
      }
      showAlert(forgotAlert, 'success', msg);
      document.getElementById('modal-reset-form')?.classList.remove('hidden');
    } catch (err) {
      showAlert(forgotAlert, 'error', err.message || 'Recovery failed.');
    }
  });

  document.getElementById('modal-reset-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const token = document.getElementById('modal-reset-token').value.trim();
    const newPassword = document.getElementById('modal-reset-password').value;
    try {
      const res = await apiRequest('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword })
      });
      showAlert(forgotAlert, 'success', res.message);
    } catch (err) {
      showAlert(forgotAlert, 'error', err.message || 'Reset failed.');
    }
  });

  document.getElementById('modal-verify-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const channel = document.getElementById('modal-verify-channel').value;
    const target = document.getElementById('modal-verify-target').value.trim();
    const token = document.getElementById('modal-verify-token').value.trim();
    try {
      const res = await apiRequest('/auth/verify', {
        method: 'POST',
        body: JSON.stringify({ channel, target, token })
      });
      showAlert(verifyAlert, 'success', res.message);
    } catch (err) {
      showAlert(verifyAlert, 'error', err.message || 'Verification failed.');
    }
  });

  // Enforce strict 10-digit mobile number across all signup forms (rejects 9 or 11 digits)
  bindTenDigitMobileInputs([formStudent, formTeacher, formParent, formInstitute]);
  const validateStrictMobileForm = (formEl) =>
    validateTenDigitMobileForm(formEl, (msg) => showAlert(signupAlert, 'error', msg));

  // Multipart & JSON Registrations
  async function submitMultipart(endpoint, formEl) {
    clearAlerts();
    if (!validateStrictMobileForm(formEl)) return;
    try {
      const res = await apiRequest(endpoint, {
        method: 'POST',
        body: new FormData(formEl)
      });
      window.location.assign(getPortalUrl(res.data.user.activeRole));
    } catch (err) {
      showAlert(signupAlert, 'error', err.message || 'Registration failed.');
    }
  }

  formStudent?.addEventListener('submit', (e) => {
    e.preventDefault();
    submitMultipart('/auth/register/student', formStudent);
  });

  formTeacher?.addEventListener('submit', (e) => {
    e.preventDefault();
    submitMultipart('/auth/register/teacher', formTeacher);
  });

  formParent?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlerts();
    if (!validateStrictMobileForm(formParent)) return;
    try {
      const body = Object.fromEntries(new FormData(formParent).entries());
      const res = await apiRequest('/auth/register/parent', {
        method: 'POST',
        body: JSON.stringify(body)
      });
      window.location.assign(getPortalUrl(res.data.user.activeRole));
    } catch (err) {
      showAlert(signupAlert, 'error', err.message || 'Registration failed.');
    }
  });

  formInstitute?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlerts();
    if (!validateStrictMobileForm(formInstitute)) return;
    try {
      const body = Object.fromEntries(new FormData(formInstitute).entries());
      const res = await apiRequest('/auth/register/institution-admin', {
        method: 'POST',
        body: JSON.stringify(body)
      });
      window.location.assign(getPortalUrl(res.data.user.activeRole));
    } catch (err) {
      showAlert(signupAlert, 'error', err.message || 'Institute registration failed.');
    }
  });

  // Support URL hash/query opening directly if navigated with ?auth=login or ?auth=signup
  const params = new URLSearchParams(window.location.search);
  const authMode = params.get('auth');
  const authRole = params.get('role');
  if (authMode === 'login') openModal('login');
  else if (authMode === 'signup') openModal('signup', ['student', 'teacher', 'parent', 'institute'].includes(authRole) ? authRole : 'student');
}
