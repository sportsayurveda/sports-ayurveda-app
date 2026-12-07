import type { SupabaseClient } from '@supabase/supabase-js';
import { ENCOUNTER_LABEL, TREATMENTS } from './constants';

type Row = Record<string, unknown>;

// Sends rows to the Google Sheet through the Apps Script web app and records the result in Supabase.
// The sheet upserts by id, so sending the same row twice never creates a duplicate.
export async function pushEntries(admin: SupabaseClient, rows: Row[]): Promise<{ synced: number; error?: string }> {
  if (rows.length === 0) return { synced: 0 };
  const scriptUrl = process.env.APPS_SCRIPT_URL;
  const secret = process.env.APPS_SCRIPT_SECRET;
  if (!scriptUrl || !secret) return { synced: 0, error: 'Google Sheet sync is not configured yet.' };

  const payload = rows.map((r) => ({
    id: r.id,
    entry_date: r.entry_date,
    unit: r.unit_name,
    doctor: r.doctor ?? '',
    venue: r.venue ?? '',
    event: r.event ?? '',
    sporting_event: r.sporting_event ?? '',
    patient_name: r.patient_name ?? '',
    age: r.age ?? '',
    sex: r.sex ?? '',
    op_number: r.op_number ?? '',
    phone: r.phone ?? '',
    category: r.category ?? '',
    encounter: ENCOUNTER_LABEL[r.encounter_type as string] ?? r.encounter_type,
    body_region: r.body_region ?? '',
    injury: r.injury ?? '',
    injury_other: r.injury_other ?? '',
    treatments: ((r.treatments as number[]) ?? []).map((n) => TREATMENTS[n - 1]).join('; '),
    treatment_other: r.treatment_other ?? '',
    remarks: r.remarks ?? '',
    created_at: r.created_at,
    outcome: r.outcome ?? '',
    deleted: r.deleted_at ? 'yes' : '',
    updated_at: r.updated_at ?? '',
    participant_code: r.participant_code ?? '',
  }));
  const ids = rows.map((r) => r.id as string);

  try {
    const res = await fetch(scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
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
      .in('id', ids);
    return { synced: ids.length };
  } catch (e) {
    const message = (e as Error).message.slice(0, 300);
    await admin.from('entries').update({ sync_status: 'error', sync_error: message }).in('id', ids);
    return { synced: 0, error: message };
  }
}
