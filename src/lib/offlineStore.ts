import type { OutboxMutation, SyncConflict, WorkspaceSnapshot } from '../types/accounting';

const DB_NAME = 'ledgercore_offline_db';
const DB_VERSION = 1;
const STORE_KV = 'kv';
const SNAPSHOT_KEY = 'workspace_snapshot_v1';
const OUTBOX_KEY = 'outbox_queue_v1';
const CONFLICTS_KEY = 'sync_conflicts_v1';
const DEVICE_ID_KEY = 'ledgercore_device_id';
const PROVISIONAL_SEQ_KEY = 'ledgercore_provisional_seq';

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

export function nextProvisionalDocNumber(prefix: string): string {
  const deviceId = getDeviceId();
  let seq = 1;
  try {
    const prev = Number(localStorage.getItem(PROVISIONAL_SEQ_KEY) || '0');
    seq = prev + 1;
    localStorage.setItem(PROVISIONAL_SEQ_KEY, String(seq));
  } catch {
    seq = Math.floor(Date.now() % 10000);
  }
  return `OFF-${prefix}-${deviceId}-${String(seq).padStart(4, '0')}`;
}

export async function loadLocalSnapshot(): Promise<WorkspaceSnapshot | null> {
  return idbGet<WorkspaceSnapshot>(SNAPSHOT_KEY);
}

export async function saveLocalSnapshot(snapshot: WorkspaceSnapshot): Promise<void> {
  return idbSet(SNAPSHOT_KEY, snapshot);
}

export async function loadOutbox(): Promise<OutboxMutation[]> {
  return (await idbGet<OutboxMutation[]>(OUTBOX_KEY)) || [];
}

export async function saveOutbox(mutations: OutboxMutation[]): Promise<void> {
  return idbSet(OUTBOX_KEY, mutations);
}

export async function loadConflicts(): Promise<SyncConflict[]> {
  return (await idbGet<SyncConflict[]>(CONFLICTS_KEY)) || [];
}

export async function saveConflicts(conflicts: SyncConflict[]): Promise<void> {
  return idbSet(CONFLICTS_KEY, conflicts);
}
