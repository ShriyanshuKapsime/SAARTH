// Subtle SAARTH Offline Indicator & Download/Sync Manager UI
// Fits cleanly inside existing portal topbar without redesigning portals or interrupting workflow.

import { getCapabilitySnapshot, subscribeCapabilities, setConfiguredSchoolHubUrl, getConfiguredSchoolHubUrl } from './capabilityManager.js';
import { getSyncStatus, subscribeSyncStatus, triggerSyncNow, getUserSyncQueue } from './syncManager.js';
import {
  listCatalogWithDownloadStatus,
  downloadLearningPackage,
  removeDownloadedPackage,
  cancelPackageDownload,
  subscribeDownloads
} from './downloadManager.js';
import { getStorageUsageSummary } from './localDb.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtBytes(bytes) {
  if (!bytes) return '--';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function initOfflineUiControls(user) {
  if (!user || document.getElementById('saartha-conn-pill')) return;

  const actionsBar = document.querySelector('.portal-topbar-actions');
  if (!actionsBar) return;

  const pill = document.createElement('button');
  pill.type = 'button';
  pill.id = 'saartha-conn-pill';
  pill.className = 'btn btn--ghost btn--sm offline-status-pill';
  pill.title = 'Connectivity, Offline Downloads & Sync Status';
  actionsBar.insertBefore(pill, actionsBar.firstChild);

  const modalHost = document.createElement('div');
  modalHost.id = 'saartha-offline-modal';
  modalHost.className = 'offline-modal hidden';
  modalHost.setAttribute('role', 'dialog');
  modalHost.setAttribute('aria-label', 'Offline Learning & Sync Manager');
  document.body.appendChild(modalHost);

  let isModalOpen = false;
  let pkgCatalog = [];
  let syncQueueItems = [];
  let storageStats = { supported: false, usageMb: 0, quotaMb: 0 };
  let hubInputVal = '';
  let statusBanner = null;

  function renderPill() {
    const cap = getCapabilitySnapshot();
    const sync = getSyncStatus();

    let dotClass = 'offline-dot--online';
    let label = 'Online';

    if (sync.status === 'synchronizing') {
      dotClass = 'offline-dot--syncing';
      label = `Syncing (${sync.pendingCount})`;
    } else if (sync.status === 'sync_failed' && sync.pendingCount > 0) {
      dotClass = 'offline-dot--warn';
      label = `Sync Failed (${sync.pendingCount})`;
    } else if (cap.level === 'offline') {
      dotClass = 'offline-dot--offline';
      label = sync.pendingCount > 0 ? `Offline · ${sync.pendingCount} Pending` : 'Device Offline';
    } else if (cap.level === 'school_hub') {
      dotClass = 'offline-dot--hub';
      label = sync.pendingCount > 0 ? `School Hub · ${sync.pendingCount} Pending` : 'School Network';
    } else if (sync.pendingCount > 0) {
      dotClass = 'offline-dot--syncing';
      label = `Online · ${sync.pendingCount} Queued`;
    }

    pill.innerHTML = `<span class="offline-dot ${dotClass}" aria-hidden="true"></span><span>${esc(label)}</span>`;
  }

  async function loadModalData() {
    const [catRes, qRows, stg, hubUrl] = await Promise.all([
      listCatalogWithDownloadStatus(user.id),
      getUserSyncQueue(user.id),
      getStorageUsageSummary(),
      getConfiguredSchoolHubUrl()
    ]);
    pkgCatalog = catRes.packages || [];
    syncQueueItems = qRows;
    storageStats = stg;
    hubInputVal = hubUrl || '';
    renderModal();
  }

  function renderModal() {
    if (!isModalOpen) {
      modalHost.classList.add('hidden');
      return;
    }
    modalHost.classList.remove('hidden');

    const cap = getCapabilitySnapshot();
    const sync = getSyncStatus();
    const pendingItems = syncQueueItems.filter((i) => i.status === 'pending' || i.status === 'retrying');
    const levelDesc = cap.level === 'online'
      ? 'Cloud Connected (All cloud AI, speech, downloads & sync ready)'
      : (cap.level === 'school_hub'
          ? `School Hub Network (${cap.hubName || 'Local LAN'}: cached curriculum & LAN sync ready; cloud AI offline)`
          : 'Device Offline (Downloaded chapters, deterministic labs, calculators & local quizzes ready)');

    modalHost.innerHTML = `
      <div class="offline-modal-card stack-md">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
          <div>
            <h3 style="margin:0;">Offline Downloads &amp; Sync</h3>
            <div class="form-hint">${esc(levelDesc)}</div>
          </div>
          <button type="button" id="off-close-btn" class="btn btn--ghost btn--sm">Close</button>
        </div>

        ${statusBanner ? `<div class="alert alert--${esc(statusBanner.type)}">${esc(statusBanner.msg)}</div>` : ''}

        <div class="portal-block stack-sm">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
            <div>
              <strong>Synchronization Queue</strong>
              <div class="form-hint">
                Pending: <strong>${pendingItems.length}</strong> · Last synced: ${sync.lastSyncedAt ? esc(new Date(sync.lastSyncedAt).toLocaleTimeString()) : 'Not yet'}
                ${storageStats.supported ? ` · Device storage used: ${storageStats.usageMb} MB` : ''}
              </div>
            </div>
            <button type="button" id="off-sync-now" class="btn btn--primary btn--sm" ${cap.level === 'offline' || sync.status === 'synchronizing' ? 'disabled' : ''}>
              ${sync.status === 'synchronizing' ? 'Synchronizing...' : 'Sync Now'}
            </button>
          </div>
          ${sync.lastConflictNote ? `<div class="form-hint" style="color:#92400e;">Notice: ${esc(sync.lastConflictNote)}</div>` : ''}
        </div>

        <div class="stack-sm">
          <strong>Available &amp; Downloaded Content</strong>
          <div class="offline-pkg-list">
            ${pkgCatalog.length === 0
              ? '<p class="form-hint">No downloadable packages found yet for this account.</p>'
              : pkgCatalog.map((p) => `
                <div class="portal-row" style="gap:0.6rem;">
                  <div style="flex:1; min-width:190px;">
                    <strong>${esc(p.title)}</strong>
                    <div class="form-hint">
                      ${esc((p.packageType || '').replace('_', ' '))}${p.subject ? ` · ${esc(p.subject)}` : ''} · v:${esc((p.contentVersion || '').slice(-6))}
                      ${p.byteSize ? ` · ${fmtBytes(p.byteSize)}` : ''}
                    </div>
                  </div>
                  <div style="display:flex; gap:0.35rem; align-items:center; flex-wrap:wrap;">
                    <span class="status-badge ${p.status === 'downloaded' ? 'status-badge--active' : (p.status === 'update_available' ? 'status-badge--warning' : '')}">
                      ${esc(p.status.replace(/_/g, ' '))}
                    </span>
                    ${p.status === 'downloading'
                      ? `<button type="button" class="btn btn--ghost btn--sm" data-off-cancel="${esc(p.packageId)}">Cancel</button>`
                      : (p.status === 'downloaded'
                          ? `<button type="button" class="btn btn--ghost btn--sm" data-off-remove="${esc(p.packageId)}" data-pkg-type="${esc(p.packageType)}" data-content-id="${esc(p.contentId)}">Remove</button>`
                          : `<button type="button" class="btn btn--secondary btn--sm" data-off-dl="${esc(p.packageType)}" data-content-id="${esc(p.contentId)}" data-dl-url="${esc(p.downloadUrl || '')}" ${cap.level === 'offline' ? 'disabled' : ''}>
                              ${p.status === 'update_available' ? 'Update' : (p.status === 'failed' ? 'Retry' : 'Download')}
                            </button>`)}
                  </div>
                </div>
              `).join('')}
          </div>
        </div>

        <details class="portal-block">
          <summary style="cursor:pointer; font-weight:600;">School Local Hub (LAN) Settings</summary>
          <form id="off-hub-form" class="tutor-input-row" style="margin-top:0.5rem;">
            <input id="off-hub-url" class="form-input" type="url" placeholder="http://192.168.1.50:5001 (optional School Hub)" value="${esc(hubInputVal)}" />
            <button type="submit" class="btn btn--secondary btn--sm">Save Hub</button>
          </form>
        </details>
      </div>
    `;

    document.getElementById('off-close-btn')?.addEventListener('click', () => {
      isModalOpen = false;
      renderModal();
    });

    document.getElementById('off-sync-now')?.addEventListener('click', async () => {
      statusBanner = null;
      const out = await triggerSyncNow({ userId: user.id, forceRetry: true });
      statusBanner = out.error
        ? { type: 'error', msg: out.error }
        : { type: 'success', msg: `Synchronized ${out.syncedCount || 0} event(s). Remaining pending: ${out.pendingCount || 0}.` };
      await loadModalData();
    });

    modalHost.querySelectorAll('[data-off-dl]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        statusBanner = null;
        try {
          await downloadLearningPackage({
            userId: user.id,
            packageType: btn.dataset.offDl,
            contentId: btn.dataset.contentId,
            downloadUrl: btn.dataset.dlUrl
          });
          statusBanner = { type: 'success', msg: 'Package downloaded and verified for offline study.' };
        } catch (err) {
          statusBanner = { type: 'error', msg: err.message };
        }
        await loadModalData();
      });
    });

    modalHost.querySelectorAll('[data-off-remove]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await removeDownloadedPackage({
          userId: user.id,
          packageId: btn.dataset.offRemove,
          packageType: btn.dataset.pkgType,
          contentId: btn.dataset.contentId
        });
        statusBanner = { type: 'success', msg: 'Removed offline package from device storage.' };
        await loadModalData();
      });
    });

    modalHost.querySelectorAll('[data-off-cancel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cancelPackageDownload(btn.dataset.offCancel);
        loadModalData();
      });
    });

    document.getElementById('off-hub-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const url = document.getElementById('off-hub-url')?.value || '';
      await setConfiguredSchoolHubUrl(url);
      statusBanner = { type: 'success', msg: url ? `School Hub URL saved (${url}).` : 'Cleared custom School Hub URL.' };
      await loadModalData();
    });
  }

  pill.addEventListener('click', async () => {
    isModalOpen = !isModalOpen;
    if (isModalOpen) await loadModalData();
    else renderModal();
  });

  subscribeCapabilities(renderPill);
  subscribeSyncStatus(renderPill);
  subscribeDownloads(() => {
    if (isModalOpen) loadModalData();
  });
  renderPill();
}
