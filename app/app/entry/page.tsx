'use client';

import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { getSupabase } from '@/lib/supabase';
import {
  CATEGORIES,
  COMMON_SPORTS,
  ENCOUNTERS,
  INJURY_REGIONS,
  OTHER_TREATMENT_CODE,
  OUTCOMES,
  SEXES,
  SUGGESTED,
  TREATMENTS,
  isConditioning,
  type EncounterType,
} from '@/lib/constants';
import { isNetworkError, normalisePhone, todayIST } from '@/lib/format';
import { enqueue } from '@/lib/offline';
import { getRecent, pushRecent } from '@/lib/history';
import { toJpeg } from '@/lib/imageShrink';
import type { CleanRow } from '@/lib/scanSchema';
import type { Entry } from '@/lib/types';

const SESSION_KEY = 'sa_session_v1';

type Msg = { kind: 'ok' | 'warn' | 'err'; text: string } | null;
type Prev = Pick<Entry, 'patient_name' | 'age' | 'sex' | 'op_number' | 'phone' | 'category' | 'sporting_event' | 'unit_name' | 'participant_code'>;

export default function EntryPage() {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <EntryForm />
    </Suspense>
  );
}

function EntryForm() {
  const { session, profile, units, loading, profileError } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const editId = params.get('edit');

  // Session-level fields: kept between entries so repeat entry is fast.
  const [entryDate, setEntryDate] = useState(todayIST());
  const [unitId, setUnitId] = useState<number | ''>('');
  const [doctor, setDoctor] = useState('');
  const [venue, setVenue] = useState('');
  const [eventName, setEventName] = useState('');
  const [sportingEvent, setSportingEvent] = useState('');

  // Per-person fields
  const [encounter, setEncounter] = useState<EncounterType>('new_case');
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [sex, setSex] = useState('');
  const [opNumber, setOpNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [category, setCategory] = useState('');
  const [region, setRegion] = useState('');
  const [injury, setInjury] = useState('');
  const [injuryOther, setInjuryOther] = useState('');
  const [outcome, setOutcome] = useState('');
  const [treatments, setTreatments] = useState<number[]>([]);
  const [treatmentOther, setTreatmentOther] = useState('');
  const [remarks, setRemarks] = useState('');

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [savedCount, setSavedCount] = useState(0);

  // "Find a previous participant"
  const [prevQuery, setPrevQuery] = useState('');
  const [prevResults, setPrevResults] = useState<Prev[]>([]);
  const [prevBusy, setPrevBusy] = useState(false);
  const [cardBusy, setCardBusy] = useState(false);
  const [cardPhotos, setCardPhotos] = useState<string[]>([]);
  const [cardVisits, setCardVisits] = useState<CleanRow[]>([]);
  const [cardPatient, setCardPatient] = useState<CleanRow | null>(null);
  const [cardSaved, setCardSaved] = useState<Set<string>>(new Set());
  const [cardPick, setCardPick] = useState(0);
  const [participantCode, setParticipantCode] = useState('');
  const [savedCode, setSavedCode] = useState<{ code: string; name: string } | null>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);
  const searchSeq = useRef(0);

  const [recentVenues, setRecentVenues] = useState<string[]>([]);
  const [recentEvents, setRecentEvents] = useState<string[]>([]);
  const [recentSports, setRecentSports] = useState<string[]>([]);

  const conditioning = isConditioning(encounter);
  const isEdit = !!editId;

  useEffect(() => {
    if (!loading && !session) router.replace('/login');
  }, [loading, session, router]);

  useEffect(() => {
    setRecentVenues(getRecent('venue'));
    setRecentEvents(getRecent('event'));
    setRecentSports(getRecent('sport'));
  }, []);

  // Restore remembered session fields (new entries only), then fall back to profile defaults.
  useEffect(() => {
    if (!profile || editId) return;
    let saved: Record<string, string> = {};
    try {
      saved = JSON.parse(localStorage.getItem(SESSION_KEY) || '{}');
    } catch {}
    if (saved.date === todayIST()) setEntryDate(saved.date);
    setUnitId(saved.unitId ? Number(saved.unitId) : profile.unit_id ?? '');
    setDoctor(saved.doctor || profile.full_name || '');
    setVenue(saved.venue || '');
    setEventName(saved.eventName || '');
    setSportingEvent(saved.sportingEvent || '');
  }, [profile, editId]);

  useEffect(() => {
    if (!profile || editId) return;
    try {
      localStorage.setItem(
        SESSION_KEY,
        JSON.stringify({ date: entryDate, unitId: String(unitId), doctor, venue, eventName, sportingEvent })
      );
    } catch {}
  }, [profile, editId, entryDate, unitId, doctor, venue, eventName, sportingEvent]);

  // Load an entry for editing
  useEffect(() => {
    if (!editId || !session) return;
    (async () => {
      const { data, error } = await getSupabase().from('entries').select('*').eq('id', editId).maybeSingle();
      if (error || !data) {
        setMsg({ kind: 'err', text: error?.message || 'This entry could not be found, or you can no longer edit it.' });
        return;
      }
      const e = data as Entry;
      setEntryDate(e.entry_date);
      setUnitId(e.unit_id);
      setDoctor(e.doctor ?? '');
      setVenue(e.venue ?? '');
      setEventName(e.event ?? '');
      setSportingEvent(e.sporting_event ?? '');
      setEncounter(e.encounter_type as EncounterType);
      setName(e.patient_name ?? '');
      setAge(e.age != null ? String(e.age) : '');
      setSex(e.sex ?? '');
      setOpNumber(e.op_number ?? '');
      setPhone(e.phone ?? '');
      setCategory(e.category ?? '');
      setRegion(e.body_region ?? '');
      setInjury(e.injury ?? '');
      setInjuryOther(e.injury_other ?? '');
      setOutcome(e.outcome ?? '');
      setTreatments(e.treatments ?? []);
      setTreatmentOther(e.treatment_other ?? '');
      setRemarks(e.remarks ?? '');
    })();
  }, [editId, session]);

  // Search earlier entries (only what this login is allowed to see)
  useEffect(() => {
    const q = prevQuery.replace(/[,()%*\\]/g, ' ').trim();
    if (q.length < 2 || isEdit) {
      setPrevResults([]);
      return;
    }
    const seq = ++searchSeq.current;
    const t = setTimeout(async () => {
      setPrevBusy(true);
      const { data } = await getSupabase()
        .from('entries')
        .select('patient_name, age, sex, op_number, phone, category, sporting_event, unit_name, participant_code')
        .or(`patient_name.ilike.%${q}%,op_number.ilike.%${q}%,phone.ilike.%${q}%,participant_code.ilike.%${q}%`)
        .order('created_at', { ascending: false })
        .limit(30);
      if (seq !== searchSeq.current) return;
      const seen = new Set<string>();
      const uniq: Prev[] = [];
      ((data as Prev[]) ?? []).forEach((r) => {
        const k = `${r.participant_code ?? ''}|${r.op_number ?? ''}|${(r.patient_name ?? '').toLowerCase()}|${r.phone ?? ''}`;
        if (!seen.has(k)) {
          seen.add(k);
          uniq.push(r);
        }
      });
      setPrevResults(uniq.slice(0, 6));
      setPrevBusy(false);
    }, 300);
    return () => clearTimeout(t);
  }, [prevQuery, isEdit]);

  function usePrevious(p: Prev) {
    setName(p.patient_name ?? '');
    setAge(p.age != null ? String(p.age) : '');
    setSex(p.sex ?? '');
    setOpNumber(p.op_number ?? '');
    setPhone(p.phone ?? '');
    setCategory(p.category ?? '');
    setParticipantCode(p.participant_code ?? '');
    if (p.sporting_event) setSportingEvent(p.sporting_event);
    setPrevQuery('');
    setPrevResults([]);
    setMsg({ kind: 'ok', text: `Details filled in${p.participant_code ? ` (ID ${p.participant_code})` : ''}. Choose what was done this time; use "Follow-up" for a repeat visit.` });
  }

  // Fills the form from one visit read off the OP card. Nothing is saved: the doctor checks and presses Save.
  function applyVisit(r: CleanRow, p: CleanRow, extra?: string) {
    if (p.participant_code) setParticipantCode(p.participant_code);
    if (p.patient_name) setName(p.patient_name);
    if (p.age != null) setAge(String(p.age));
    if (p.sex) setSex(p.sex);
    if (p.op_number) setOpNumber(p.op_number);
    if (p.phone) setPhone(p.phone);
    if (p.category) setCategory(p.category);
    if (r.sporting_event || p.sporting_event) setSportingEvent((r.sporting_event || p.sporting_event) as string);
    setEntryDate(r.entry_date || todayIST());
    const enc = (r.encounter_type as EncounterType) || null;
    const cond = enc ? isConditioning(enc) : false;
    // start the visit part of the form clean, then fill it
    setRegion(''); setInjury(''); setInjuryOther(''); setOutcome(''); setTreatments([]); setTreatmentOther(''); setRemarks('');
    if (enc) setEncounter(enc);
    if (!cond) {
      if (r.body_region) setRegion(r.body_region);
      if (r.injury) setInjury(r.injury);
      if (r.injury_other) setInjuryOther(r.injury_other);
      if (r.outcome) setOutcome(r.outcome);
    }
    if (r.treatments?.length) setTreatments(r.treatments);
    if (r.treatment_other) setTreatmentOther(r.treatment_other);
    if (r.remarks) setRemarks(r.remarks);
    setMsg({
      kind: r.uncertain || p.uncertain ? 'warn' : 'ok',
      text:
        'The form is filled in from the card' + (p.participant_code ? ` (ID ${p.participant_code} found on the card)` : '') +
        '. Check every box against the card, then press Save.' +
        (extra ? ` ${extra}` : '') +
        (r.note ? ` Note: ${r.note}` : ''),
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function addCardPhotos(files: FileList | null) {
    if (!files || !files.length) return;
    const room = 2 - cardPhotos.length;
    if (room <= 0) return setMsg({ kind: 'err', text: 'A card can have at most 2 photos (front and back).' });
    const added: string[] = [];
    for (const f of Array.from(files).slice(0, room)) {
      try {
        added.push(await toJpeg(f));
      } catch (e) {
        setMsg({ kind: 'err', text: (e as Error).message });
      }
    }
    setCardPhotos((c) => [...c, ...added].slice(0, 2));
  }

  async function readCard() {
    if (!cardPhotos.length) return;
    setCardBusy(true);
    setMsg(null);
    try {
      const token = (await getSupabase().auth.getSession()).data.session?.access_token;
      const res = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ images: cardPhotos, mode: 'card' }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Failed (${res.status})`);
      const visits = ((j.rows ?? []) as CleanRow[]).filter(Boolean);
      if (!visits.length) throw new Error('Nothing could be read from this card. Try a clearer, flatter photo.');

      // Which dates are already entered for this OP number?
      const saved = new Set<string>();
      const op = visits.find((v) => v.op_number)?.op_number;
      if (op) {
        try {
          const { data } = await getSupabase().from('entries').select('entry_date').eq('op_number', op).is('deleted_at', null);
          (data ?? []).forEach((d: { entry_date: string }) => saved.add(d.entry_date));
        } catch {}
      }
      const patient: CleanRow = { ...visits[0], ...Object.fromEntries(Object.entries(visits[visits.length - 1]).filter(([k, v]) => ['patient_name', 'age', 'sex', 'op_number', 'phone', 'participant_code'].includes(k) && v)) } as CleanRow;
      const today = todayIST();
      // default: the visit dated today; else the newest visit that is not already entered; else the newest
      let pick = visits.findIndex((v) => v.entry_date === today);
      if (pick < 0) {
        for (let i = visits.length - 1; i >= 0; i--) {
          if (!visits[i].entry_date || !saved.has(visits[i].entry_date as string)) { pick = i; break; }
        }
      }
      if (pick < 0) pick = visits.length - 1;
      setCardPatient(patient);
      setCardVisits(visits);
      setCardSaved(saved);
      setCardPick(pick);
      const done = visits[pick].entry_date && saved.has(visits[pick].entry_date as string);
      applyVisit(visits[pick], patient, [
        visits.length > 1 ? `${visits.length} visits were found on this card; the one shown is picked below.` : '',
        done ? 'This date is already entered for this OP number.' : '',
      ].filter(Boolean).join(' '));
    } catch (e) {
      setMsg({ kind: 'err', text: (e as Error).message });
    } finally {
      setCardBusy(false);
    }
  }

  const canPickUnit = profile?.role === 'coordinator';
  const injuries = region ? INJURY_REGIONS[region] ?? [] : [];
  const needsInjuryText = !conditioning && (injury === 'Others' || region === 'Others if any');

  function changeEncounter(next: EncounterType) {
    if (isConditioning(next) !== conditioning) {
      setRegion('');
      setInjury('');
      setInjuryOther('');
      setOutcome('');
      setTreatments([]);
      setTreatmentOther('');
    }
    setEncounter(next);
  }

  function changeRegion(r: string) {
    setRegion(r);
    const list = INJURY_REGIONS[r] ?? [];
    setInjury(list.length === 1 ? list[0] : '');
    setInjuryOther('');
  }

  function toggleTreatment(code: number) {
    setTreatments((cur) => (cur.includes(code) ? cur.filter((c) => c !== code) : [...cur, code].sort((a, b) => a - b)));
  }

  // Nothing is mandatory except the unit (every entry must belong to one).
  // Values that are typed must be sensible; otherwise leave them blank.
  function validate(): string | null {
    if (!unitId) return 'Select the unit.';
    if (age) {
      const a = Number(age);
      if (!Number.isInteger(a) || a < 3 || a > 100) return 'Age should be a number from 3 to 100, or leave it blank.';
    }
    if (phone.trim() && !/^\d{10}$/.test(normalisePhone(phone))) {
      return 'Phone number should be 10 digits, or leave it blank.';
    }
    return null;
  }

  function buildRow() {
    return {
      entry_date: entryDate || todayIST(),
      unit_id: Number(unitId),
      doctor: doctor.trim() || null,
      venue: venue.trim() || null,
      event: eventName.trim() || null,
      sporting_event: sportingEvent.trim() || null,
      patient_name: name.trim() || null,
      age: age ? Number(age) : null,
      sex: sex || null,
      op_number: opNumber.trim() || null,
      phone: phone.trim() ? normalisePhone(phone) : null,
      category: category || null,
      encounter_type: encounter,
      body_region: conditioning ? null : region || null,
      injury: conditioning ? null : injury || null,
      injury_other: !conditioning && needsInjuryText && injuryOther.trim() ? injuryOther.trim() : null,
      outcome: conditioning ? null : outcome || null,
      treatments,
      treatment_other: treatments.includes(OTHER_TREATMENT_CODE) && treatmentOther.trim() ? treatmentOther.trim() : null,
      remarks: remarks.trim() || null,
      participant_code: participantCode.trim() || null,
    };
  }

  async function pushToSheet(sb: ReturnType<typeof getSupabase>, id: string) {
    try {
      const token = (await sb.auth.getSession()).data.session?.access_token;
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ids: [id] }),
      });
      const j = await res.json().catch(() => ({}));
      return res.ok && j.synced > 0;
    } catch {
      return false;
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    const problem = validate();
    if (problem) {
      setMsg({ kind: 'err', text: problem });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setBusy(true);
    const sb = getSupabase();
    const row = buildRow();

    // ---- editing an existing entry ----
    if (isEdit && editId) {
      const { data, error } = await sb.from('entries').update(row).eq('id', editId).select('id');
      if (error || !data || data.length === 0) {
        setBusy(false);
        setMsg({
          kind: 'err',
          text: error ? 'Not saved: ' + error.message : 'Not saved. Doctors can edit an entry only within 7 days of entering it. Ask the State Coordinator.',
        });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      await pushToSheet(sb, editId);
      router.push('/entries');
      return;
    }

    // ---- new entry ----
    // Warn (not block) if the same OP number was already entered today for this unit and type.
    if (row.op_number && navigator.onLine) {
      try {
        const { count } = await sb
          .from('entries')
          .select('id', { count: 'exact', head: true })
          .eq('op_number', row.op_number)
          .eq('entry_date', row.entry_date)
          .eq('unit_id', row.unit_id)
          .eq('encounter_type', row.encounter_type);
        if (count && count > 0) {
          const ok = window.confirm(
            `OP number ${row.op_number} has already been entered on this date as "${
              ENCOUNTERS.find((x) => x.value === encounter)?.label
            }". Save again anyway?`
          );
          if (!ok) {
            setBusy(false);
            return;
          }
        }
      } catch {}
    }

    pushRecent('venue', venue);
    pushRecent('event', eventName);
    pushRecent('sport', sportingEvent);
    setRecentVenues(getRecent('venue'));
    setRecentEvents(getRecent('event'));
    setRecentSports(getRecent('sport'));

    const id = crypto.randomUUID();
    const full = { id, ...row };
    let saved = false;
    let queued = false;

    if (navigator.onLine) {
      const { data: ins, error } = await sb.from('entries').insert(full).select('participant_code');
      if (!error) {
        saved = true;
        const c = (ins as { participant_code: string | null }[] | null)?.[0]?.participant_code;
        if (c) setSavedCode({ code: c, name: name.trim() });
      }
      else if (isNetworkError(error)) {
        enqueue(full);
        queued = true;
      } else {
        setBusy(false);
        setMsg({ kind: 'err', text: 'Not saved: ' + error.message });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    } else {
      enqueue(full);
      queued = true;
    }

    const who = name.trim() ? `: ${name.trim()}` : '';
    if (saved) {
      const synced = await pushToSheet(sb, id);
      setMsg(
        synced
          ? { kind: 'ok', text: `Saved${who}. Ready for the next entry.` }
          : { kind: 'warn', text: `Saved${who}. Google Sheet sync is pending; it will retry automatically, or use "Retry sync" on the Entries page.` }
      );
    } else if (queued) {
      setMsg({ kind: 'warn', text: `No connection. Saved on this phone${who}. It uploads automatically when you are back online.` });
    }

    if (!saved) setSavedCode(null);
    setSavedCount((c) => c + 1);
    setParticipantCode('');
    setCardPhotos([]);
    if (cardVisits.length) setCardSaved((c) => new Set(c).add(row.entry_date));
    // Reset per-person fields, keep date / unit / doctor / venue / event / sporting event.
    setName('');
    setAge('');
    setSex('');
    setOpNumber('');
    setPhone('');
    setCategory('');
    setRegion('');
    setInjury('');
    setInjuryOther('');
    setOutcome('');
    setTreatments([]);
    setTreatmentOther('');
    setRemarks('');
    setBusy(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (loading || !session) return <p>Loading…</p>;
  if (!profile)
    return (
      <div className="msg err">
        Your account has no profile yet. Ask the State Coordinator to set up your unit.
        {profileError && <div style={{ fontWeight: 400, marginTop: 6 }}>Details: {profileError}</div>}
      </div>
    );

  const sportOptions = Array.from(new Set([...recentSports, ...COMMON_SPORTS]));

  return (
    <form onSubmit={submit} noValidate>
      {isEdit && <div className="msg warn">Editing an existing entry. Changes are recorded in the audit log.</div>}
      {savedCode && (
        <div className="card" style={{ borderColor: 'var(--green)', borderWidth: 2, textAlign: 'center' }}>
          <p style={{ margin: 0 }}>Participant ID{savedCode.name ? ` for ${savedCode.name}` : ''}</p>
          <p style={{ fontSize: 32, fontWeight: 800, margin: '4px 0', letterSpacing: 1 }}>{savedCode.code}</p>
          <p className="hint" style={{ margin: 0 }}>Write this on the OP card for future reference.</p>
          <p style={{ marginTop: 8 }}><Link href={`/history?code=${savedCode.code}`}>View history</Link> · <button type="button" className="linkbtn" onClick={() => setSavedCode(null)}>Dismiss</button></p>
        </div>
      )}
      {msg && <div className={`msg ${msg.kind}`}>{msg.text}</div>}
      {savedCount > 0 && <p className="hint">{savedCount} saved in this session.</p>}

      {!isEdit && (
        <div className="card">
          <h2>Scan an OP card</h2>
          <p className="hint" style={{ marginTop: 0 }}>Photograph the card (and its back if follow-ups are written there). Then press “Read card”. The form fills in and you check it before saving.</p>
          <div style={{ display: 'grid', gap: 10, marginTop: 8 }}>
            <button type="button" className="btn alt" disabled={cardBusy || cardPhotos.length >= 2} onClick={() => camRef.current?.click()}>📷 Take photo ({cardPhotos.length}/2)</button>
            <button type="button" className="btn alt" disabled={cardBusy || cardPhotos.length >= 2} onClick={() => galRef.current?.click()}>🖼️ Choose from gallery / files</button>
          </div>
          <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { addCardPhotos(e.target.files); e.target.value = ''; }} aria-label="Take an OP card photo" />
          <input ref={galRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addCardPhotos(e.target.files); e.target.value = ''; }} aria-label="Choose OP card photos" />
          {cardPhotos.map((src, i) => (
            <div key={i} className="row" style={{ margin: '8px 0' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt={i === 0 ? 'Card front' : 'Card back'} style={{ width: 70, height: 70, objectFit: 'cover', borderRadius: 8, flex: 'none' }} />
              <span style={{ flex: '1 1 120px' }}>{i === 0 ? 'Photo 1 (front)' : 'Photo 2 (back)'}</span>
              <button type="button" className="btn alt small danger" disabled={cardBusy} onClick={() => setCardPhotos((c) => c.filter((_, k) => k !== i))}>Remove</button>
            </div>
          ))}
          {cardPhotos.length > 0 && (
            <button type="button" className="btn" style={{ marginTop: 8 }} disabled={cardBusy} onClick={readCard}>{cardBusy ? 'Reading… about 10–30 seconds' : 'Read card'}</button>
          )}
          {cardVisits.length > 1 && cardPatient && (
            <div style={{ marginTop: 12 }}>
              <b>Visits found on this card</b>
              <p className="hint" style={{ marginTop: 2 }}>Tap “Use” to fill the form with a different visit.</p>
              {cardVisits.map((v, i) => {
                const done = !!v.entry_date && cardSaved.has(v.entry_date);
                return (
                  <div key={i} className="row" style={{ margin: '6px 0', padding: 8, border: i === cardPick ? '2px solid var(--green)' : '1px solid var(--line)', borderRadius: 8 }}>
                    <span style={{ flex: '1 1 180px' }}>
                      <b>{v.entry_date || 'No date (today?)'}</b> · {ENCOUNTERS.find((x) => x.value === v.encounter_type)?.label ?? '—'}
                      <br /><small>{[v.injury_other || v.injury, v.treatments.length ? `${v.treatments.length} treatment(s)` : ''].filter(Boolean).join(' · ') || '—'}</small>
                      {done && <span className="badge synced" style={{ marginLeft: 6 }}>already entered</span>}
                    </span>
                    <button type="button" className="btn alt small" style={{ flex: 'none' }} disabled={i === cardPick} onClick={() => { setCardPick(i); applyVisit(v, cardPatient, done ? 'This date is already entered for this OP number.' : ''); }}>{i === cardPick ? 'Selected' : 'Use'}</button>
                  </div>
                );
              })}
            </div>
          )}
          {cardBusy && <p className="hint">Reading the card…</p>}
        </div>
      )}

      {!isEdit && (
        <div className="card">
          <h2>Find a previous participant</h2>
          <input
            value={prevQuery}
            onChange={(e) => setPrevQuery(e.target.value)}
            placeholder="Type name, OP number, phone or SA ID"
            autoComplete="off"
            aria-label="Search previous participants"
          />
          {prevBusy && <p className="hint">Searching…</p>}
          {prevResults.length > 0 && (
            <div className="list">
              {prevResults.map((p, i) => (
                <button type="button" key={i} className="listbtn" onClick={() => usePrevious(p)}>
                  <b>{p.patient_name || '(no name)'}</b>
                  <span>
                    {[p.participant_code, p.age, p.sex, p.op_number && `OP ${p.op_number}`, p.sporting_event, p.unit_name].filter(Boolean).join(' · ')}
                  </span>
                </button>
              ))}
            </div>
          )}
          <p className="hint">Optional. Fills in name, age, sex, OP number, phone and level for a repeat visit.</p>
        </div>
      )}

      <div className="card">
        <h2>1. What was done?</h2>
        <div className="seg" role="radiogroup" aria-label="Encounter type">
          {ENCOUNTERS.map((en) => (
            <button
              type="button"
              key={en.value}
              className={encounter === en.value ? 'on' : ''}
              aria-pressed={encounter === en.value}
              onClick={() => changeEncounter(en.value)}
            >
              {en.label}
            </button>
          ))}
        </div>
        {conditioning && <p className="hint">Conditioning is an encounter type, not a treatment. Injury fields are hidden.</p>}
      </div>

      <div className="card">
        <h2>2. Session details</h2>
        <div className="grid two">
          <div>
            <label htmlFor="date">Date</label>
            <input id="date" type="date" value={entryDate} max={todayIST()} onChange={(e) => setEntryDate(e.target.value)} />
          </div>
          <div>
            <label htmlFor="unit">Unit</label>
            <select id="unit" value={unitId} disabled={!canPickUnit} onChange={(e) => setUnitId(Number(e.target.value))}>
              <option value="">Select unit</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="doctor">Doctor</label>
            <input id="doctor" value={doctor} onChange={(e) => setDoctor(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="venue">Venue</label>
            <input id="venue" list="venues" value={venue} onChange={(e) => setVenue(e.target.value)} autoComplete="off" />
            <datalist id="venues">{recentVenues.map((v) => <option key={v} value={v} />)}</datalist>
          </div>
          <div>
            <label htmlFor="event">Event (meet / camp)</label>
            <input id="event" list="events" value={eventName} onChange={(e) => setEventName(e.target.value)} autoComplete="off" />
            <datalist id="events">{recentEvents.map((v) => <option key={v} value={v} />)}</datalist>
          </div>
          <div>
            <label htmlFor="sport">Sporting event</label>
            <input id="sport" list="sports" value={sportingEvent} onChange={(e) => setSportingEvent(e.target.value)} placeholder="e.g. Athletics, Football" autoComplete="off" />
            <datalist id="sports">{sportOptions.map((v) => <option key={v} value={v} />)}</datalist>
          </div>
        </div>
        {!isEdit && <p className="hint">Date, unit, doctor, venue, event and sporting event are remembered for the next entry.</p>}
      </div>

      <div className="card">
        <h2>3. Participant</h2>
        <div className="grid two">
          <div>
            <label htmlFor="name">Name</label>
            <input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="age">Age</label>
            <input id="age" type="number" inputMode="numeric" min={3} max={100} value={age} onChange={(e) => setAge(e.target.value)} />
          </div>
          <div>
            <label htmlFor="sex">Sex</label>
            <select id="sex" value={sex} onChange={(e) => setSex(e.target.value)}>
              <option value="">Select</option>
              {SEXES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="cat">Player level / coach</label>
            <select id="cat" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Select</option>
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="op">OP number</label>
            <input id="op" value={opNumber} onChange={(e) => setOpNumber(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="phone">Phone number</label>
            <input id="phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10 digits" autoComplete="off" />
          </div>
        </div>
      </div>

      {!conditioning && (
        <div className="card">
          <h2>4. Injury</h2>
          <div className="grid two">
            <div>
              <label htmlFor="region">Body region</label>
              <select id="region" value={region} onChange={(e) => changeRegion(e.target.value)}>
                <option value="">Select region</option>
                {Object.keys(INJURY_REGIONS).map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="injury">Type of injury</label>
              <select id="injury" value={injury} disabled={!region} onChange={(e) => setInjury(e.target.value)}>
                <option value="">{region ? 'Select injury' : 'Choose region first'}</option>
                {injuries.map((i) => (
                  <option key={i}>{i}</option>
                ))}
              </select>
            </div>
          </div>
          {needsInjuryText && (
            <div style={{ marginTop: 12 }}>
              <label htmlFor="iother">Describe the injury</label>
              <input id="iother" value={injuryOther} onChange={(e) => setInjuryOther(e.target.value)} />
            </div>
          )}
          <div style={{ marginTop: 12 }}>
            <label htmlFor="outcome">Treatment outcome</label>
            <select id="outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
              <option value="">Not decided yet</option>
              {OUTCOMES.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
            <p className="hint">Leave blank until the outcome is known; you can edit the entry later. It is never filled in automatically.</p>
          </div>
          {encounter === 'follow_up' && (
            <p className="hint">Follow-up: choose the region and injury being followed up. It is counted as a follow-up, not a new injury.</p>
          )}
        </div>
      )}

      <div className="card">
        <h2>{conditioning ? '4. Conditioning given (optional)' : '5. Treatments given'}</h2>
        {conditioning && (
          <div className="row" style={{ marginBottom: 10 }}>
            <button
              type="button"
              className="btn alt small"
              onClick={() => setTreatments([...SUGGESTED[encounter as 'pre_event' | 'post_event']])}
            >
              Tick suggested for {encounter === 'pre_event' ? 'pre-event' : 'post-event'}
            </button>
            <button type="button" className="btn alt small" onClick={() => setTreatments([])}>
              Clear
            </button>
          </div>
        )}
        <div className="checks">
          {TREATMENTS.map((t, i) => {
            const code = i + 1;
            const on = treatments.includes(code);
            return (
              <label key={code} className={`check ${on ? 'on' : ''}`} style={{ marginBottom: 0 }}>
                <input type="checkbox" checked={on} onChange={() => toggleTreatment(code)} />
                <span>{code}. {t}</span>
              </label>
            );
          })}
        </div>
        {treatments.includes(OTHER_TREATMENT_CODE) && (
          <div style={{ marginTop: 12 }}>
            <label htmlFor="tother">Other (specify)</label>
            <input id="tother" value={treatmentOther} onChange={(e) => setTreatmentOther(e.target.value)} />
          </div>
        )}
        {conditioning && <p className="hint">Suggestions are only a shortcut. Tick whatever your team actually gave, or nothing.</p>}
      </div>

      <div className="card">
        <label htmlFor="remarks">Remarks</label>
        <textarea id="remarks" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      </div>

      <button className="btn" disabled={busy}>{busy ? 'Saving…' : isEdit ? 'Save changes' : 'Save entry'}</button>
      {isEdit && (
        <button type="button" className="btn alt" style={{ marginTop: 10 }} onClick={() => router.push('/entries')}>
          Cancel
        </button>
      )}
    </form>
  );
}
