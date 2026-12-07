'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { getSupabase } from '@/lib/supabase';
import { ENCOUNTERS, OUTCOMES } from '@/lib/constants';
import { treatmentText } from '@/lib/format';
import type { Entry } from '@/lib/types';

const ENC: Record<string, string> = Object.fromEntries(ENCOUNTERS.map((e) => [e.value, e.label]));
type Hit = { code: string; name: string | null; phone: string | null; visits: number; units: string | null };

export default function HistoryPage() {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <History />
    </Suspense>
  );
}

function History() {
  const { session, profile, loading } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const code = (params.get('code') || '').toUpperCase();
  const isCoord = profile?.role === 'coordinator';

  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [searching, setSearching] = useState(false);
  const [visits, setVisits] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [mergeTo, setMergeTo] = useState('');

  useEffect(() => {
    if (!loading && !session) router.replace('/login');
  }, [loading, session, router]);

  const loadVisits = useCallback(async () => {
    if (!code) return setVisits([]);
    setBusy(true);
    const { data, error } = await getSupabase()
      .from('entries')
      .select('*')
      .eq('participant_code', code)
      .is('deleted_at', null)
      .order('entry_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(500);
    setBusy(false);
    if (error) setMsg({ kind: 'err', text: error.message });
    else setVisits((data as Entry[]) ?? []);
  }, [code]);

  useEffect(() => {
    if (session && profile) loadVisits();
  }, [session, profile, loadVisits]);

  async function search() {
    const term = q.replace(/[,()%*\\]/g, ' ').trim();
    if (term.length < 2) return setMsg({ kind: 'err', text: 'Type at least 2 letters or digits.' });
    setSearching(true);
    setMsg(null);
    const sb = getSupabase();
    if (isCoord) {
      const { data, error } = await sb.rpc('sa_lookup', { p_q: term });
      if (error) setMsg({ kind: 'err', text: error.message });
      else setHits((data as Hit[]) ?? []);
    } else {
      const { data, error } = await sb
        .from('entries')
        .select('participant_code, patient_name, phone, unit_name')
        .is('deleted_at', null)
        .not('participant_code', 'is', null)
        .or(`patient_name.ilike.%${term}%,phone.ilike.%${term}%,op_number.ilike.%${term}%,participant_code.ilike.%${term}%`)
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) setMsg({ kind: 'err', text: error.message });
      else {
        const map = new Map<string, Hit>();
        (data as { participant_code: string; patient_name: string | null; phone: string | null; unit_name: string }[]).forEach((r) => {
          const h = map.get(r.participant_code);
          if (h) h.visits++;
          else map.set(r.participant_code, { code: r.participant_code, name: r.patient_name, phone: r.phone, visits: 1, units: r.unit_name });
        });
        setHits(Array.from(map.values()).slice(0, 30));
      }
    }
    setSearching(false);
  }

  async function merge() {
    const to = mergeTo.trim().toUpperCase();
    if (!/^SA-\d{6}$/.test(to)) return setMsg({ kind: 'err', text: 'Type the ID to keep, like SA-000123.' });
    if (!window.confirm(`Move all ${visits.length} visit(s) of ${code} to ${to}? ${code} will stop existing.`)) return;
    const { error } = await getSupabase().rpc('sa_merge', { p_from: code, p_to: to });
    if (error) return setMsg({ kind: 'err', text: error.message });
    router.replace(`/history?code=${to}`);
  }

  async function split(id: string) {
    if (!window.confirm('Give this visit its own new ID (it was matched to the wrong person)?')) return;
    const { data, error } = await getSupabase().rpc('sa_split', { p_entry: id });
    if (error) return setMsg({ kind: 'err', text: error.message });
    setMsg({ kind: 'ok', text: `This visit now has the new ID ${data}.` });
    loadVisits();
  }

  if (loading || !session) return <p>Loading…</p>;
  if (!profile) return <div className="msg err">Your account has no profile yet.</div>;

  const latest = visits[0];
  const units = Array.from(new Set(visits.map((v) => v.unit_name)));

  return (
    <div>
      {msg && <div className={`msg ${msg.kind}`}>{msg.text}</div>}

      <div className="card">
        <h2>Find a participant</h2>
        <div className="row">
          <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} placeholder="Name, phone, OP number or SA ID" aria-label="Search participants" />
          <button className="btn small" style={{ flex: 'none' }} onClick={search} disabled={searching}>{searching ? 'Searching…' : 'Search'}</button>
        </div>
        {hits.length > 0 && (
          <div className="list">
            {hits.map((h) => (
              <Link key={h.code} href={`/history?code=${h.code}`} className="listbtn" style={{ textDecoration: 'none' }} onClick={() => setHits([])}>
                <b>{h.code} · {h.name || '(no name)'}</b>
                <span>{[h.phone, `${h.visits} visit${h.visits === 1 ? '' : 's'}`, h.units].filter(Boolean).join(' · ')}</span>
              </Link>
            ))}
          </div>
        )}
        {!isCoord && <p className="hint">You see the visits recorded by your own district.</p>}
      </div>

      {code && (
        <div className="card">
          <h2>{code}{latest?.patient_name ? ` · ${latest.patient_name}` : ''}</h2>
          {latest && (
            <p className="hint" style={{ marginTop: 0 }}>
              {[latest.age != null && `${latest.age} yrs`, latest.sex, latest.category, isCoord && latest.phone].filter(Boolean).join(' · ')}
              {' — '}{visits.length} visit{visits.length === 1 ? '' : 's'}{isCoord && units.length ? ` in ${units.join(', ')}` : ''}
            </p>
          )}
          {busy && <p>Loading…</p>}
          {!busy && visits.length === 0 && <p>No visits found for this ID that you are allowed to see.</p>}

          {visits.map((v) => (
            <div key={v.id} style={{ borderTop: '1px solid var(--line)', padding: '10px 0' }}>
              <b>{v.entry_date}</b> · {ENC[v.encounter_type] ?? v.encounter_type}
              {isCoord && <> · <small>{v.unit_name}</small></>}
              <div>{v.body_region ? `${v.body_region}: ${v.injury_other || v.injury || ''}` : null}</div>
              {treatmentText(v) && <div><small>{treatmentText(v)}</small></div>}
              {v.outcome && OUTCOMES.includes(v.outcome as (typeof OUTCOMES)[number]) && <div><small>Outcome: {v.outcome}</small></div>}
              <small>{[v.event, v.venue, v.sporting_event, v.doctor && `Dr ${v.doctor.replace(/^Dr\.?\s*/i, '')}`].filter(Boolean).join(' · ')}</small>
              {isCoord && <div><button className="btn alt small" style={{ marginTop: 6 }} onClick={() => split(v.id)}>Wrong person? Give this visit a new ID</button></div>}
            </div>
          ))}

          {isCoord && visits.length > 0 && (
            <div style={{ borderTop: '1px solid var(--line)', paddingTop: 12, marginTop: 8 }}>
              <label htmlFor="mt">Same person as another ID? Merge {code} into</label>
              <div className="row">
                <input id="mt" value={mergeTo} onChange={(e) => setMergeTo(e.target.value)} placeholder="SA-000123" />
                <button className="btn alt small" style={{ flex: 'none' }} onClick={merge}>Merge</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
