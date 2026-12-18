// SAARTH Versioned Offline Package Download Manager
// Supports: Chapters, Digital Lab Experiments, Skill Lab Pack.
// Handles status tracking, SHA-256 verification, cancellation, retry, update checks, removal, and storage quota checks.

import { apiRequest } from '../services/apiClient.js';
import { idbGet, idbPut, idbDelete, idbGetByIndex, getStorageUsageSummary } from './localDb.js';
import { getCapabilitySnapshot } from './capabilityManager.js';

const activeDownloads = new Map(); // packageId -> { controller, status }
const downloadListeners = new Set();

function notifyDownloadListeners() {
  downloadListeners.forEach((cb) => {
    try { cb(); } catch (_) {}
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('saartha:downloads-changed'));
  }
}

export function subscribeDownloads(cb) {
  downloadListeners.add(cb);
  return () => downloadListeners.delete(cb);
}

export function makeStorageKey(userId, id) {
  return `${String(userId)}::${String(id)}`;
}

async function computeSha256Hex(str) {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const bytes = new TextEncoder().encode(str);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function getDownloadedPackages(userId) {
  if (!userId) return [];
  const rows = await idbGetByIndex('packages', 'by_user', String(userId));
  return rows.sort((a, b) => new Date(b.downloadedAt || 0).getTime() - new Date(a.downloadedAt || 0).getTime());
}

export async function getDownloadedPackageMeta(userId, packageId) {
  if (!userId || !packageId) return null;
  return idbGet('packages', makeStorageKey(userId, packageId));
}

export async function getDownloadedChapterContent(userId, documentId) {
  if (!userId || !documentId) return null;
  return idbGet('chapterContents', makeStorageKey(userId, documentId));
}

export async function getDownloadedLabPackage(userId, experimentId) {
  if (!userId || !experimentId) return null;
  return idbGet('labPackages', makeStorageKey(userId, experimentId));
}

export async function getDownloadedSkillPackage(userId) {
  if (!userId) return null;
  return idbGet('skillPackages', makeStorageKey(userId, 'skill_lab_core'));
}

export async function listCatalogWithDownloadStatus(userId) {
  const downloaded = await getDownloadedPackages(userId);
  const dlMap = new Map(downloaded.map((p) => [p.packageId, p]));
  const cap = getCapabilitySnapshot();

  if (cap.level === 'offline') {
    return {
      offline: true,
      packages: downloaded.map((d) => ({
        ...d,
        status: activeDownloads.get(d.packageId)?.status || 'downloaded'
      }))
    };
  }

  try {
    const versionMap = {};
    downloaded.forEach((d) => { versionMap[d.packageId] = d.contentVersion; });
    const qs = encodeURIComponent(JSON.stringify(versionMap));
    const res = await apiRequest(`/offline/packages?versions=${qs}`);
    const serverPkgs = res.data?.packages || [];

    const merged = serverPkgs.map((sp) => {
      const local = dlMap.get(sp.packageId);
      const act = activeDownloads.get(sp.packageId);
      let status = 'not_downloaded';
      if (act) status = act.status;
      else if (local) status = sp.updateAvailable ? 'update_available' : 'downloaded';

      return {
        ...sp,
        byteSize: local?.byteSize || 0,
        downloadedAt: local?.downloadedAt || null,
        localVersion: local?.contentVersion || null,
        status
      };
    });

    return { offline: false, packages: merged };
  } catch (_) {
    return {
      offline: true,
      packages: downloaded.map((d) => ({ ...d, status: 'downloaded' }))
    };
  }
}

export function cancelPackageDownload(packageId) {
  const entry = activeDownloads.get(packageId);
  if (entry?.controller) {
    entry.controller.abort();
  }
  activeDownloads.delete(packageId);
  notifyDownloadListeners();
}

export async function downloadLearningPackage({ userId, packageType, contentId, downloadUrl = null }) {
  if (!userId) throw new Error('User authentication required to download packages.');
  const pkgId = packageType === 'chapter'
    ? `pkg_ch_${contentId}`
    : (packageType === 'digital_lab' ? `pkg_lab_${contentId}` : 'pkg_skill_lab_core');

  const storageCheck = await getStorageUsageSummary();
  if (storageCheck.supported && storageCheck.quotaBytes > 0 && (storageCheck.quotaBytes - storageCheck.usageBytes) < 1024 * 1024) {
    await idbPut('packages', {
      storageKey: makeStorageKey(userId, pkgId),
      ownerUserId: String(userId),
      packageId: pkgId,
      packageType,
      contentId: String(contentId),
      status: 'storage_unavailable',
      lastError: 'Device storage quota nearly full.'
    });
    notifyDownloadListeners();
    throw new Error('Not enough browser storage space left to download this package safely.');
  }

  const controller = new AbortController();
  activeDownloads.set(pkgId, { controller, status: 'downloading' });
  notifyDownloadListeners();

  try {
    const endpoint = downloadUrl?.replace(/^\/api/, '')
      || (packageType === 'chapter'
        ? `/offline/packages/chapter/${encodeURIComponent(contentId)}`
        : (packageType === 'digital_lab'
          ? `/offline/packages/lab/${encodeURIComponent(contentId)}`
          : '/offline/packages/skill-lab'));

    const res = await apiRequest(endpoint, { signal: controller.signal });
    const pkg = res.data?.package;
    if (!pkg || !pkg.packageId) {
      throw new Error('Invalid learning package payload returned by server.');
    }

    // Verify integrity hash when SubtleCrypto available (mirrors server SHA-256 without integrity field)
    if (pkg.integritySha256) {
      const copyForHash = { ...pkg };
      delete copyForHash.byteSize;
      delete copyForHash.integritySha256;
      const computed = await computeSha256Hex(JSON.stringify(copyForHash));
      if (computed && computed !== pkg.integritySha256) {
        throw new Error('Downloaded package failed SHA-256 integrity verification. Please retry.');
      }
    }

    // Store content in modular dedicated IndexedDB store without duplication
    if (pkg.packageType === 'chapter') {
      await idbPut('chapterContents', {
        storageKey: makeStorageKey(userId, pkg.contentId),
        ownerUserId: String(userId),
        ...pkg
      });
    } else if (pkg.packageType === 'digital_lab') {
      await idbPut('labPackages', {
        storageKey: makeStorageKey(userId, pkg.contentId),
        ownerUserId: String(userId),
        ...pkg
      });
    } else if (pkg.packageType === 'skill_lab') {
      await idbPut('skillPackages', {
        storageKey: makeStorageKey(userId, 'skill_lab_core'),
        ownerUserId: String(userId),
        ...pkg
      });
    }

    const manifestMeta = {
      storageKey: makeStorageKey(userId, pkg.packageId),
      ownerUserId: String(userId),
      packageId: pkg.packageId,
      packageType: pkg.packageType,
      contentId: pkg.contentId,
      title: pkg.title,
      subject: pkg.subject || '',
      gradeOrLevel: pkg.gradeOrLevel || '',
      contentVersion: pkg.contentVersion,
      byteSize: pkg.byteSize || 0,
      integritySha256: pkg.integritySha256 || '',
      downloadedAt: pkg.downloadedAt || new Date().toISOString(),
      status: 'downloaded',
      lastError: null
    };
    await idbPut('packages', manifestMeta);

    activeDownloads.delete(pkgId);
    notifyDownloadListeners();
    return manifestMeta;
  } catch (err) {
    activeDownloads.delete(pkgId);
    if (err.name !== 'AbortError') {
      const existing = await getDownloadedPackageMeta(userId, pkgId);
      if (!existing) {
        await idbPut('packages', {
          storageKey: makeStorageKey(userId, pkgId),
          ownerUserId: String(userId),
          packageId: pkgId,
          packageType,
          contentId: String(contentId),
          status: 'failed',
          lastError: err.message
        }).catch(() => {});
      }
    }
    notifyDownloadListeners();
    throw err;
  }
}

export async function removeDownloadedPackage({ userId, packageId, packageType, contentId }) {
  if (!userId || !packageId) return;
  await idbDelete('packages', makeStorageKey(userId, packageId));
  if (packageType === 'chapter') {
    await idbDelete('chapterContents', makeStorageKey(userId, contentId));
  } else if (packageType === 'digital_lab') {
    await idbDelete('labPackages', makeStorageKey(userId, contentId));
  } else if (packageType === 'skill_lab') {
    await idbDelete('skillPackages', makeStorageKey(userId, 'skill_lab_core'));
  }
  notifyDownloadListeners();
}
