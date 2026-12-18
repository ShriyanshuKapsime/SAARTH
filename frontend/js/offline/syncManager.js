// SAARTH Common Synchronization Engine
// Architecture: LocalEventStore -> SyncQueue -> SyncScheduler -> SyncTransport ->
//               SyncAcknowledgementHandler -> ConflictResolver -> SyncStatusManager
// Shared by Student Portal, Digital Lab, Skill Lab, Finance Studio, and role portals.

import {
  idbGetByIndex,
  idbPut,
  idbDelete,
  getOrCreateDeviceId
} from './localDb.js';
import {
  getCapabilitySnapshot,
  getActiveSyncApiBase,
  subscribeCapabilities,
  probeConnectivity
} from './capabilityManager.js';
import { getCsrfToken } from '../services/apiClient.js';

const MAX_BATCH = 20;

function generateEventId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `sevt_${crypto.randomUUID()}`;
  }
  return `sevt_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
}

let currentUserId = null;
let syncState = {
  status: 'idle', // 'idle' | 'synchronizing' | 'sync_failed'
  pendingCount: 0,
  lastSyncedAt: null,
  lastError: null,
  lastConflictNote: null
};
const syncListeners = new Set();
let syncInFlight = null;
let schedulerStarted = false;

function emitSyncStatus() {
  const snap = getSyncStatus();
  syncListeners.forEach((cb) => {
    try { cb(snap); } catch (_) {}
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('saartha:sync-status', { detail: snap }));
  }
}

export function getSyncStatus() {
  return { ...syncState };
}

export function subscribeSyncStatus(cb) {
  syncListeners.add(cb);
  return () => syncListeners.delete(cb);
}

export async function refreshPendingCount(userId = currentUserId) {
  if (!userId) return 0;
  const rows = await idbGetByIndex('syncQueue', 'by_user', String(userId));
  const pending = rows.filter((r) => r.status === 'pending' || r.status === 'retrying');
  syncState.pendingCount = pending.length;
  emitSyncStatus();
  return pending.length;
}

export async function getUserSyncQueue(userId = currentUserId) {
  if (!userId) return [];
  const rows = await idbGetByIndex('syncQueue', 'by_user', String(userId));
  return rows.sort((a, b) => new Date(a.clientTimestamp).getTime() - new Date(b.clientTimestamp).getTime());
}

/**
 * Local-first persistence: immediately writes an activity/quiz event into IndexedDB SyncQueue
 * before any network request is attempted.
 */
export async function enqueueOfflineEvent({
  userId,
  eventType,
  targetId = '',
  contentVersion = '',
  attemptId = null,
  payload = {}
}) {
  if (!userId) throw new Error('Authenticated userId required for offline event queue.');
  currentUserId = String(userId);
  const deviceId = await getOrCreateDeviceId();
  const eventRecord = {
    eventId: generateEventId(),
    userId: String(userId),
    eventType,
    targetId: String(targetId || ''),
    contentVersion: String(contentVersion || ''),
    attemptId: attemptId ? String(attemptId) : null,
    deviceId,
    clientTimestamp: new Date().toISOString(),
    payload,
    status: 'pending',
    retryCount: 0,
    nextRetryAt: 0,
    lastError: null,
    conflictNote: null,
    resultSummary: null
  };

  await idbPut('syncQueue', eventRecord);
  await refreshPendingCount(userId);

  // Trigger opportunistic sync if connectivity is available (non-blocking)
  const cap = getCapabilitySnapshot();
  if (cap.level !== 'offline') {
    triggerSyncNow({ userId, quiet: true }).catch(() => {});
  }

  return eventRecord;
}

/**
 * Processes acknowledged outcomes from server, preserves failed/retryable events with exponential backoff,
 * and ensures partial batch sync retains unacknowledged items safely.
 */
async function handleBatchAcknowledgements({ batch, responseData }) {
  const results = Array.isArray(responseData?.results) ? responseData.results : [];
  const resultMap = new Map(results.map((r) => [r.eventId, r]));
  let syncedAny = false;
  let failedAny = false;

  for (const evt of batch) {
    const outcome = resultMap.get(evt.eventId);
    if (outcome && outcome.ack) {
      evt.status = outcome.status === 'rejected' ? 'rejected' : 'synced';
      evt.syncedAt = new Date().toISOString();
      evt.conflictNote = outcome.conflictNote || null;
      evt.resultSummary = outcome.resultSummary || null;
      evt.lastError = outcome.status === 'rejected' ? (outcome.message || 'Rejected by server validation.') : null;
      if (evt.conflictNote) {
        syncState.lastConflictNote = evt.conflictNote;
      }
      await idbPut('syncQueue', evt);
      syncedAny = true;

      // Update stored quizAttempt syncStatus if linked
      if (evt.attemptId) {
        const attempts = await idbGetByIndex('quizAttempts', 'by_user', evt.userId);
        const match = attempts.find((a) => a.attemptId === evt.attemptId);
        if (match) {
          match.syncStatus = evt.status;
          match.serverSummary = outcome.resultSummary || null;
          await idbPut('quizAttempts', match);
        }
      }
    } else {
      evt.retryCount = (evt.retryCount || 0) + 1;
      const backoffMs = Math.min(300000, 2000 * Math.pow(2, Math.min(evt.retryCount, 7)));
      evt.status = 'retrying';
      evt.nextRetryAt = Date.now() + backoffMs;
      evt.lastError = outcome?.message || 'Pending network or temporary server error.';
      await idbPut('syncQueue', evt);
      failedAny = true;
    }
  }

  if (syncedAny) {
    syncState.lastSyncedAt = new Date().toISOString();
  }
  if (failedAny) {
    syncState.status = 'sync_failed';
    syncState.lastError = 'Some changes could not sync yet and remain safely queued on this device.';
  }
}

export async function triggerSyncNow({ userId = currentUserId, forceRetry = false, quiet = false } = {}) {
  if (!userId) return { skipped: true, reason: 'no_user' };
  currentUserId = String(userId);
  if (syncInFlight) return syncInFlight;

  const runner = (async () => {
    const cap = await probeConnectivity();
    if (cap.level === 'offline') {
      await refreshPendingCount(userId);
      return { skipped: true, reason: 'offline', pendingCount: syncState.pendingCount };
    }

    const queue = await getUserSyncQueue(userId);
    const now = Date.now();
    const due = queue.filter((e) => (
      (e.status === 'pending' || e.status === 'retrying')
      && (forceRetry || !e.nextRetryAt || e.nextRetryAt <= now)
    ));

    if (!due.length) {
      await refreshPendingCount(userId);
      syncState.status = 'idle';
      emitSyncStatus();
      return { syncedCount: 0, pendingCount: syncState.pendingCount };
    }

    syncState.status = 'synchronizing';
    syncState.lastError = null;
    emitSyncStatus();

    const apiBase = getActiveSyncApiBase();
    const headers = { 'Content-Type': 'application/json' };
    const csrf = getCsrfToken();
    if (csrf) headers['X-CSRF-Token'] = csrf;

    let totalSynced = 0;
    let totalFailed = 0;

    // Upload chronologically in controlled batches to survive flaky rural links & payload caps
    for (let i = 0; i < due.length; i += MAX_BATCH) {
      const batch = due.slice(i, i + MAX_BATCH);
      try {
        const resp = await fetch(`${apiBase}/offline/sync`, {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify({
            events: batch.map((b) => ({
              eventId: b.eventId,
              eventType: b.eventType,
              targetId: b.targetId,
              contentVersion: b.contentVersion,
              attemptId: b.attemptId,
              deviceId: b.deviceId,
              clientTimestamp: b.clientTimestamp,
              payload: b.payload
            }))
          })
        });
        const json = await resp.json().catch(() => null);
        if (!resp.ok || !json?.success) {
          throw new Error(json?.message || `Sync failed (${resp.status})`);
        }
        await handleBatchAcknowledgements({ batch, responseData: json.data });
        totalSynced += (json.data.processedCount || 0) + (json.data.duplicateCount || 0);
        totalFailed += (json.data.rejectedCount || 0);
      } catch (err) {
        // Network dropped mid-sync -> mark batch for exponential backoff without deleting anything
        for (const evt of batch) {
          evt.retryCount = (evt.retryCount || 0) + 1;
          evt.status = 'retrying';
          evt.nextRetryAt = Date.now() + Math.min(300000, 2000 * Math.pow(2, Math.min(evt.retryCount, 7)));
          evt.lastError = err.message;
          await idbPut('syncQueue', evt);
        }
        syncState.status = 'sync_failed';
        syncState.lastError = err.message;
        await refreshPendingCount(userId);
        if (!quiet) emitSyncStatus();
        return { syncedCount: totalSynced, pendingCount: syncState.pendingCount, error: err.message };
      }
    }

    const remaining = await refreshPendingCount(userId);
    if (remaining === 0 && syncState.status !== 'sync_failed') {
      syncState.status = 'idle';
      syncState.lastSyncedAt = new Date().toISOString();
    }
    emitSyncStatus();
    return { syncedCount: totalSynced, rejectedCount: totalFailed, pendingCount: remaining };
  })();

  syncInFlight = runner;
  try {
    return await runner;
  } finally {
    syncInFlight = null;
  }
}

export async function clearCompletedSyncHistory(userId = currentUserId) {
  if (!userId) return;
  const rows = await idbGetByIndex('syncQueue', 'by_user', String(userId));
  for (const r of rows) {
    if (r.status === 'synced') {
      await idbDelete('syncQueue', r.eventId);
    }
  }
  await refreshPendingCount(userId);
}

/**
 * Reliable multi-trigger SyncScheduler (Startup, Window Focus, Online/Hub Reconnect, Periodic Fallback).
 * Never depends on unsupported Background Sync alone.
 */
export function initSyncScheduler(userId) {
  if (!userId) return;
  currentUserId = String(userId);
  refreshPendingCount(currentUserId).catch(() => {});

  if (schedulerStarted) return;
  schedulerStarted = true;

  subscribeCapabilities((cap) => {
    if (cap.level !== 'offline' && syncState.pendingCount > 0) {
      triggerSyncNow({ userId: currentUserId, quiet: true }).catch(() => {});
    }
  });

  if (typeof window !== 'undefined') {
    window.addEventListener('focus', () => {
      if (syncState.pendingCount > 0) {
        triggerSyncNow({ userId: currentUserId, quiet: true }).catch(() => {});
      }
    });

    setInterval(() => {
      if (syncState.pendingCount > 0 && getCapabilitySnapshot().level !== 'offline') {
        triggerSyncNow({ userId: currentUserId, quiet: true }).catch(() => {});
      }
    }, 45000);
  }
}
