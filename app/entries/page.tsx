'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { getSupabase } from '@/lib/supabase';
import { ENCOUNTER_LABEL, TREATMENTS } from '@/lib/constants';

type Entry = {
  id: string;
  entry_date: string;
  unit_id: number;
  unit_name: string;
  doctor: string;
  venue: string;
  event: string;
  sporting_event: string;
  patient_name: string;
  age: number;
  sex: string;
  op_number: string;
  phone: string;
  category: string;
  encounter_type: string;
  body_region: string | null;
  injury: string | null;
  injury_other: string | null;
  treatments: number[] | null;
  treatment_other: string | null;
  remarks: string | null;
  created_at: string;
  sync_status: 'pending' | 'synced' | 'error';
  sync_error: string | null;
};

const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const treatmentText = (e: Entry) =>
  (e.treatments ?? []).map((n) => (n === 20 && e.treatment_other ? `Other: ${e.treatment_other}` : TREATMENTS[n - 1])).join('; ');

// Guard against spreadsheet formula injection in exported CSV.
function csvCell(v: unknown) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

export default function EntriesPage() {
  const { session, profile, units, loading } = useAuth();
  const router = useRouter();
  const [from, setFrom] = useState(todayIST());
  const [to, setTo] = useState(todayIST());
  const [unitFilter, setUnitFilter] = useState<number | ''>('');
  const [rows, setRows] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!loading && !session) router.replace('/login');
  }, [loading, session, router]);

  const load = useCallback(async () => {
    if (!session) return;
    setBusy(true);
    let q = getSupabase()
      .from('entries')
      .select('*')
      .gte('entry_date', from)
      .lte('entry_date', to)
      .order('created_at', { ascending: false })
      .limit(1000);
    if (unitFilter) q = q.eq('unit_id', unitFilter);
    const { data, error } = await q;
    setBusy(false);
    if (error) setNote(error.message);
    else {
      setNote('');
      setRows((data as Entry[]) ?? []);
    }
  }, [session, from, to, unitFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const c = { total: rows.length, new_case: 0, follow_up: 0, pre_event: 0, post_event: 0 };
    rows.forEach((r) => {
      if (r.encounter_type in c) (c as Record<string, number>)[r.encounter_type]++;
    });
    return c;
  }, [rows]);
  const unsynced = rows.filter((r) => r.sync_status !== 'synced').length;

  async function retrySync() {
    setSyncing(true);
    setNote('');
    try {
      const token = (await getSupabase().auth.getSession()).data.session?.access_token;
      const res = await fetch('/api/sync', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: '{}' });
      const j = await res.json().catch(() => ({}));
      setNote(res.ok ? `Synced ${j.synced ?? 0} entries.${j.error ? ' ' + j.error : ''}` : j.error || 'Sync failed');
    } catch (e) {
      setNote('Sync failed: ' + (e as Error).message);
    }
    setSyncing(false);
    load();
  }

  function downloadCsv() {
    const head = [
      'Date', 'Unit', 'Doctor', 'Venue', 'Event', 'Sporting event', 'Name', 'Age', 'Sex', 'OP number', 'Phone',
      'Category', 'Encounter', 'Body region', 'Injury', 'Injury (other)', 'Treatments / conditioning', 'Remarks', 'Sync',
    ];
    const lines = [head.map(csvCell).join(',')];
    rows.forEach((r) =>
      lines.push(
        [
          r.entry_date, r.unit_name, r.doctor, r.venue, r.event, r.sporting_event, r.patient_name, r.age, r.sex,
          r.op_number, r.phone, r.category, ENCOUNTER_LABEL[r.encounter_type], r.body_region, r.injury, r.injury_other,
          treatmentText(r), r.remarks, r.sync_status,
        ]
          .map(csvCell)
          .join(',')
      )
    );
    const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sports-ayurveda_${from}_to_${to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (loading || !session) return <p>Loading…</p>;

  return (
    <div>
      <div className="card">
        <h2>Entries</h2>
        <div className="grid two">
          <div>
            <label htmlFor="from">From</label>
            <input id="from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <label htmlFor="to">To</label>
            <input id="to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          {profile?.role === 'coordinator' && (
            <div>
              <label htmlFor="u">Unit</label>
              <select id="u" value={unitFilter} onChange={(e) => setUnitFilter(e.target.value ? Number(e.target.value) : '')}>
                <option value="">All units</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      <div className="stats">
        <div className="stat"><b>{counts.total}</b><span>Total</span></div>
        <div className="stat"><b>{counts.new_case}</b><span>New cases</span></div>
        <div className="stat"><b>{counts.follow_up}</b><span>Follow-ups</span></div>
        <div className="stat"><b>{counts.pre_event}</b><span>Pre-event</span></div>
        <div className="stat"><b>{counts.post_event}</b><span>Post-event</span></div>
      </div>

      <div className="row" style={{ margin: '12px 0' }}>
        <button className="btn alt small" onClick={downloadCsv} disabled={!rows.length}>Download CSV</button>
        <button className="btn alt small" onClick={retrySync} disabled={syncing}>
          {syncing ? 'Syncing…' : `Retry sync${unsynced ? ` (${unsynced} pending)` : ''}`}
        </button>
      </div>
      {note && <div className="msg warn">{note}</div>}

      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Date</th><th>Name</th><th>Age/Sex</th><th>OP no.</th><th>Encounter</th><th>Injury</th>
              <th>Treatments / conditioning</th><th>Unit</th><th>Sheet</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.entry_date}</td>
                <td>{r.patient_name}<br /><small>{r.category}</small></td>
                <td>{r.age} / {r.sex}</td>
                <td>{r.op_number}</td>
                <td>{ENCOUNTER_LABEL[r.encounter_type]}</td>
                <td className="wrap-cell">
                  {r.body_region ? `${r.body_region}: ${r.injury_other || r.injury}` : '—'}
                </td>
                <td className="wrap-cell">{treatmentText(r) || '—'}</td>
                <td>{r.unit_name}</td>
                <td>
                  <span className={`badge ${r.sync_status}`} title={r.sync_error ?? ''}>{r.sync_status}</span>
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr><td colSpan={9}>{busy ? 'Loading…' : 'No entries for this selection.'}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
