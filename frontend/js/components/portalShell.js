import { apiRequest } from '../services/apiClient.js';
import { getPortalUrl, performLogout } from '../core/authState.js';
import { initSarthiFloatingWidget } from '../sarthi/sarthiWidget.js';
import { initCapabilityManager } from '../offline/capabilityManager.js';
import { initSyncScheduler } from '../offline/syncManager.js';
import { initOfflineUiControls } from '../offline/offlineUi.js';
import { initSiteTranslator } from './siteTranslator.js';

function registerSaarthaServiceWorker() {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .then((reg) => {
        reg.update().catch(() => {});
      })
      .catch(() => {});
  }
}

const LUCIDE_ICON_PATHS = {
  overview: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  labs: '<path d="M10 2v7.527a2 2 0 0 1-.211.896L4.72 20.55a1 1 0 0 0 .9 1.45h12.76a1 1 0 0 0 .9-1.45l-5.069-10.127A2 2 0 0 1 14 9.527V2"/><path d="M8.5 2h7"/><path d="M7 16h10"/>',
  skills: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  tutor: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M9 10h.01"/><path d="M15 10h.01"/>',
  classes: '<path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>',
  'my-learning': '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
  progress: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  students: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  teachers: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><polyline points="16 11 18 13 22 9"/>',
  resources: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  activities: '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
  children: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  linking: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  'parents-resources': '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>'
};

function makeSvgIcon(pathMarkup, size = 19) {
  return `<svg class="sidebar-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${pathMarkup}</svg>`;
}

function upgradeSidebarStructure(sidebar, user) {
  if (!sidebar) return;

  // Upgrade brand wordmark into sleek left-looking mosaic icon + expanding SAARTH label + minimalist pin toggle
  const wordmark = sidebar.querySelector('.wordmark');
  if (wordmark && !wordmark.querySelector('.sidebar-brand-mark')) {
    const headerRow = document.createElement('div');
    headerRow.className = 'sidebar-brand-row';
    wordmark.parentNode.insertBefore(headerRow, wordmark);
    headerRow.appendChild(wordmark);

    wordmark.classList.add('sidebar-brand');
    wordmark.innerHTML = `
      <span class="sidebar-brand-mark" aria-hidden="true">
        <img src="/assets/images/saarth-icon.jpg" alt="" class="sidebar-brand-img" />
      </span>
      <span class="sidebar-label sidebar-brand-text">SAARTH</span>
    `;

    const pinBtn = document.createElement('button');
    pinBtn.type = 'button';
    pinBtn.id = 'portal-sidebar-pin';
    pinBtn.className = 'sidebar-pin-btn';
    pinBtn.title = 'Pin sidebar open';
    pinBtn.setAttribute('aria-label', 'Pin sidebar open');
    pinBtn.setAttribute('aria-pressed', 'false');
    pinBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="17" x2="12" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/></svg>';
    headerRow.appendChild(pinBtn);
  }

  // Mobile close button (X) inside mobile overlay drawer
  if (!sidebar.querySelector('#portal-mobile-close')) {
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'portal-mobile-close';
    closeBtn.className = 'sidebar-mobile-close';
    closeBtn.setAttribute('aria-label', 'Close menu');
    closeBtn.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    sidebar.insertBefore(closeBtn, sidebar.firstChild);
  }

  // Upgrade nav buttons to icon + animated sidebar-label + hover nudge
  sidebar.querySelectorAll('.portal-nav button[data-section]').forEach((btn) => {
    if (btn.querySelector('.sidebar-icon')) return;
    const section = btn.dataset.section || 'overview';
    const labelText = (btn.textContent || '').trim();
    const iconSvg = makeSvgIcon(LUCIDE_ICON_PATHS[section] || LUCIDE_ICON_PATHS.overview, 19);
    btn.setAttribute('title', labelText);
    btn.innerHTML = `${iconSvg}<span class="sidebar-label">${labelText}</span>`;
  });

  // Add footer links (Sign Out + User chip at bottom of sidebar, matching SidebarDemo)
  if (!sidebar.querySelector('.sidebar-footer')) {
    const footer = document.createElement('div');
    footer.className = 'sidebar-footer';
    footer.innerHTML = `
      <button type="button" id="sidebar-logout-btn" class="sidebar-footer-action" title="Sign Out">
        ${makeSvgIcon('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>', 18)}
        <span class="sidebar-label">Sign Out</span>
      </button>
      <button type="button" id="sidebar-user-btn" class="sidebar-user-pill" title="${user.fullName || 'Account Settings'}">
        <span id="portal-sidebar-avatar" class="avatar-circle avatar-circle--sm" aria-hidden="true">S</span>
        <span class="sidebar-label sidebar-user-meta">
          <strong id="portal-sidebar-user-name"></strong>
          <small id="portal-sidebar-user-role"></small>
        </span>
      </button>
    `;
    sidebar.appendChild(footer);

    footer.querySelector('#sidebar-logout-btn')?.addEventListener('click', () => performLogout());
    footer.querySelector('#sidebar-user-btn')?.addEventListener('click', () => {
      sidebar.querySelector('.portal-nav button[data-section="settings"]')?.click();
    });
  }
}

function upgradeMobileToggleIcon(sidebarToggle) {
  if (!sidebarToggle || sidebarToggle.dataset.iconUpgraded) return;
  sidebarToggle.dataset.iconUpgraded = '1';
  sidebarToggle.setAttribute('aria-label', 'Toggle navigation menu');
  sidebarToggle.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/></svg><span class="sidebar-toggle-text">Menu</span>';
}

export function initPortalShell(user, onSectionChange) {
  const nameEl = document.getElementById('portal-user-name');
  const roleEl = document.getElementById('portal-user-role');
  const avatarEl = document.getElementById('portal-avatar');
  const logoutBtn = document.getElementById('btn-logout');
  const sidebarToggle = document.getElementById('portal-sidebar-toggle');
  const sidebar = document.getElementById('portal-sidebar');
  const portalLayout = document.querySelector('.portal-layout');
  const navButtons = document.querySelectorAll('.portal-nav button[data-section]');
  const roleSwitcher = document.getElementById('role-switcher');

  if (portalLayout) portalLayout.classList.add('portal-shell-v2');
  upgradeSidebarStructure(sidebar, user);
  upgradeMobileToggleIcon(sidebarToggle);

  const sideNameEl = document.getElementById('portal-sidebar-user-name');
  const sideRoleEl = document.getElementById('portal-sidebar-user-role');
  const sideAvatarEl = document.getElementById('portal-sidebar-avatar');

  if (nameEl) nameEl.textContent = user.fullName || 'SAARTH User';
  if (roleEl) roleEl.textContent = user.activeRole.replace('_', ' ');
  if (sideNameEl) sideNameEl.textContent = user.fullName || 'SAARTH User';
  if (sideRoleEl) sideRoleEl.textContent = user.activeRole.replace('_', ' ');

  if (avatarEl) renderAvatar(avatarEl, user);
  if (sideAvatarEl) renderAvatar(sideAvatarEl, user);

  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => performLogout());
  }

  // Hover-expand desktop icon rail + minimalist inside-sidebar pin toggle + mobile drawer
  if (portalLayout && sidebar) {
    let isPinned = sessionStorage.getItem('saarth_sidebar_pinned') === 'true';
    const pinBtn = document.getElementById('portal-sidebar-pin');

    const syncSidebarState = (hovered = false) => {
      const isDesktop = window.innerWidth > 768;
      if (isDesktop) {
        const expanded = isPinned || hovered;
        sidebar.classList.toggle('is-open', expanded);
        sidebar.classList.remove('is-mobile-open');
        portalLayout.classList.toggle('is-sidebar-expanded', expanded);
        portalLayout.classList.toggle('is-sidebar-pinned', isPinned);
        if (pinBtn) {
          pinBtn.classList.toggle('is-pinned', isPinned);
          pinBtn.setAttribute('aria-pressed', String(isPinned));
          pinBtn.title = isPinned ? 'Unpin sidebar' : 'Pin sidebar open';
        }
        if (sidebarToggle) {
          sidebarToggle.setAttribute('aria-expanded', String(expanded));
        }
      } else {
        const mobileOpen = sidebar.classList.contains('is-mobile-open');
        sidebar.classList.toggle('is-open', mobileOpen);
        portalLayout.classList.toggle('is-sidebar-expanded', mobileOpen);
        if (sidebarToggle) {
          sidebarToggle.setAttribute('aria-expanded', String(mobileOpen));
          const lbl = sidebarToggle.querySelector('.sidebar-toggle-text');
          if (lbl) lbl.textContent = 'Menu';
        }
      }
    };

    syncSidebarState(false);

    sidebar.addEventListener('mouseenter', () => {
      if (window.innerWidth > 768) syncSidebarState(true);
    });
    sidebar.addEventListener('mouseleave', () => {
      if (window.innerWidth > 768) syncSidebarState(false);
    });
    sidebar.addEventListener('focusin', () => {
      if (window.innerWidth > 768) syncSidebarState(true);
    });
    sidebar.addEventListener('focusout', (e) => {
      if (window.innerWidth > 768 && !sidebar.contains(e.relatedTarget)) {
        syncSidebarState(false);
      }
    });

    if (pinBtn) {
      pinBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        isPinned = !isPinned;
        sessionStorage.setItem('saarth_sidebar_pinned', String(isPinned));
        syncSidebarState(isPinned);
      });
    }

    if (sidebarToggle) {
      sidebarToggle.addEventListener('click', () => {
        if (window.innerWidth <= 768) {
          sidebar.classList.toggle('is-mobile-open');
          syncSidebarState(false);
        }
      });
    }

    sidebar.querySelector('#portal-mobile-close')?.addEventListener('click', () => {
      sidebar.classList.remove('is-mobile-open');
      syncSidebarState(false);
    });

    window.addEventListener('resize', () => syncSidebarState(false));
  }

  navButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      navButtons.forEach((b) => b.removeAttribute('aria-current'));
      btn.setAttribute('aria-current', 'page');
      if (sidebar && window.innerWidth <= 768) {
        sidebar.classList.remove('is-mobile-open');
        sidebar.classList.remove('is-open');
      }
      if (sidebarToggle && window.innerWidth <= 768) {
        sidebarToggle.setAttribute('aria-expanded', 'false');
      }
      if (onSectionChange) onSectionChange(btn.dataset.section);
      window.dispatchEvent(new CustomEvent('saartha:context-changed', { detail: { section: btn.dataset.section } }));
    });
  });

  // Mount persistent SAARTHI Voice & Screen-Aware Agent across all 4 portals
  initSarthiFloatingWidget(user);

  // Initialize Offline-First PWA shell, capability monitor, common sync queue & subtle status pill
  registerSaarthaServiceWorker();
  initCapabilityManager();
  initSyncScheduler(user.id);
  initOfflineUiControls(user);

  // Mount Site-Wide Contextual Indian-Language Translator (defaults strictly to English)
  initSiteTranslator();

  if (roleSwitcher && user.roles && user.roles.length > 1) {
    roleSwitcher.classList.remove('hidden');
    roleSwitcher.innerHTML = user.roles
      .map((r) => `<option value="${r}" ${r === user.activeRole ? 'selected' : ''}>Role: ${r}</option>`)
      .join('');
    roleSwitcher.addEventListener('change', async (e) => {
      const nextRole = e.target.value;
      await apiRequest('/auth/switch-role', {
        method: 'POST',
        body: JSON.stringify({ role: nextRole })
      });
      window.location.assign(getPortalUrl(nextRole));
    });
  }
}

export function renderAvatar(container, user) {
  if (!container) return;
  container.innerHTML = '';
  if (user.avatarUrl) {
    const img = document.createElement('img');
    img.src = user.avatarUrl;
    img.alt = `${user.fullName}'s profile photograph`;
    container.appendChild(img);
  } else {
    const initials = (user.fullName || 'S')
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || '')
      .join('');
    container.textContent = initials || 'S';
  }
}

export function bindProfileSettingsForm(user, { onAvatarUpdated }) {
  const profileForm = document.getElementById('profile-update-form');
  const avatarForm = document.getElementById('avatar-upload-form');
  const removeAvatarBtn = document.getElementById('btn-remove-avatar');
  const revokeAllBtn = document.getElementById('btn-revoke-all');
  const settingsAlert = document.getElementById('settings-alert');
  const settingsAvatarPreview = document.getElementById('settings-avatar-preview');
  const settingsFileName = document.getElementById('settings-avatar-filename');

  if (settingsAvatarPreview) {
    renderAvatar(settingsAvatarPreview, user);
  }

  const syncAllAvatars = (u) => {
    renderAvatar(document.getElementById('portal-avatar'), u);
    renderAvatar(document.getElementById('portal-sidebar-avatar'), u);
    renderAvatar(document.getElementById('settings-avatar-preview'), u);
    if (onAvatarUpdated) onAvatarUpdated(u);
  };

  const showSettingsMsg = (type, msg) => {
    if (!settingsAlert) return;
    settingsAlert.className = `alert alert--${type}`;
    settingsAlert.textContent = msg;
    settingsAlert.classList.remove('hidden');
  };

  if (profileForm) {
    const nameInput = profileForm.querySelector('[name="fullName"]');
    const langSelect = profileForm.querySelector('[name="preferredLanguage"]');
    if (nameInput) nameInput.value = user.fullName || '';
    if (langSelect) langSelect.value = user.preferredLanguage || 'en';

    profileForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(profileForm).entries());
      try {
        const res = await apiRequest('/users/profile', {
          method: 'PATCH',
          body: JSON.stringify(body)
        });
        const topName = document.getElementById('portal-user-name');
        const sideName = document.getElementById('portal-sidebar-user-name');
        if (topName) topName.textContent = res.data.fullName;
        if (sideName) sideName.textContent = res.data.fullName;
        showSettingsMsg('success', 'Profile preferences updated.');
      } catch (err) {
        showSettingsMsg('error', err.message);
      }
    });
  }

  if (avatarForm) {
    const fileInput = avatarForm.querySelector('input[type="file"]');
    if (fileInput && settingsFileName) {
      fileInput.addEventListener('change', () => {
        settingsFileName.textContent = fileInput.files?.[0]?.name || 'No file selected';
      });
    }

    avatarForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!fileInput?.files?.length) {
        showSettingsMsg('error', 'Please choose an image file first.');
        return;
      }
      const fd = new FormData();
      fd.append('avatar', fileInput.files[0]);
      try {
        const res = await apiRequest('/uploads/avatar', { method: 'POST', body: fd });
        user.avatarUrl = res.data.avatarUrl;
        syncAllAvatars(user);
        showSettingsMsg('success', 'Profile photograph updated.');
      } catch (err) {
        showSettingsMsg('error', err.message);
      }
    });
  }

  if (removeAvatarBtn) {
    removeAvatarBtn.addEventListener('click', async () => {
      try {
        await apiRequest('/uploads/avatar', { method: 'DELETE' });
        user.avatarUrl = null;
        if (settingsFileName) settingsFileName.textContent = 'No file selected';
        syncAllAvatars(user);
        showSettingsMsg('success', 'Profile photograph removed.');
      } catch (err) {
        showSettingsMsg('error', err.message);
      }
    });
  }

  if (revokeAllBtn) {
    revokeAllBtn.addEventListener('click', async () => {
      try {
        await apiRequest('/auth/revoke-all', { method: 'POST', body: JSON.stringify({}) });
        window.location.replace('/login.html');
      } catch (err) {
        showSettingsMsg('error', err.message);
      }
    });
  }
}
