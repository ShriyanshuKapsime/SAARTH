// Versioned IndexedDB Local Data Layer for SAARTH (`saartha_offline_db`)
// Security rules:
// - User-scoped isolation via `ownerUserId` / `userId` indexes on every private store.
// - NEVER store plaintext passwords, JWT cookies, refresh tokens, or cloud API keys.
// - Includes safe Map-backed memory fallback for non-IndexedDB environments (e.g., SSR/node tests).

const DB_NAME = 'saartha_offline_db';
const DB_VERSION = 1;

const STORE_NAMES = [
  'packages',
  'chapterContents',
  'labPackages',
  'skillPackages',
  'localProgress',
  'quizAttempts',
  'syncQueue',
  'localProfiles',
  'meta'
];

let dbPromise = null;
const memoryStores = new Map(STORE_NAMES.map((s) => [s, new Map()]));

function hasNativeIdb() {
  return typeof indexedDB !== 'undefined';
}

function getKeyPath(storeName) {
  switch (storeName) {
    case 'quizAttempts': return 'attemptId';
    case 'syncQueue': return 'eventId';
    case 'localProfiles': return 'userId';
    case 'meta': return 'key';
    default: return 'storageKey';
  }
}

export function openLocalDb() {
  if (!hasNativeIdb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (ev) => {
      const db = ev.target.result;
      const oldVer = ev.oldVersion || 0;
      if (oldVer < 1) {
        if (!db.objectStoreNames.contains('packages')) {
          const st = db.createObjectStore('packages', { keyPath: 'storageKey' });
          st.createIndex('by_user', 'ownerUserId', { unique: false });
          st.createIndex('by_type', 'packageType', { unique: false });
          st.createIndex('by_content', 'contentId', { unique: false });
        }
        if (!db.objectStoreNames.contains('chapterContents')) {
          const st = db.createObjectStore('chapterContents', { keyPath: 'storageKey' });
          st.createIndex('by_user', 'ownerUserId', { unique: false });
        }
        if (!db.objectStoreNames.contains('labPackages')) {
          const st = db.createObjectStore('labPackages', { keyPath: 'storageKey' });
          st.createIndex('by_user', 'ownerUserId', { unique: false });
        }
        if (!db.objectStoreNames.contains('skillPackages')) {
          const st = db.createObjectStore('skillPackages', { keyPath: 'storageKey' });
          st.createIndex('by_user', 'ownerUserId', { unique: false });
        }
        if (!db.objectStoreNames.contains('localProgress')) {
          const st = db.createObjectStore('localProgress', { keyPath: 'storageKey' });
          st.createIndex('by_user', 'ownerUserId', { unique: false });
          st.createIndex('by_kind', 'kind', { unique: false });
        }
        if (!db.objectStoreNames.contains('quizAttempts')) {
          const st = db.createObjectStore('quizAttempts', { keyPath: 'attemptId' });
          st.createIndex('by_user', 'userId', { unique: false });
          st.createIndex('by_target', 'targetKey', { unique: false });
          st.createIndex('by_sync', 'syncStatus', { unique: false });
        }
        if (!db.objectStoreNames.contains('syncQueue')) {
          const st = db.createObjectStore('syncQueue', { keyPath: 'eventId' });
          st.createIndex('by_user', 'userId', { unique: false });
          st.createIndex('by_status', 'status', { unique: false });
          st.createIndex('by_next_retry', 'nextRetryAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('localProfiles')) {
          db.createObjectStore('localProfiles', { keyPath: 'userId' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function idbGet(storeName, key) {
  const db = await openLocalDb();
  if (!db) {
    return memoryStores.get(storeName)?.get(key) || null;
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function idbPut(storeName, record) {
  const db = await openLocalDb();
  if (!db) {
    const kp = getKeyPath(storeName);
    memoryStores.get(storeName)?.set(record[kp], structuredClone(record));
    return record;
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbDelete(storeName, key) {
  const db = await openLocalDb();
  if (!db) {
    memoryStores.get(storeName)?.delete(key);
    return true;
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbGetByIndex(storeName, indexName, value) {
  const db = await openLocalDb();
  if (!db) {
    const map = memoryStores.get(storeName);
    if (!map) return [];
    const prop = indexName === 'by_user'
      ? (storeName === 'syncQueue' || storeName === 'quizAttempts' ? 'userId' : 'ownerUserId')
      : indexName.replace(/^by_/, '');
    return Array.from(map.values()).filter((r) => r[prop] === value);
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const idx = tx.objectStore(storeName).index(indexName);
    const req = idx.getAll(IDBKeyRange.only(value));
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function getOrCreateDeviceId() {
  const row = await idbGet('meta', 'device_id');
  if (row?.value) return row.value;
  const rnd = typeof crypto !== 'undefined' && crypto.randomUUID
    ? `dev_${crypto.randomUUID()}`
    : `dev_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
  await idbPut('meta', { key: 'device_id', value: rnd, createdAt: new Date().toISOString() });
  return rnd;
}

/**
 * Persists strictly sanitized non-secret session & role profile snapshot for authorized offline reload.
 * NEVER stores passwords, cookies, JWTs, or API keys.
 */
export async function saveOfflineUserSnapshot(user, extra = {}) {
  if (!user || !user.id) return null;
  const existing = await idbGet('localProfiles', String(user.id));
  const merged = {
    ...(existing || {}),
    userId: String(user.id),
    fullName: user.fullName || existing?.fullName || 'SAARTH User',
    activeRole: user.activeRole || existing?.activeRole || 'student',
    roles: Array.isArray(user.roles) ? user.roles : (existing?.roles || []),
    preferredLanguage: user.preferredLanguage || existing?.preferredLanguage || 'en',
    avatarUrl: user.avatarUrl || existing?.avatarUrl || null,
    offlineAllowedUntil: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    ...extra,
    updatedAt: new Date().toISOString()
  };
  await idbPut('localProfiles', merged);
  await idbPut('meta', { key: 'last_active_user_id', value: String(user.id) });
  return merged;
}

export async function getAuthorizedOfflineUser(expectedRole = null) {
  const activeMeta = await idbGet('meta', 'last_active_user_id');
  if (!activeMeta?.value) return null;
  const prof = await idbGet('localProfiles', String(activeMeta.value));
  if (!prof) return null;
  if (prof.offlineAllowedUntil && new Date(prof.offlineAllowedUntil).getTime() <= Date.now()) {
    return null;
  }
  if (expectedRole && prof.activeRole !== expectedRole && !(prof.roles || []).includes(expectedRole)) {
    return null;
  }
  return {
    id: prof.userId,
    fullName: prof.fullName,
    activeRole: prof.activeRole,
    roles: prof.roles,
    preferredLanguage: prof.preferredLanguage,
    avatarUrl: prof.avatarUrl,
    isOfflineSession: true,
    cachedDashboards: prof.cachedDashboards || {}
  };
}

export async function saveRoleCachedDashboard(userId, roleKey, payload) {
  if (!userId) return;
  const existing = (await idbGet('localProfiles', String(userId))) || { userId: String(userId) };
  existing.cachedDashboards = {
    ...(existing.cachedDashboards || {}),
    [roleKey]: {
      data: payload,
      cachedAt: new Date().toISOString()
    }
  };
  await idbPut('localProfiles', existing);
}

export async function clearOfflineAuthSessionOnLogout() {
  await idbDelete('meta', 'last_active_user_id');
}

export async function getStorageUsageSummary() {
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      return {
        supported: true,
        usageBytes: est.usage || 0,
        quotaBytes: est.quota || 0,
        usageMb: Math.round(((est.usage || 0) / (1024 * 1024)) * 100) / 100,
        quotaMb: Math.round(((est.quota || 0) / (1024 * 1024)) * 100) / 100
      };
    } catch (_) {}
  }
  return { supported: false, usageBytes: 0, quotaBytes: 0, usageMb: 0, quotaMb: 0 };
}
