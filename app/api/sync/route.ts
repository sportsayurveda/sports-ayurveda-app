import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { ENCOUNTER_LABEL, TREATMENTS } from '@/lib/constants';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Pushes entries to the Google Sheet through the Apps Script web app.
// The Apps Script URL and secret stay on the server. The caller must be signed in,
// and can only sync rows that Supabase row-level security lets them read.
export async function POST(req: NextRequest) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) return NextResponse.json({ error: 'Server is not configured' }, { status: 500 });

  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: u, error: ue } = await userClient.auth.getUser(token);
  if (ue || !u.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const ids: string[] | undefined = Array.isArray(body.ids) ? body.ids.slice(0, 200).map(String) : undefined;

  let q = userClient.from('entries').select('*').order('created_at', { ascending: true }).limit(200);
  q = ids ? q.in('id', ids) : q.neq('sync_status', 'synced');
  const { data: rows, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!rows || rows.length === 0) return NextResponse.json({ synced: 0 });

  const scriptUrl = process.env.APPS_SCRIPT_URL;
  const secret = process.env.APPS_SCRIPT_SECRET;
  if (!scriptUrl || !secret) {
    return NextResponse.json({ synced: 0, error: 'Google Sheet sync is not configured yet.' });
  }

  const payload = rows.map((r) => ({
    id: r.id,
    entry_date: r.entry_date,
    unit: r.unit_name,
    doctor: r.doctor,
    venue: r.venue,
    event: r.event,
    sporting_event: r.sporting_event,
    patient_name: r.patient_name,
    age: r.age,
    sex: r.sex,
    op_number: r.op_number,
    phone: r.phone,
    category: r.category,
    encounter: ENCOUNTER_LABEL[r.encounter_type] ?? r.encounter_type,
    body_region: r.body_region ?? '',
    injury: r.injury ?? '',
    injury_other: r.injury_other ?? '',
    treatments: ((r.treatments as number[]) ?? []).map((n) => TREATMENTS[n - 1]).join('; '),
    treatment_other: r.treatment_other ?? '',
    remarks: r.remarks ?? '',
    created_at: r.created_at,
  }));

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const rowIds = rows.map((r) => r.id as string);

  try {
    const res = await fetch(scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // avoids a CORS preflight style request
      body: JSON.stringify({ secret, rows: payload }),
      redirect: 'follow',
      signal: AbortSignal.timeout(45000),
    });
    const text = await res.text();
    let j: { ok?: boolean; error?: string } = {};
    try {
      j = JSON.parse(text);
    } catch {
      j = { ok: false, error: `Unexpected response from Apps Script (HTTP ${res.status})` };
    }
    if (!j.ok) throw new Error(j.error || 'Apps Script rejected the request');

    await admin
      .from('entries')
      .update({ sync_status: 'synced', synced_at: new Date().toISOString(), sync_error: null })
      .in('id', rowIds);
    return NextResponse.json({ synced: rowIds.length });
  } catch (e) {
    const message = (e as Error).message.slice(0, 300);
    await admin.from('entries').update({ sync_status: 'error', sync_error: message }).in('id', rowIds);
    return NextResponse.json({ synced: 0, error: message }, { status: 502 });
  }
}
