import { apiRequest } from '../services/apiClient.js';
import { fetchSessionUser, getPortalUrl } from '../core/authState.js';
import { initSiteTranslator } from '../components/siteTranslator.js';

initSiteTranslator();

const panelLogin = document.getElementById('panel-login');
const panelForgot = document.getElementById('panel-forgot');
const panelVerify = document.getElementById('panel-verify');

function showPanel(panel) {
  [panelLogin, panelForgot, panelVerify].forEach((p) => p.classList.add('hidden'));
  panel.classList.remove('hidden');
}

function showAlert(el, type, message) {
  el.className = `alert alert--${type}`;
  el.textContent = message;
  el.classList.remove('hidden');
}

(async () => {
  const existingUser = await fetchSessionUser();
  if (existingUser) {
    window.location.replace(getPortalUrl(existingUser.activeRole));
  }
})();

document.getElementById('btn-show-forgot').addEventListener('click', () => showPanel(panelForgot));
document.getElementById('btn-show-verify').addEventListener('click', () => showPanel(panelVerify));
document.querySelectorAll('.btn-back-login').forEach((btn) => {
  btn.addEventListener('click', () => showPanel(panelLogin));
});

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const alertEl = document.getElementById('login-alert');
  alertEl.classList.add('hidden');

  const identifier = document.getElementById('login-identifier').value.trim();
  const password = document.getElementById('login-password').value;

  try {
    const res = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password })
    });
    const role = res.data.user.activeRole;
    window.location.assign(getPortalUrl(role));
  } catch (err) {
    showAlert(alertEl, 'error', err.message || 'Unable to sign in.');
  }
});

document.getElementById('forgot-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const alertEl = document.getElementById('forgot-alert');
  const identifier = document.getElementById('forgot-identifier').value.trim();

  try {
    const res = await apiRequest('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ identifier })
    });
    let msg = res.message;
    if (res.data?.recovery?.devToken) {
      msg += ` [Dev Mode Token: ${res.data.recovery.devToken}]`;
    }
    showAlert(alertEl, 'success', msg);
    document.getElementById('reset-form').classList.remove('hidden');
  } catch (err) {
    showAlert(alertEl, 'error', err.message);
  }
});

document.getElementById('reset-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const alertEl = document.getElementById('forgot-alert');
  const token = document.getElementById('reset-token').value.trim();
  const newPassword = document.getElementById('reset-password').value;

  try {
    const res = await apiRequest('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, newPassword })
    });
    showAlert(alertEl, 'success', res.message);
  } catch (err) {
    showAlert(alertEl, 'error', err.message);
  }
});

document.getElementById('verify-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const alertEl = document.getElementById('verify-alert');
  const channel = document.getElementById('verify-channel').value;
  const target = document.getElementById('verify-target').value.trim();
  const token = document.getElementById('verify-token').value.trim();

  try {
    const res = await apiRequest('/auth/verify', {
      method: 'POST',
      body: JSON.stringify({ channel, target, token })
    });
    showAlert(alertEl, 'success', res.message);
  } catch (err) {
    showAlert(alertEl, 'error', err.message);
  }
});
