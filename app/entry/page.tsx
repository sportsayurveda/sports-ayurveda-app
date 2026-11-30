'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { getSupabase } from '@/lib/supabase';
import {
  CATEGORIES,
  ENCOUNTERS,
  INJURY_REGIONS,
  OTHER_TREATMENT_CODE,
  SEXES,
  SUGGESTED,
  TREATMENTS,
  isConditioning,
  type EncounterType,
} from '@/lib/constants';

const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const SESSION_KEY = 'sa_session_v1';

function normalisePhone(raw: string) {
  let d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}

type Msg = { kind: 'ok' | 'warn' | 'err'; text: string } | null;

export default function EntryPage() {
  const { session, profile, units, loading } = useAuth();
  const router = useRouter();

  // Session-level fields: kept between entries so repeat entry is fast.
  const [entryDate, setEntryDate] = useState(todayIST());
  const [unitId, setUnitId] = useState<number | ''>('');
  const [doctor, setDoctor] = useState('');
  const [venue, setVenue] = useState('');
  const [eventName, setEventName] = useState('');

  // Per-person fields
  const [encounter, setEncounter] = useState<EncounterType>('new_case');
  const [sportingEvent, setSportingEvent] = useState('');
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [sex, setSex] = useState('');
  const [opNumber, setOpNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [category, setCategory] = useState('');
  const [region, setRegion] = useState('');
  const [injury, setInjury] = useState('');
  const [injuryOther, setInjuryOther] = useState('');
  const [treatments, setTreatments] = useState<number[]>([]);
  const [treatmentOther, setTreatmentOther] = useState('');
  const [remarks, setRemarks] = useState('');

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [savedCount, setSavedCount] = useState(0);

  const conditioning = isConditioning(encounter);

  useEffect(() => {
    if (!loading && !session) router.replace('/login');
  }, [loading, session, router]);

  // Restore remembered session fields, then fall back to profile defaults.
  useEffect(() => {
    if (!profile) return;
    let saved: Record<string, string> = {};
    try {
      saved = JSON.parse(localStorage.getItem(SESSION_KEY) || '{}');
    } catch {}
    if (saved.date === todayIST()) setEntryDate(saved.date);
    setUnitId(saved.unitId ? Number(saved.unitId) : profile.unit_id ?? '');
    setDoctor(saved.doctor || profile.full_name || '');
    setVenue(saved.venue || '');
    setEventName(saved.eventName || '');
  }, [profile]);

  useEffect(() => {
    if (!profile) return;
    try {
      localStorage.setItem(
        SESSION_KEY,
        JSON.stringify({ date: entryDate, unitId: String(unitId), doctor, venue, eventName })
      );
    } catch {}
  }, [profile, entryDate, unitId, doctor, venue, eventName]);

  const canPickUnit = profile?.role === 'coordinator';
  const injuries = region ? INJURY_REGIONS[region] ?? [] : [];
  const needsInjuryText = !conditioning && (injury === 'Others' || region === 'Others if any');

  function changeEncounter(next: EncounterType) {
    // Switching between injury visit and conditioning resets the fields that mean different things.
    if (isConditioning(next) !== conditioning) {
      setRegion('');
      setInjury('');
      setInjuryOther('');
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

  function validate(): string | null {
    if (!entryDate) return 'Date is required.';
    if (!unitId) return 'Select the unit.';
    if (!doctor.trim()) return 'Doctor name is required.';
    if (!venue.trim()) return 'Venue is required.';
    if (!eventName.trim()) return 'Event is required.';
    if (!sportingEvent.trim()) return 'Sporting event is required.';
    if (!name.trim()) return 'Name is required.';
    const a = Number(age);
    if (!age || !Number.isInteger(a) || a < 3 || a > 100) return 'Enter a valid age (3–100).';
    if (!sex) return 'Select sex.';
    if (!opNumber.trim()) return 'OP number is required.';
    if (!/^\d{10}$/.test(normalisePhone(phone))) return 'Enter a 10-digit phone number.';
    if (!category) return 'Select player category or coach.';
    if (!conditioning) {
      if (!region) return 'Select the body region.';
      if (!injury) return 'Select the type of injury.';
      if (needsInjuryText && !injuryOther.trim()) return 'Describe the injury for "Others".';
    }
    return null;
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
    const id = crypto.randomUUID();
    const row = {
      id,
      entry_date: entryDate,
      unit_id: Number(unitId),
      doctor: doctor.trim(),
      venue: venue.trim(),
      event: eventName.trim(),
      sporting_event: sportingEvent.trim(),
      patient_name: name.trim(),
      age: Number(age),
      sex,
      op_number: opNumber.trim(),
      phone: normalisePhone(phone),
      category,
      encounter_type: encounter,
      body_region: conditioning ? null : region,
      injury: conditioning ? null : injury,
      injury_other: !conditioning && needsInjuryText ? injuryOther.trim() : null,
      treatments,
      treatment_other: treatments.includes(OTHER_TREATMENT_CODE) && treatmentOther.trim() ? treatmentOther.trim() : null,
      remarks: remarks.trim() || null,
    };
    const { error } = await sb.from('entries').insert(row);
    if (error) {
      setBusy(false);
      setMsg({ kind: 'err', text: 'Not saved: ' + error.message });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // Saved in Supabase. Push to Google Sheets; failure here never loses the entry.
    let synced = false;
    try {
      const token = (await sb.auth.getSession()).data.session?.access_token;
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ids: [id] }),
      });
      const j = await res.json().catch(() => ({}));
      synced = res.ok && j.synced > 0;
    } catch {}

    setSavedCount((c) => c + 1);
    setMsg(
      synced
        ? { kind: 'ok', text: `Saved: ${name.trim()}. Ready for the next entry.` }
        : { kind: 'warn', text: `Saved: ${name.trim()}. Google Sheet sync is pending; use "Retry sync" on the Entries page.` }
    );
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
      </div>
    );

  return (
    <form onSubmit={submit} noValidate>
      {msg && <div className={`msg ${msg.kind}`}>{msg.text}</div>}
      {savedCount > 0 && <p className="hint">{savedCount} saved in this session.</p>}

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
        {conditioning && (
          <p className="hint">Conditioning is an encounter type, not a treatment. Injury fields are hidden.</p>
        )}
      </div>

      <div className="card">
        <h2>2. Session details</h2>
        <div className="grid two">
          <div>
            <label htmlFor="date">Date <span className="req">*</span></label>
            <input id="date" type="date" value={entryDate} max={todayIST()} onChange={(e) => setEntryDate(e.target.value)} />
          </div>
          <div>
            <label htmlFor="unit">Unit <span className="req">*</span></label>
            <select id="unit" value={unitId} disabled={!canPickUnit} onChange={(e) => setUnitId(Number(e.target.value))}>
              <option value="">Select unit</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="doctor">Doctor <span className="req">*</span></label>
            <input id="doctor" value={doctor} onChange={(e) => setDoctor(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="venue">Venue <span className="req">*</span></label>
            <input id="venue" value={venue} onChange={(e) => setVenue(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="event">Event (meet / camp) <span className="req">*</span></label>
            <input id="event" value={eventName} onChange={(e) => setEventName(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="sport">Sporting event <span className="req">*</span></label>
            <input id="sport" value={sportingEvent} onChange={(e) => setSportingEvent(e.target.value)} placeholder="e.g. Athletics, Football" autoComplete="off" />
          </div>
        </div>
        <p className="hint">Date, unit, doctor, venue and event are remembered for the next entry.</p>
      </div>

      <div className="card">
        <h2>3. Participant</h2>
        <div className="grid two">
          <div>
            <label htmlFor="name">Name <span className="req">*</span></label>
            <input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="age">Age <span className="req">*</span></label>
            <input id="age" type="number" inputMode="numeric" min={3} max={100} value={age} onChange={(e) => setAge(e.target.value)} />
          </div>
          <div>
            <label htmlFor="sex">Sex <span className="req">*</span></label>
            <select id="sex" value={sex} onChange={(e) => setSex(e.target.value)}>
              <option value="">Select</option>
              {SEXES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="cat">Player level / coach <span className="req">*</span></label>
            <select id="cat" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Select</option>
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="op">OP number <span className="req">*</span></label>
            <input id="op" value={opNumber} onChange={(e) => setOpNumber(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="phone">Phone number <span className="req">*</span></label>
            <input id="phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10 digits" autoComplete="off" />
          </div>
        </div>
      </div>

      {!conditioning && (
        <div className="card">
          <h2>4. Injury</h2>
          <div className="grid two">
            <div>
              <label htmlFor="region">Body region <span className="req">*</span></label>
              <select id="region" value={region} onChange={(e) => changeRegion(e.target.value)}>
                <option value="">Select region</option>
                {Object.keys(INJURY_REGIONS).map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="injury">Type of injury <span className="req">*</span></label>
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
              <label htmlFor="iother">Describe the injury <span className="req">*</span></label>
              <input id="iother" value={injuryOther} onChange={(e) => setInjuryOther(e.target.value)} />
            </div>
          )}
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

      <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save entry'}</button>
    </form>
  );
}
