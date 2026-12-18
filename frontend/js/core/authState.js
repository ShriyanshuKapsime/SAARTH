import { APP_CONFIG } from '../config/appConfig.js';
import { apiRequest, setCsrfToken } from '../services/apiClient.js';
import {
  saveOfflineUserSnapshot,
  getAuthorizedOfflineUser,
  clearOfflineAuthSessionOnLogout
} from '../offline/localDb.js';

export function getPortalUrl(role) {
  return APP_CONFIG.portalRoutes[role] || '/student.html';
}

/**
 * Enforces an exact 10-digit mandatory mobile number (blocks 9 or 11 digits) on signup forms.
 */
export function bindTenDigitMobileInputs(forms) {
  (forms || []).forEach((f) => {
    const inp = f?.querySelector('input[name="mobile"]');
    if (!inp) return;
    inp.addEventListener('input', () => {
      const cleaned = inp.value.replace(/\D/g, '').slice(0, 10);
      if (inp.value !== cleaned) inp.value = cleaned;
    });
  });
}

export function validateTenDigitMobileForm(formEl, onError) {
  const mobileEl = formEl?.querySelector('input[name="mobile"]');
  if (!mobileEl) return true;
  const digits = String(mobileEl.value || '').replace(/\D/g, '');
  if (digits.length !== 10) {
    if (onError) onError('Please enter an exact 10-digit mobile number (not 9 or 11 digits).');
    mobileEl.focus();
    return false;
  }
  if (digits.startsWith('0')) {
    if (onError) onError('Please enter a valid 10-digit mobile number (cannot start with 0).');
    mobileEl.focus();
    return false;
  }
  mobileEl.value = digits;
  return true;
}

export async function fetchSessionUser(expectedRole = null) {
  try {
    const res = await apiRequest('/auth/me');
    if (res.data?.csrfToken) setCsrfToken(res.data.csrfToken);
    if (res.data?.user) {
      await saveOfflineUserSnapshot(res.data.user).catch(() => {});
    }
    return res.data.user;
  } catch (err) {
    if (err.status === 401) {
      // Attempt silent refresh once
      try {
        await apiRequest('/auth/refresh', { method: 'POST', body: JSON.stringify({}) });
        const retry = await apiRequest('/auth/me');
        if (retry.data?.csrfToken) setCsrfToken(retry.data.csrfToken);
        if (retry.data?.user) {
          await saveOfflineUserSnapshot(retry.data.user).catch(() => {});
        }
        return retry.data.user;
      } catch (refreshErr) {
        if (!refreshErr.status) {
          return getAuthorizedOfflineUser(expectedRole);
        }
        return null;
      }
    }
    // Network unreachable (Device Offline): resume ONLY if an unexpired authorized local user snapshot exists
    if (!err.status) {
      return getAuthorizedOfflineUser(expectedRole);
    }
    return null;
  }
}

export async function requirePortalSession(expectedRole) {
  const user = await fetchSessionUser(expectedRole);
  if (!user) {
    window.location.replace('/?auth=login');
    return null;
  }
  if (expectedRole && user.activeRole !== expectedRole) {
    window.location.replace(getPortalUrl(user.activeRole));
    return null;
  }
  return user;
}

export async function performLogout() {
  try {
    await apiRequest('/auth/logout', { method: 'POST', body: JSON.stringify({}) });
  } catch {
    // Redirect even if session was already expired or device is offline
  }
  await clearOfflineAuthSessionOnLogout().catch(() => {});
  window.location.replace('/?auth=login');
}
