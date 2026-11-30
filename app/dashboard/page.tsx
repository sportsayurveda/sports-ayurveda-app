'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import Bars from '@/components/Bars';
import { getSupabase } from '@/lib/supabase';
import { fetchAll } from '@/lib/fetchAll';
import { todayIST } from '@/lib/format';
import { OUTCOMES, TREATMENTS } from '@/lib/constants';

type R = {
  entry_date: string; unit_id: number; unit_name: string; encounter_type: string; sex: string | null;
  body_region: string | null; injury: string | null; outcome: string | null; treatments: number[] | null; category: string | null;
};

const top = (m: Map<string, number>, n = 10): [string, number][] =>
  Array.from(m.entries()).sort((a, b) => b[1] - a[1]).slice(0, n);
const inc = (m: Map<string, number>, k: string | null | undefined, label = 'Not stated') => {
  const key = k || label;
  m.set(key, (m.get(key) ?? 0) + 1);
};

function lastDays(n: number) {
  const out: string[] = [];
  const base = new Date(todayIST() + 'T00:00:00Z');
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(base.getTime() - i * 86400000);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

export default function DashboardPage() {
  const { session, profile, units, loading } = useAuth();
  const router = useRouter();
  const monthStart = todayIST().slice(0, 8) + '01';
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(todayIST());
  const [unitFilter, setUnitFilter] = useState<number | ''>('');
  const [rows, setRows] = useState<R[]>([]);
  const [recent, setRecent] = useState<{ unit_id: number; entry_date: string }[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const isCoord = profile?.role === 'coordinator';

  useEffect(() => {
    if (!loading && !session) router.replace('/login');
  }, [loading, session, router]);

  const load = useCallback(async () => {
    if (!session) return;
    setBusy(true);
    setErr('');
    try {
      const sb = getSupabase();
      const data = await fetchAll<R>((a, b) => {
        let q = sb
          .from('entries')
          .select('entry_date, unit_id, unit_name, encounter_type, sex, body_region, injury, outcome, treatments, category')
          .gte('entry_date', from)
          .lte('entry_date', to)
          .order('entry_date')
          .range(a, b);
        if (unitFilter) q = q.eq('unit_id', unitFilter);
        return q;
      });
      setRows(data);
      if (isCoord) {
        const days = lastDays(7);
        const rec = await fetchAll<{ unit_id: number; entry_date: string }>((a, b) =>
          sb.from('entries').select('unit_id, entry_date').gte('entry_date', days[0]).lte('entry_date', days[6]).range(a, b)
        );
        setRecent(rec);
      }
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }, [session, from, to, unitFilter, isCoord]);

  useEffect(() => {
    load();
  }, [load]);

  const s = useMemo(() => {
    const enc = new Map<string, number>(), sex = new Map<string, number>(), region = new Map<string, number>();
    const inj = new Map<string, number>(), outc = new Map<string, number>(), treat = new Map<string, number>();
    const unit = new Map<string, number>(), cat = new Map<string, number>(), day = new Map<string, number>();
    const encNames: Record<string, string> = { new_case: 'New case', follow_up: 'Follow-up', pre_event: 'Pre-event conditioning', post_event: 'Post-event conditioning' };
    rows.forEach((r) => {
      inc(enc, encNames[r.encounter_type]);
      inc(sex, r.sex);
      inc(cat, r.category);
      inc(unit, r.unit_name);
      inc(day, r.entry_date);
      const injuryVisit = r.encounter_type === 'new_case' || r.encounter_type === 'follow_up';
      if (injuryVisit) {
        inc(region, r.body_region);
        if (r.encounter_type === 'new_case' && r.injury) inc(inj, `${r.body_region}: ${r.injury}`);
        if (r.encounter_type === 'new_case') inc(outc, r.outcome, 'No outcome yet');
      }
      (r.treatments ?? []).forEach((t) => inc(treat, TREATMENTS[t - 1]));
    });
    return { enc, sex, region, inj, outc, treat, unit, cat, day };
  }, [rows]);

  const days7 = lastDays(7);
  const matrix = useMemo(() => {
    const m = new Map<string, number>();
    recent.forEach((r) => m.set(`${r.unit_id}|${r.entry_date}`, (m.get(`${r.unit_id}|${r.entry_date}`) ?? 0) + 1));
    return m;
  }, [recent]);

  if (loading || !session) return <p>Loading…</p>;

  const total = rows.length;
  const outOrder = (m: Map<string, number>): [string, number][] => {
    const arr: [string, number][] = OUTCOMES.map((o) => [o, m.get(o) ?? 0] as [string, number]).filter((x) => x[1] > 0);
    if (m.get('No outcome yet')) arr.push(['No outcome yet', m.get('No outcome yet')!]);
    return arr;
  };
  const dayItems = Array.from(s.day.entries()).sort().slice(-31) as [string, number][];

  return (
    <div>
      <div className="card">
        <h2>Dashboard</h2>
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
        </div>
        {busy && <p className="hint">Loading…</p>}
        {err && <div className="msg err">{err}</div>}
      </div>

      <div className="stats">
        <div className="stat"><b>{total}</b><span>Total entries</span></div>
        <div className="stat"><b>{s.enc.get('New case') ?? 0}</b><span>New cases</span></div>
        <div className="stat"><b>{s.enc.get('Follow-up') ?? 0}</b><span>Follow-ups</span></div>
        <div className="stat"><b>{s.enc.get('Pre-event conditioning') ?? 0}</b><span>Pre-event</span></div>
        <div className="stat"><b>{s.enc.get('Post-event conditioning') ?? 0}</b><span>Post-event</span></div>
      </div>

      {isCoord && (
        <div className="card">
          <h2>Entries in the last 7 days, by unit</h2>
          <div className="scroll">
            <table>
              <thead>
                <tr><th>Unit</th>{days7.map((d) => <th key={d}>{d.slice(8)}/{d.slice(5, 7)}</th>)}</tr>
              </thead>
              <tbody>
                {units.map((u) => (
                  <tr key={u.id}>
                    <td>{u.name}</td>
                    {days7.map((d) => {
                      const n = matrix.get(`${u.id}|${d}`) ?? 0;
                      return <td key={d} className={n ? 'some' : 'zero'}>{n}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">Red 0 = nothing entered that day. This can be normal when a unit had no activity.</p>
        </div>
      )}

      {isCoord && !unitFilter && (
        <div className="card"><h2>Entries by unit</h2><Bars items={top(s.unit, 20)} /></div>
      )}
      <div className="card"><h2>Entries per day</h2><Bars items={dayItems} /></div>
      <div className="card"><h2>Injury visits by body region (new + follow-up)</h2><Bars items={top(s.region, 14)} /></div>
      <div className="card"><h2>Most common injuries (new cases)</h2><Bars items={top(s.inj, 10)} /></div>
      <div className="card"><h2>Treatment outcomes (new cases)</h2><Bars items={outOrder(s.outc)} /></div>
      <div className="card"><h2>Treatments / conditioning used</h2><Bars items={top(s.treat, 20)} /></div>
      <div className="card"><h2>Sex</h2><Bars items={top(s.sex)} /></div>
      <div className="card"><h2>Player level / coach</h2><Bars items={top(s.cat)} /></div>
    </div>
  );
}
