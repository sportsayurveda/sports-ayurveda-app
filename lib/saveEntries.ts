import { getSupabase } from './supabase';
import { enqueue } from './offline';
import { isNetworkError } from './format';

type Row = Record<string, unknown> & { id: string };

// Saves rows to Supabase. If the connection is down they wait on the phone and upload later.
export async function saveEntryRows(rows: Row[]): Promise<{ saved: string[]; queued: number; error?: string }> {
  const sb = getSupabase();
  const saved: string[] = [];
  let queued = 0;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    rows.forEach(enqueue);
    return { saved, queued: rows.length };
  }

  for (let i = 0; i < rows.length; i += 50) {
    const chunk = rows.slice(i, i + 50);
    const { error } = await sb.from('entries').insert(chunk);
    if (!error) saved.push(...chunk.map((r) => r.id));
    else if (isNetworkError(error)) {
      chunk.forEach(enqueue);
      queued += chunk.length;
    } else {
      return { saved, queued, error: error.message };
    }
  }
  return { saved, queued };
}

export async function pushSyncIds(ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  try {
    const token = (await getSupabase().auth.getSession()).data.session?.access_token;
    let ok = true;
    for (let i = 0; i < ids.length; i += 100) {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ids: ids.slice(i, i + 100) }),
      });
      const j = await res.json().catch(() => ({}));
      if (!(res.ok && j.synced > 0)) ok = false;
    }
    return ok;
  } catch {
    return false;
  }
}
