import { getSupabase } from './supabase';
import { isNetworkError } from './format';

// Entries saved while offline wait here (in this phone's browser storage) and upload later.
const QKEY = 'sa_queue_v1';

export type Queued = { row: Record<string, unknown>; err?: string };

export function getQueue(): Queued[] {
  try {
    return JSON.parse(localStorage.getItem(QKEY) || '[]');
  } catch {
    return [];
  }
}

function setQueue(q: Queued[]) {
  try {
    localStorage.setItem(QKEY, JSON.stringify(q));
  } catch {}
  window.dispatchEvent(new Event('sa-queue-changed'));
}

export function enqueue(row: Record<string, unknown>) {
  setQueue([...getQueue(), { row }]);
}

export function discardQueueItem(id: string) {
  setQueue(getQueue().filter((q) => q.row.id !== id));
}

let flushing = false;

// Uploads waiting entries. Safe to call repeatedly: a duplicate id is treated as already saved.
export async function flushQueue(): Promise<{ sent: number; left: number }> {
  if (flushing) return { sent: 0, left: getQueue().length };
  flushing = true;
  try {
    const sb = getSupabase();
    const { data } = await sb.auth.getSession();
    if (!data.session) return { sent: 0, left: getQueue().length };

    const queue = getQueue();
    const remaining: Queued[] = [];
    const sentIds: string[] = [];
    let stop = false;

    for (const item of queue) {
      if (stop) {
        remaining.push(item);
        continue;
      }
      const { error } = await sb.from('entries').insert(item.row);
      if (!error || error.code === '23505') {
        sentIds.push(String(item.row.id));
      } else if (isNetworkError(error)) {
        remaining.push(item);
        stop = true;
      } else {
        remaining.push({ ...item, err: error.message }); // needs attention; do not block the others
      }
    }
    setQueue(remaining);

    if (sentIds.length) {
      try {
        await fetch('/api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` },
          body: JSON.stringify({ ids: sentIds }),
        });
      } catch {}
    }
    return { sent: sentIds.length, left: remaining.length };
  } finally {
    flushing = false;
  }
}
