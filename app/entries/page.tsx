'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { getSupabase } from '@/lib/supabase';
import { ENCOUNTER_LABEL } from '@/lib/constants';
import { csvCell, fmtDateTime, todayIST, treatmentText } from '@/lib/format';
import { fetchAll } from '@/lib/fetchAll';
import { discardQueueItem, getQueue, type Queued } from '@/lib/offline';
import type { Entry } from '@/lib/types';

const EDIT_DAYS = 7;

export default function EntriesPage() {
  const { session, profile, units, loading } = useAuth();
  const router = useRouter();
  const [from, setFrom] = useState(todayIST());
  const [to, setTo] = useState(todayIST());
  const [unitFilter, setUnitFilter] = useState<number | ''>('');
  const [search, setSearch] = useState('');
  const [showDeleted, setShowDeleted] = useState(false);
  const [rows, setRows] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [note, setNote] = useState('');
  const [queue, setQueue] = useState<Queued[]>([]);

  const isCoord = profile?.role === 'coordinator';

  useEffect(() => {
    if (!loading && !session) router.replace('/login');
  }, [loading, session, router]);

  useEffect(() => {
    const r = () => setQueue(getQueue());
    r();
    window.addEventListener('sa-queue-changed', r);
    return () => window.removeEventListener('sa-queue-changed', r);
  }, []);

  const load = useCallback(async () => {
    if (!session) return;
    setBusy(true);
    try {
      const sb = getSupabase();
      const data = await fetchAll<Entry>((a, b) => {
        let q = sb
          .from('entries')
          .select('*')
          .gte('entry_date', from)
          .lte('entry_date', to)
          .order('created_at', { ascending: false })
          .range(a, b);
        if (unitFilter) q = q.eq('unit_id', unitFilter);
        return q;
      }, 10000);
      setRows(data);
      setNote('');
    } catch (e) {
      setNote((e as Error).message);
    }
    setBusy(false);
  }, [session, from, to, unitFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const s = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (r.deleted_at && !showDeleted) return false;
      if (!s) return true;
      return [r.patient_name, r.op_number, r.sporting_event, r.injury, r.body_region]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(s));
    });
  }, [rows, search, showDeleted]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { total: 0, new_case: 0, follow_up: 0, pre_event: 0, post_event: 0 };
    visible.forEach((r) => {
      if (r.deleted_at) return;
      c.total++;
      if (r.encounter_type in c) c[r.encounter_type]++;
    });
    return c;
  }, [visible]);
  const unsynced = rows.filter((r) => r.sync_status !== 'synced').length;

  const canEdit = (r: Entry) => {
    if (isCoord) return true;
    if (r.deleted_at || r.unit_id !== profile?.unit_id) return false;
    return Date.now() - new Date(r.created_at).getTime() < EDIT_DAYS * 86400000;
  };

  async function softDelete(r: Entry) {
    if (!window.confirm(`Delete this entry${r.patient_name ? ` (${r.patient_name})` : ''}? It is hidden from reports and recorded in the audit log.`)) return;
    const { data, error } = await getSupabase()
      .from('entries')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', r.id)
      .select('id');
    if (error || !data?.length) setNote(error?.message || 'Could not delete. Doctors can change entries only within 7 days.');
    else await pushSync([r.id]);
    load();
  }

  async function restore(r: Entry) {
    const { error } = await getSupabase().from('entries').update({ deleted_at: null }).eq('id', r.id);
    if (error) setNote(error.message);
    else await pushSync([r.id]);
    load();
  }

  async function pushSync(ids?: string[]) {
    try {
      const token = (await getSupabase().auth.getSession()).data.session?.access_token;
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(ids ? { ids } : {}),
      });
      return await res.json().catch(() => ({}));
    } catch (e) {
      return { error: (e as Error).message };
    }
  }

  async function retrySync() {
    setSyncing(true);
    setNote('');
    const j = await pushSync();
    setNote(`Synced ${j.synced ?? 0} entries.${j.error ? ' ' + j.error : ''}`);
    setSyncing(false);
    load();
  }

  function downloadCsv() {
    const head = [
      'Date', 'Unit', 'Doctor', 'Venue', 'Event', 'Sporting event', 'Name', 'Age', 'Sex', 'OP number',
      ...(isCoord ? ['Phone'] : []),
      'Category', 'Encounter', 'Body region', 'Injury', 'Injury (other)', 'Outcome', 'Treatments / conditioning', 'Remarks', 'Sync',
    ];
    const lines = [head.map(csvCell).join(',')];
    visible.forEach((r) =>
      lines.push(
        [
          r.entry_date, r.unit_name, r.doctor, r.venue, r.event, r.sporting_event, r.patient_name, r.age, r.sex, r.op_number,
          ...(isCoord ? [r.phone] : []),
          r.category, ENCOUNTER_LABEL[r.encounter_type], r.body_region, r.injury, r.injury_other, r.outcome,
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
      {queue.length > 0 && (
        <div className="card">
          <h2>Waiting on this phone ({queue.length})</h2>
          <p className="hint">These were saved without a connection and upload automatically.</p>
          {queue.map((q) => (
            <div key={String(q.row.id)} className="row" style={{ margin: '6px 0' }}>
              <span>
                {String(q.row.entry_date)} · {String(q.row.patient_name ?? '(no name)')} · {ENCOUNTER_LABEL[String(q.row.encounter_type)]}
                {q.err && <span className="badge error" style={{ marginLeft: 6 }}>{q.err}</span>}
              </span>
              {q.err && (
                <button className="btn alt small danger" onClick={() => window.confirm('Discard this entry? It was never uploaded.') && discardQueueItem(String(q.row.id))}>
                  Discard
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <h2>Entries</h2>
        <div className="grid two">
          <div><label htmlFor="from">From</label><input id="from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><label htmlFor="to">To</label><input id="to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          {isCoord && (
            <div>
              <label htmlFor="u">Unit</label>
              <select id="u" value={unitFilter} onChange={(e) => setUnitFilter(e.target.value ? Number(e.target.value) : '')}>
                <option value="">All units</option>
                {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="s">Search (name, OP no., sport, injury)</label>
            <input id="s" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
        {isCoord && (
          <label className="check" style={{ marginTop: 10 }}>
            <input type="checkbox" checked={showDeleted} onChange={(e) => setShowDeleted(e.target.checked)} />
            <span>Show deleted entries</span>
          </label>
        )}
      </div>

      <div className="stats">
        <div className="stat"><b>{counts.total}</b><span>Total</span></div>
        <div className="stat"><b>{counts.new_case}</b><span>New cases</span></div>
        <div className="stat"><b>{counts.follow_up}</b><span>Follow-ups</span></div>
        <div className="stat"><b>{counts.pre_event}</b><span>Pre-event</span></div>
        <div className="stat"><b>{counts.post_event}</b><span>Post-event</span></div>
      </div>

      <div className="row" style={{ margin: '12px 0' }}>
        <button className="btn alt small" onClick={downloadCsv} disabled={!visible.length}>Download CSV</button>
        <button className="btn alt small" onClick={retrySync} disabled={syncing}>
          {syncing ? 'Syncing…' : `Retry sync${unsynced ? ` (${unsynced} pending)` : ''}`}
        </button>
      </div>
      {note && <div className="msg warn">{note}</div>}

      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Date</th><th>ID</th><th>Name</th><th>Age/Sex</th><th>OP no.</th>
              {isCoord && <th>Phone</th>}
              <th>Encounter</th><th>Injury</th><th>Outcome</th><th>Treatments / conditioning</th><th>Unit</th><th>Sheet</th><th></th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.id} className={r.deleted_at ? 'deleted' : ''}>
                <td>{r.entry_date}</td>
                <td>{r.participant_code ? <Link href={`/history?code=${r.participant_code}`}>{r.participant_code}</Link> : '—'}</td>
                <td>{r.patient_name || '—'}<br /><small>{r.category}</small></td>
                <td>{[r.age, r.sex].filter((v) => v != null && v !== '').join(' / ') || '—'}</td>
                <td>{r.op_number || '—'}</td>
                {isCoord && <td>{r.phone || '—'}</td>}
                <td>{ENCOUNTER_LABEL[r.encounter_type]}</td>
                <td className="wrap-cell">{r.body_region ? `${r.body_region}: ${r.injury_other || r.injury || ''}` : '—'}</td>
                <td className="wrap-cell"><small>{r.outcome || '—'}</small></td>
                <td className="wrap-cell">{treatmentText(r) || '—'}</td>
                <td>{r.unit_name}</td>
                <td><span className={`badge ${r.sync_status}`} title={r.sync_error ?? ''}>{r.sync_status}</span></td>
                <td>
                  <div className="actions">
                    {canEdit(r) && !r.deleted_at && (
                      <>
                        <Link href={`/entry?edit=${r.id}`} className="btn alt small" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>Edit</Link>
                        <button className="btn alt small danger" onClick={() => softDelete(r)}>Delete</button>
                      </>
                    )}
                    {r.deleted_at && isCoord && (
                      <button className="btn alt small" onClick={() => restore(r)} title={fmtDateTime(r.deleted_at)}>Restore</button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {!visible.length && <tr><td colSpan={isCoord ? 13 : 12}>{busy ? 'Loading…' : 'No entries for this selection.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {!isCoord && <p className="hint">You can edit or delete an entry for {EDIT_DAYS} days after entering it. Phone numbers are visible only to the State Coordinator.</p>}
    </div>
  );
}
