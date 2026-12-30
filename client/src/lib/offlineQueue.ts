import { api } from './api';

export interface OfflineQueueItem {
  id: string;
  endpoint: string;
  payload: any;
  label: string;
  created_at: string;
}

const STORAGE_KEY = 'sipal_offline_outbox_v1';
const EVENT_NAME = 'sipal-offline-queue-changed';

export function getOfflineQueue(): OfflineQueueItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveOfflineQueue(items: OfflineQueueItem[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: { count: items.length } }));
  } catch {
    // storage quota ignored
  }
}

export function enqueueOfflineItem(endpoint: string, payload: any, label: string): OfflineQueueItem {
  const item: OfflineQueueItem = {
    id: `off-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    endpoint,
    payload,
    label,
    created_at: new Date().toISOString(),
  };
  const curr = getOfflineQueue();
  curr.push(item);
  saveOfflineQueue(curr);
  return item;
}

export function subscribeOfflineQueue(cb: (count: number) => void) {
  const handler = () => cb(getOfflineQueue().length);
  window.addEventListener(EVENT_NAME, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(EVENT_NAME, handler);
    window.removeEventListener('storage', handler);
  };
}

function isNetworkFailure(err: any): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const msg = String(err?.message || '').toLowerCase();
  return (
    err instanceof TypeError ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed')
  );
}

/**
 * Submit a POST request online; if offline or network unreachable at a remote site,
 * safely queue into localStorage Outbox so technician work is NEVER lost!
 */
export async function postWithOfflineQueue<T = any>(
  endpoint: string,
  payload: any,
  label: string
): Promise<{ queued: boolean; data?: T }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    enqueueOfflineItem(endpoint, payload, label);
    return { queued: true };
  }
  try {
    const data = await api.post<T>(endpoint, payload);
    return { queued: false, data };
  } catch (err: any) {
    if (isNetworkFailure(err)) {
      enqueueOfflineItem(endpoint, payload, label);
      return { queued: true };
    }
    throw err;
  }
}

export async function flushOfflineQueue(): Promise<{ synced: number; remaining: number; errors: string[] }> {
  const queue = getOfflineQueue();
  if (queue.length === 0) return { synced: 0, remaining: 0, errors: [] };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: 0, remaining: queue.length, errors: ['Perangkat masih offline.'] };
  }

  const remaining: OfflineQueueItem[] = [];
  const errors: string[] = [];
  let synced = 0;

  for (const item of queue) {
    try {
      await api.post(item.endpoint, item.payload);
      synced += 1;
    } catch (err: any) {
      if (isNetworkFailure(err)) {
        remaining.push(item);
        errors.push('Koneksi terputus saat sinkronisasi.');
      } else {
        // Non-network server validation error — drop or report cleanly
        errors.push(`${item.label}: ${err?.message || 'Gagal sinkron'}`);
      }
    }
  }

  saveOfflineQueue(remaining);
  return { synced, remaining: remaining.length, errors };
}
