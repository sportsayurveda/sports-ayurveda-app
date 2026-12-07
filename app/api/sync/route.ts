import { NextRequest, NextResponse } from 'next/server';
import { getCaller } from '@/lib/serverAuth';
import { pushEntries } from '@/lib/syncCore';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Pushes entries to the Google Sheet. The caller must be signed in; unit doctors can only
// sync their own unit's entries (including edits and deletions), the coordinator any.
export async function POST(req: NextRequest) {
  const r = await getCaller(req);
  if ('error' in r) return r.error;
  const { caller } = r;

  const body = await req.json().catch(() => ({}));
  const ids: string[] | undefined = Array.isArray(body.ids) ? body.ids.slice(0, 200).map(String) : undefined;

  let q = caller.admin.from('entries').select('*').order('created_at', { ascending: true }).limit(200);
  q = ids ? q.in('id', ids) : q.neq('sync_status', 'synced');
  if (caller.role !== 'coordinator') {
    if (!caller.unitId) return NextResponse.json({ synced: 0 });
    q = q.eq('unit_id', caller.unitId);
  }
  const { data: rows, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!rows || rows.length === 0) return NextResponse.json({ synced: 0 });

  const res = await pushEntries(caller.admin, rows);
  if (res.error && res.synced === 0 && /not configured/i.test(res.error)) {
    return NextResponse.json({ synced: 0, error: res.error });
  }
  return NextResponse.json(res, { status: res.error ? 502 : 200 });
}
