import type {
  AppNotification,
  OutboxMutation,
  SyncConflict,
  WorkspaceSnapshot,
} from '../types/accounting';

const DB_NAME = 'ledgercore_offline_db';
const DB_VERSION = 1;
const STORE_KV = 'kv';
const DEVICE_ID_KEY = 'ledgercore_device_id';

function scopedKey(prefix: string, scopeId: string): string {
  const safeScope = scopeId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'sandbox';
  return `${prefix}_v2_${safeScope}`;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_KV, 'readonly');
    const store = tx.objectStore(STORE_KV);
    const req = store.get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => resolve(null);
  });
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  if (!db) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage full fallback ignored safely
    }
    return;
  }
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_KV, 'readwrite');
    tx.objectStore(STORE_KV).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export function getDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = `DEV${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return 'DEVWEB';
  }
}

export function nextProvisionalDocNumber(prefix: string, scopeId = 'sandbox'): string {
  const deviceId = getDeviceId();
  const seqKey = scopedKey('ledgercore_provisional_seq', scopeId);
  let seq = 1;
  try {
    const prev = Number(localStorage.getItem(seqKey) || '0');
    seq = prev + 1;
    localStorage.setItem(seqKey, String(seq));
  } catch {
    seq = Math.floor(Date.now() % 10000);
  }
  return `OFF-${prefix}-${deviceId}-${String(seq).padStart(4, '0')}`;
}

export async function loadLocalSnapshot(scopeId: string): Promise<WorkspaceSnapshot | null> {
  return idbGet<WorkspaceSnapshot>(scopedKey('workspace_snapshot', scopeId));
}

export async function saveLocalSnapshot(scopeId: string, snapshot: WorkspaceSnapshot): Promise<void> {
  return idbSet(scopedKey('workspace_snapshot', scopeId), snapshot);
}

export async function loadOutbox(scopeId: string): Promise<OutboxMutation[]> {
  return (await idbGet<OutboxMutation[]>(scopedKey('outbox_queue', scopeId))) || [];
}

export async function saveOutbox(scopeId: string, mutations: OutboxMutation[]): Promise<void> {
  return idbSet(scopedKey('outbox_queue', scopeId), mutations);
}

export async function loadConflicts(scopeId: string): Promise<SyncConflict[]> {
  return (await idbGet<SyncConflict[]>(scopedKey('sync_conflicts', scopeId))) || [];
}

export async function saveConflicts(scopeId: string, conflicts: SyncConflict[]): Promise<void> {
  return idbSet(scopedKey('sync_conflicts', scopeId), conflicts);
}

export async function loadNotifications(scopeId: string): Promise<AppNotification[]> {
  return (await idbGet<AppNotification[]>(scopedKey('notifications', scopeId))) || [];
}

export async function saveNotifications(
  scopeId: string,
  notifications: AppNotification[]
): Promise<void> {
  return idbSet(scopedKey('notifications', scopeId), notifications);
}
