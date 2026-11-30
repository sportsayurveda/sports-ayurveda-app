'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { getSupabase } from '@/lib/supabase';
import { todayIST } from '@/lib/format';
import { currentFyStart, ddmmyyyy, fyLabel, fyRange, monthLabel, monthRange, yearLabel, yearRange } from '@/lib/periods';

type Kind = 'month' | 'quarter' | 'half' | 'fy' | 'year' | 'custom';

export default function ReportsPage() {
  const { session, profile, units, loading } = useAuth();
  const router = useRouter();
  const today = todayIST();
  const fy0 = currentFyStart(new Date(today + 'T00:00:00'));

  const [kind, setKind] = useState<Kind>('month');
  const [month, setMonth] = useState(today.slice(0, 7));
  const [fy, setFy] = useState(fy0);
  const [quarter, setQuarter] = useState(1);
  const [half, setHalf] = useState(1);
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [cFrom, setCFrom] = useState(today.slice(0, 8) + '01');
  const [cTo, setCTo] = useState(today);
  const [unit, setUnit] = useState('all');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const isCoord = profile?.role === 'coordinator';

  useEffect(() => {
    if (!loading && !session) router.replace('/login');
  }, [loading, session, router]);

  function period(): { from: string; to: string; label: string } {
    if (kind === 'month') return { ...monthRange(month), label: monthLabel(month) };
    if (kind === 'fy') return { ...fyRange(fy), label: fyLabel(fy) };
    if (kind === 'year') return { ...yearRange(year), label: yearLabel(year) };
    if (kind === 'quarter') {
      // Financial-year quarters: Q1 Apr-Jun, Q2 Jul-Sep, Q3 Oct-Dec, Q4 Jan-Mar
      const startMonth = [4, 7, 10, 13][quarter - 1];
      const y = startMonth > 12 ? fy + 1 : fy;
      const m = startMonth > 12 ? startMonth - 12 : startMonth;
      const a = monthRange(`${y}-${String(m).padStart(2, '0')}`);
      const em = m + 2;
      const ey = em > 12 ? y + 1 : y;
      const b = monthRange(`${ey}-${String(em > 12 ? em - 12 : em).padStart(2, '0')}`);
      return { from: a.from, to: b.to, label: `${fyLabel(fy)} Q${quarter}` };
    }
    if (kind === 'half') {
      const a = half === 1 ? `${fy}-04` : `${fy}-10`;
      const b = half === 1 ? `${fy}-09` : `${fy + 1}-03`;
      return { from: monthRange(a).from, to: monthRange(b).to, label: `${fyLabel(fy)} H${half}` };
    }
    return { from: cFrom, to: cTo, label: `${ddmmyyyy(cFrom)} TO ${ddmmyyyy(cTo)}` };
  }

  async function download() {
    setMsg(null);
    const p = period();
    if (!p.from || !p.to || p.from > p.to) return setMsg({ kind: 'err', text: 'Check the dates: "from" must not be after "to".' });
    setBusy(true);
    try {
      const token = (await getSupabase().auth.getSession()).data.session?.access_token;
      const qs = new URLSearchParams({ from: p.from, to: p.to, unit: isCoord ? unit : 'all', label: p.label });
      const res = await fetch(`/api/report?${qs}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `Report failed (${res.status})`);
      }
      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') || '';
      const name = /filename="([^"]+)"/.exec(cd)?.[1] || 'sports-ayurveda-report.xlsx';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
      setMsg({ kind: 'ok', text: `Downloaded ${name}` });
    } catch (e) {
      setMsg({ kind: 'err', text: (e as Error).message });
    }
    setBusy(false);
  }

  if (loading || !session) return <p>Loading…</p>;

  const fyOptions = Array.from({ length: 6 }, (_, i) => fy0 - i);

  return (
    <div>
      <div className="card">
        <h2>Excel report</h2>
        <p className="hint" style={{ marginTop: 0 }}>
          Two sheets: the monthly activity report and the injury-wise data sheet, with formulas for totals. Financial year runs April to March.
        </p>
        <div className="grid two">
          <div>
            <label htmlFor="kind">Period</label>
            <select id="kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
              <option value="month">Month</option>
              <option value="quarter">Quarter (financial year)</option>
              <option value="half">Half-year (financial year)</option>
              <option value="fy">Financial year (Apr–Mar)</option>
              <option value="year">Calendar year</option>
              <option value="custom">Custom date range</option>
            </select>
          </div>
          {kind === 'month' && (
            <div><label htmlFor="m">Month</label><input id="m" type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></div>
          )}
          {(kind === 'fy' || kind === 'quarter' || kind === 'half') && (
            <div>
              <label htmlFor="fy">Financial year</label>
              <select id="fy" value={fy} onChange={(e) => setFy(Number(e.target.value))}>
                {fyOptions.map((y) => <option key={y} value={y}>{fyLabel(y)}</option>)}
              </select>
            </div>
          )}
          {kind === 'quarter' && (
            <div>
              <label htmlFor="q">Quarter</label>
              <select id="q" value={quarter} onChange={(e) => setQuarter(Number(e.target.value))}>
                <option value={1}>Q1 (Apr–Jun)</option><option value={2}>Q2 (Jul–Sep)</option>
                <option value={3}>Q3 (Oct–Dec)</option><option value={4}>Q4 (Jan–Mar)</option>
              </select>
            </div>
          )}
          {kind === 'half' && (
            <div>
              <label htmlFor="h">Half</label>
              <select id="h" value={half} onChange={(e) => setHalf(Number(e.target.value))}>
                <option value={1}>H1 (Apr–Sep)</option><option value={2}>H2 (Oct–Mar)</option>
              </select>
            </div>
          )}
          {kind === 'year' && (
            <div><label htmlFor="y">Year</label><input id="y" type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} /></div>
          )}
          {kind === 'custom' && (
            <>
              <div><label htmlFor="cf">From</label><input id="cf" type="date" value={cFrom} onChange={(e) => setCFrom(e.target.value)} /></div>
              <div><label htmlFor="ct">To</label><input id="ct" type="date" value={cTo} onChange={(e) => setCTo(e.target.value)} /></div>
            </>
          )}
          {isCoord && (
            <div>
              <label htmlFor="u">Unit</label>
              <select id="u" value={unit} onChange={(e) => setUnit(e.target.value)}>
                <option value="all">All units (Kerala consolidated)</option>
                {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </div>
          )}
        </div>
        <div style={{ marginTop: 14 }}>
          <button className="btn" onClick={download} disabled={busy}>{busy ? 'Preparing…' : 'Download Excel (.xlsx)'}</button>
        </div>
        {msg && <div className={`msg ${msg.kind}`}>{msg.text}</div>}
      </div>

      <div className="card">
        <h2>How the numbers are counted</h2>
        <ul style={{ paddingLeft: 18, margin: 0 }}>
          <li>Deleted entries are never counted.</li>
          <li>Injury sheet: each <b>new case</b> is counted once, under its injury column and its treatment-outcome row.</li>
          <li><b>Follow-up</b> visits are counted only in the Follow-up column of their body region, never as new injuries.</li>
          <li>Entries with <b>no outcome yet</b> are shown on a separate line below GRAND TOTAL so you can see what is still pending.</li>
          <li>Activity sheet: OP rows come from the entries. IP, on-field and awareness cells are highlighted yellow for manual entry because the daily form does not collect them.</li>
        </ul>
      </div>
    </div>
  );
}
