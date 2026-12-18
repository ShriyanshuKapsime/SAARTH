import { APP_CONFIG } from '../config/appConfig.js';

let csrfToken = null;
let inFlightRefreshPromise = null;

export function setCsrfToken(token) {
  if (token) csrfToken = token;
}

export function getCsrfToken() {
  return csrfToken;
}

function isAuthBootstrapOrSessionEndpoint(path) {
  return /^\/auth\/(login|refresh|logout|register|verify|forgot-password|reset-password)/.test(String(path || ''));
}

/**
 * Single-flight session token refresher so multiple parallel 401 responses
 * coalesce onto one /auth/refresh rotation and update CSRF token cleanly.
 */
export async function refreshSessionOnce() {
  if (inFlightRefreshPromise) return inFlightRefreshPromise;
  inFlightRefreshPromise = (async () => {
    try {
      const headers = new Headers({ 'Content-Type': 'application/json' });
      if (csrfToken) headers.set('X-CSRF-Token', csrfToken);
      const res = await fetch(`${APP_CONFIG.apiBase}/auth/refresh`, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({})
      });
      const ct = res.headers.get('content-type') || '';
      const payload = ct.includes('application/json') ? await res.json().catch(() => null) : null;
      if (payload?.data?.csrfToken) {
        setCsrfToken(payload.data.csrfToken);
      }
      return res.ok;
    } catch {
      return false;
    } finally {
      inFlightRefreshPromise = null;
    }
  })();
  return inFlightRefreshPromise;
}

export async function apiRequest(path, options = {}, _retriedAfterRefresh = false) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});

  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken) {
    headers.set('X-CSRF-Token', csrfToken);
  }

  const response = await fetch(`${APP_CONFIG.apiBase}${path}`, {
    ...options,
    method,
    headers,
    credentials: 'include'
  });

  if (response.status === 401 && !_retriedAfterRefresh && !isAuthBootstrapOrSessionEndpoint(path)) {
    const refreshed = await refreshSessionOnce();
    if (refreshed) {
      return apiRequest(path, options, true);
    }
  }

  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json')
    ? await response.json()
    : { success: response.ok, message: response.statusText };

  if (!response.ok) {
    const err = new Error(payload.message || 'Request failed.');
    err.status = response.status;
    err.code = payload.code || 'API_ERROR';
    err.payload = payload;
    throw err;
  }

  if (payload?.data?.csrfToken) {
    setCsrfToken(payload.data.csrfToken);
  }

  return payload;
}
