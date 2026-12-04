/**
 * Cross-Tab Bridge for VectorForge Photo Studio
 * Uses IndexedDB (for large multi-megapixel PNG transfer without 5MB localStorage limits)
 * + BroadcastChannel for instant live sync between the main VectorForge tab and a separate Photo Studio browser tab.
 */

const DB_NAME = 'vectorforge_photo_studio_db';
const STORE_NAME = 'sessions';
const CHANNEL_NAME = 'vectorforge-photo-studio-v1';

export interface StudioSessionPayload {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  updatedAt: number;
}

export interface StudioBroadcastMsg {
  type: 'PHOTO_STUDIO_APPLY';
  sessionId: string;
  name: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB unavailable'));
  });
}

export async function saveStudioSession(payload: StudioSessionPayload): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(payload);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to write session'));
  });
  db.close();
}

export async function loadStudioSession(id: string): Promise<StudioSessionPayload | null> {
  const db = await openDb();
  const res = await new Promise<StudioSessionPayload | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => resolve((req.result as StudioSessionPayload) || null);
    req.onerror = () => reject(req.error || new Error('Failed to read session'));
  });
  db.close();
  return res;
}

export function broadcastStudioApply(sessionId: string, name: string): void {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      const msg: StudioBroadcastMsg = { type: 'PHOTO_STUDIO_APPLY', sessionId, name };
      ch.postMessage(msg);
      setTimeout(() => ch.close(), 150);
    }
  } catch {
    // Ignore broadcast failures in restricted contexts
  }
}

export function subscribeStudioApply(
  onApply: (msg: StudioBroadcastMsg) => void
): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const ch = new BroadcastChannel(CHANNEL_NAME);
  ch.onmessage = (ev: MessageEvent<StudioBroadcastMsg>) => {
    if (ev.data && ev.data.type === 'PHOTO_STUDIO_APPLY') {
      onApply(ev.data);
    }
  };
  return () => ch.close();
}
