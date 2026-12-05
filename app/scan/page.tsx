'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { getSupabase } from '@/lib/supabase';
import { CATEGORIES, ENCOUNTERS, INJURY_REGIONS, OUTCOMES, SEXES, TREATMENTS, isConditioning, type EncounterType } from '@/lib/constants';
import { normalisePhone, todayIST } from '@/lib/format';
import { pushSyncIds, saveEntryRows } from '@/lib/saveEntries';
import type { CleanRow } from '@/lib/scanSchema';

const SESSION_KEY = 'sa_session_v1';

type Page = { name: string; dataUrl: string; status: 'waiting' | 'reading' | 'done' | 'error'; error?: string; count?: number };
type SRow = {
  id: string; include: boolean; uncertain: boolean; note: string; dup: boolean;
  patient_name: string; age: string; sex: string; op_number: string; phone: string; category: string;
  sporting_event: string; encounter_type: EncounterType; body_region: string; injury: string; injury_other: string;
  outcome: string; treatments: number[]; treatment_other: string; remarks: string; entry_date: string;
};

// Shrinks a phone photo so it uploads quickly and stays under the server size limit.
async function toJpeg(file: File): Promise<string> {
  let source: ImageBitmap | HTMLImageElement;
  let w: number, h: number;
  try {
    source = await createImageBitmap(file);
    w = source.width; h = source.height;
  } catch {
    const url = URL.createObjectURL(file);
    source = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('This photo could not be opened. Use a JPEG or PNG photo.'));
      i.src = url;
    });
    w = source.naturalWidth; h = source.naturalHeight;
  }
  let max = 2000;
  let quality = 0.85;
  for (let attempt = 0; attempt < 5; attempt++) {
    const scale = Math.min(1, max / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * scale);
    c.height = Math.round(h * scale);
    c.getContext('2d')!.drawImage(source, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/jpeg', quality);
    if (out.length < 3_500_000) return out;
    max = Math.round(max * 0.8);
    quality = Math.max(0.6, quality - 0.08);
  }
  throw new Error('The photo is too large even after shrinking.');
}

const blankRow = (r: CleanRow, defaultEnc: EncounterType): SRow => {
  const enc = (r.encounter_type as EncounterType) || defaultEnc;
  return {
    id: crypto.randomUUID(),
    include: true,
    uncertain: r.uncertain,
    note: r.note ?? '',
    dup: false,
    patient_name: r.patient_name ?? '',
    age: r.age != null ? String(r.age) : '',
    sex: r.sex ?? '',
    op_number: r.op_number ?? '',
    phone: r.phone ?? '',
    category: r.category ?? '',
    sporting_event: r.sporting_event ?? '',
    encounter_type: enc,
    body_region: isConditioning(enc) ? '' : r.body_region ?? '',
    injury: isConditioning(enc) ? '' : r.injury ?? '',
    injury_other: r.injury_other ?? '',
    outcome: isConditioning(enc) ? '' : r.outcome ?? '',
    treatments: r.treatments ?? [],
    treatment_other: r.treatment_other ?? '',
    remarks: r.remarks ?? '',
    entry_date: r.entry_date ?? '',
  };
};

export default function ScanPage() {
  const { session, profile, units, loading } = useAuth();
  const router = useRouter();

  const [date, setDate] = useState(todayIST());
  const [unitId, setUnitId] = useState<number | ''>('');
  const [doctor, setDoctor] = useState('');
  const [venue, setVenue] = useState('');
  const [eventName, setEventName] = useState('');
  const [sport, setSport] = useState('');
  const [defaultEnc, setDefaultEnc] = useState<EncounterType>('new_case');

  const [pages, setPages] = useState<Page[]>([]);
  const [rows, setRows] = useState<SRow[]>([]);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);
  const [layoutNotes, setLayoutNotes] = useState<string[]>([]);

  useEffect(() => {
    if (!loading && !session) router.replace('/login');
  }, [loading, session, router]);

  useEffect(() => {
    if (!profile) return;
    let saved: Record<string, string> = {};
    try {
      saved = JSON.parse(localStorage.getItem(SESSION_KEY) || '{}');
    } catch {}
    setUnitId(saved.unitId ? Number(saved.unitId) : profile.unit_id ?? '');
    setDoctor(saved.doctor || profile.full_name || '');
    setVenue(saved.venue || '');
    setEventName(saved.eventName || '');
    setSport(saved.sportingEvent || '');
    if (saved.date === todayIST()) setDate(saved.date);
  }, [profile]);

  async function addPhotos(files: FileList | null) {
    if (!files || !files.length) return;
    setMsg(null);
    const added: Page[] = [];
    for (const f of Array.from(files).slice(0, 6 - pages.length)) {
      try {
        added.push({ name: f.name, dataUrl: await toJpeg(f), status: 'waiting' });
      } catch (e) {
        setMsg({ kind: 'err', text: `${f.name}: ${(e as Error).message}` });
      }
    }
    setPages((p) => [...p, ...added].slice(0, 6));
  }

  async function readPages() {
    if (!unitId) return setMsg({ kind: 'err', text: 'Select the unit first.' });
    setReading(true);
    setMsg(null);
    const token = (await getSupabase().auth.getSession()).data.session?.access_token;
    const collected: SRow[] = [];
    let regDate: string | null = null;
    let truncated = false;
    const notes: string[] = [];
    let pv = '', pe = '', ps = '';
    const next = [...pages];

    for (let i = 0; i < next.length; i++) {
      if (next[i].status === 'done') continue;
      next[i] = { ...next[i], status: 'reading', error: undefined };
      setPages([...next]);
      try {
        const res = await fetch('/api/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ image: next[i].dataUrl }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error || `Failed (${res.status})`);
        (j.rows as CleanRow[]).forEach((r) => collected.push(blankRow(r, defaultEnc)));
        if (j.register_date && !regDate) regDate = j.register_date;
        if (j.truncated) truncated = true;
        if (j.page?.layout_notes) notes.push(`Page ${i + 1}: ${j.page.layout_notes}`);
        if (j.page?.venue && !pv) pv = j.page.venue;
        if (j.page?.event && !pe) pe = j.page.event;
        if (j.page?.sporting_event && !ps) ps = j.page.sporting_event;
        next[i] = { ...next[i], status: 'done', count: j.rows.length };
      } catch (e) {
        next[i] = { ...next[i], status: 'error', error: (e as Error).message };
      }
      setPages([...next]);
    }

    // Flag rows whose OP number was already entered for this unit and date
    let useDate = date;
    if (regDate && regDate <= todayIST() && regDate !== date) {
      useDate = regDate;
      setDate(regDate);
    }
    try {
      const dates = Array.from(new Set(collected.map((r) => r.entry_date || useDate)));
      const { data } = await getSupabase()
        .from('entries')
        .select('op_number, encounter_type, entry_date')
        .eq('unit_id', Number(unitId))
        .in('entry_date', dates)
        .not('op_number', 'is', null);
      const seen = new Set((data ?? []).map((d: { op_number: string; encounter_type: string; entry_date: string }) => `${d.entry_date}|${d.op_number}|${d.encounter_type}`));
      collected.forEach((r) => {
        if (r.op_number && seen.has(`${r.entry_date || useDate}|${r.op_number}|${r.encounter_type}`)) {
          r.dup = true;
          r.include = false;
        }
      });
    } catch {}

    const filled: string[] = [];
    if (pv && !venue.trim()) { setVenue(pv); filled.push('venue'); }
    if (pe && !eventName.trim()) { setEventName(pe); filled.push('event'); }
    if (ps && !sport.trim()) { setSport(ps); filled.push('sporting event'); }
    if (notes.length) setLayoutNotes((n) => [...n, ...notes]);

    setRows((cur) => [...cur, ...collected]);
    const open0: Record<string, boolean> = {};
    collected.forEach((r) => (open0[r.id] = r.uncertain));
    setOpen((o) => ({ ...o, ...open0 }));
    setReading(false);
    const failed = next.filter((p) => p.status === 'error').length;
    setMsg({
      kind: failed || truncated ? 'warn' : 'ok',
      text:
        `${collected.length} rows read. Check every row against the register before saving.` +
        (regDate ? ` The page date (${regDate}) was filled in.` : '') +
        (filled.length ? ` Filled from the page heading: ${filled.join(', ')}.` : '') +
        (failed ? ` ${failed} photo(s) failed; tap "Read photos" to try again.` : '') +
        (truncated ? ' A very long page was cut off; photograph it in two parts.' : ''),
    });
  }

  const update = (id: string, patch: Partial<SRow>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  function changeEnc(r: SRow, enc: EncounterType) {
    if (isConditioning(enc)) update(r.id, { encounter_type: enc, body_region: '', injury: '', injury_other: '', outcome: '' });
    else update(r.id, { encounter_type: enc });
  }

  async function saveAll() {
    setMsg(null);
    const chosen = rows.filter((r) => r.include);
    if (!chosen.length) return setMsg({ kind: 'err', text: 'No rows are ticked.' });
    if (!unitId) return setMsg({ kind: 'err', text: 'Select the unit.' });
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r.include) continue;
      if (r.age && !(Number.isInteger(Number(r.age)) && Number(r.age) >= 3 && Number(r.age) <= 100))
        return setMsg({ kind: 'err', text: `Row ${i + 1}: age should be 3 to 100, or blank.` });
      if (r.phone.trim() && !/^\d{10}$/.test(normalisePhone(r.phone)))
        return setMsg({ kind: 'err', text: `Row ${i + 1}: phone should be 10 digits, or blank.` });
    }
    const dupCount = chosen.filter((r) => r.dup).length;
    if (dupCount && !window.confirm(`${dupCount} ticked row(s) were already entered for this date. Save them again anyway?`)) return;

    setSaving(true);
    const payload = chosen.map((r) => {
      const cond = isConditioning(r.encounter_type);
      const needsText = !cond && (r.injury === 'Others' || r.body_region === 'Others if any');
      return {
        id: r.id,
        entry_date: r.entry_date || date || todayIST(),
        unit_id: Number(unitId),
        doctor: doctor.trim() || null,
        venue: venue.trim() || null,
        event: eventName.trim() || null,
        sporting_event: r.sporting_event.trim() || sport.trim() || null,
        patient_name: r.patient_name.trim() || null,
        age: r.age ? Number(r.age) : null,
        sex: r.sex || null,
        op_number: r.op_number.trim() || null,
        phone: r.phone.trim() ? normalisePhone(r.phone) : null,
        category: r.category || null,
        encounter_type: r.encounter_type,
        body_region: cond ? null : r.body_region || null,
        injury: cond ? null : r.injury || null,
        injury_other: needsText && r.injury_other.trim() ? r.injury_other.trim() : null,
        outcome: cond ? null : r.outcome || null,
        treatments: r.treatments,
        treatment_other: r.treatments.includes(20) && r.treatment_other.trim() ? r.treatment_other.trim() : null,
        remarks: r.remarks.trim() || null,
      };
    });

    const res = await saveEntryRows(payload);
    if (res.error) {
      setSaving(false);
      return setMsg({ kind: 'err', text: `Not saved: ${res.error}. Nothing from the failed batch was kept; fix the problem and try again.` });
    }
    const synced = await pushSyncIds(res.saved);
    const savedSet = new Set([...res.saved, ...payload.filter(() => res.queued > 0).map((p) => p.id)]);
    setRows((rs) => rs.filter((r) => !(r.include && savedSet.has(r.id))));
    setPages([]);
    setLayoutNotes([]);
    setSaving(false);
    setMsg({
      kind: res.queued || !synced ? 'warn' : 'ok',
      text:
        `${res.saved.length} entries saved.` +
        (res.queued ? ` ${res.queued} are waiting on this phone and upload when you are online.` : '') +
        (res.saved.length && !synced ? ' Google Sheet sync is pending and retries automatically.' : ''),
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (loading || !session) return <p>Loading…</p>;
  if (!profile) return <div className="msg err">Your account has no profile yet. Ask the State Coordinator.</div>;

  const ticked = rows.filter((r) => r.include).length;

  return (
    <div>
      {msg && <div className={`msg ${msg.kind}`}>{msg.text}</div>}

      <div className="card">
        <h2>Scan the day’s register</h2>
        <p className="hint" style={{ marginTop: 0 }}>
          Photograph each register page flat and in good light. The app reads the handwriting and shows every row for you to check and correct. Nothing is saved until you press Save.
        </p>
        <div className="grid two">
          <div><label htmlFor="d">Date of the register</label><input id="d" type="date" value={date} max={todayIST()} onChange={(e) => setDate(e.target.value)} /></div>
          <div>
            <label htmlFor="u">Unit</label>
            <select id="u" value={unitId} disabled={profile.role !== 'coordinator'} onChange={(e) => setUnitId(Number(e.target.value))}>
              <option value="">Select unit</option>
              {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </div>
          <div><label htmlFor="dr">Doctor</label><input id="dr" value={doctor} onChange={(e) => setDoctor(e.target.value)} /></div>
          <div><label htmlFor="v">Venue</label><input id="v" value={venue} onChange={(e) => setVenue(e.target.value)} /></div>
          <div><label htmlFor="e">Event (meet / camp)</label><input id="e" value={eventName} onChange={(e) => setEventName(e.target.value)} /></div>
          <div><label htmlFor="s">Sporting event (if not written per row)</label><input id="s" value={sport} onChange={(e) => setSport(e.target.value)} /></div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="de">Rows that do not say what was done count as</label>
            <select id="de" value={defaultEnc} onChange={(e) => setDefaultEnc(e.target.value as EncounterType)}>
              {ENCOUNTERS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </select>
          </div>
        </div>
      </div>

      <div className="card">
        <h2>Photos ({pages.length}/6)</h2>
        <div style={{ display: 'grid', gap: 10 }}>
          <button type="button" className="btn alt" onClick={() => camRef.current?.click()}>📷 Take photo</button>
          <button type="button" className="btn alt" onClick={() => galRef.current?.click()}>🖼️ Choose from gallery / files</button>
        </div>
        <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { addPhotos(e.target.files); e.target.value = ''; }} aria-label="Take a register photo with the camera" />
        <input ref={galRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addPhotos(e.target.files); e.target.value = ''; }} aria-label="Choose register photos from the gallery" />
        <p className="hint">Use “Take photo” for the camera or “Choose from gallery” for saved photos (you can pick several). One photo per page; up to 6 at a time.</p>
        {pages.map((p, i) => (
          <div key={i} className="row" style={{ margin: '8px 0' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.dataUrl} alt={`Page ${i + 1}`} style={{ width: 70, height: 70, objectFit: 'cover', borderRadius: 8, flex: 'none' }} />
            <span style={{ flex: '1 1 150px' }}>
              Page {i + 1}{' '}
              <span className={`badge ${p.status === 'done' ? 'synced' : p.status === 'error' ? 'error' : 'pending'}`}>
                {p.status === 'done' ? `${p.count} rows` : p.status}
              </span>
              {p.error && <><br /><small>{p.error}</small></>}
            </span>
            <button className="btn alt small danger" disabled={reading} onClick={() => setPages((ps) => ps.filter((_, k) => k !== i))}>Remove</button>
          </div>
        ))}
        <button className="btn" style={{ marginTop: 10 }} disabled={reading || !pages.some((p) => p.status !== 'done')} onClick={readPages}>
          {reading ? 'Reading… this takes about 10–30 seconds per page' : 'Read photos'}
        </button>
      </div>

      {layoutNotes.length > 0 && (
        <div className="card">
          <h2>How the register was understood</h2>
          <p className="hint" style={{ marginTop: 0 }}>Registers differ, so the app worked out the columns itself. If this description is wrong for your register, fix the affected rows below.</p>
          {layoutNotes.map((n, k) => <p key={k} style={{ margin: '4px 0' }}>{n}</p>)}
        </div>
      )}

      {rows.length > 0 && (
        <div>
          <div className="card">
            <h2>Check the rows ({ticked} of {rows.length} ticked)</h2>
            <p className="hint" style={{ marginTop: 0 }}>
              Handwriting can be misread, especially names, numbers and phone numbers. Rows marked “check” had unclear writing. Untick a row to skip it.
            </p>
            <div className="row">
              <button className="btn alt small" onClick={() => setRows((rs) => rs.map((r) => ({ ...r, include: true })))}>Tick all</button>
              <button className="btn alt small" onClick={() => setRows((rs) => rs.map((r) => ({ ...r, include: false })))}>Untick all</button>
            </div>
          </div>

          {rows.map((r, i) => {
            const cond = isConditioning(r.encounter_type);
            const injuries = r.body_region ? INJURY_REGIONS[r.body_region] ?? [] : [];
            const needsText = !cond && (r.injury === 'Others' || r.body_region === 'Others if any');
            const isOpen = open[r.id];
            return (
              <div key={r.id} className="card" style={r.uncertain ? { borderColor: '#b45309', borderWidth: 2 } : undefined}>
                <div className="row" style={{ alignItems: 'center' }}>
                  <label className="check" style={{ flex: '1 1 auto', margin: 0 }}>
                    <input type="checkbox" checked={r.include} onChange={(e) => update(r.id, { include: e.target.checked })} />
                    <span>
                      <b>{i + 1}. {r.patient_name || '(no name)'}</b>{' '}
                      <small>{[r.age, r.sex, r.op_number && `OP ${r.op_number}`].filter(Boolean).join(' · ')}</small>
                      {r.uncertain && <span className="badge pending" style={{ marginLeft: 6 }}>check</span>}
                      {r.dup && <span className="badge error" style={{ marginLeft: 6 }}>already entered</span>}
                    </span>
                  </label>
                  <button className="btn alt small" onClick={() => setOpen((o) => ({ ...o, [r.id]: !isOpen }))}>{isOpen ? 'Hide' : 'Edit'}</button>
                </div>
                {r.note && <p className="hint">{r.note}</p>}
                {isOpen && (
                  <div className="grid two" style={{ marginTop: 10 }}>
                    <div><label>Date (blank = register date)</label><input type="date" max={todayIST()} value={r.entry_date} onChange={(e) => update(r.id, { entry_date: e.target.value })} /></div>
                    <div><label>Name</label><input value={r.patient_name} onChange={(e) => update(r.id, { patient_name: e.target.value })} /></div>
                    <div><label>Age</label><input type="number" inputMode="numeric" value={r.age} onChange={(e) => update(r.id, { age: e.target.value })} /></div>
                    <div>
                      <label>Sex</label>
                      <select value={r.sex} onChange={(e) => update(r.id, { sex: e.target.value })}>
                        <option value="">—</option>{SEXES.map((s) => <option key={s}>{s}</option>)}
                      </select>
                    </div>
                    <div>
                      <label>Player level / coach</label>
                      <select value={r.category} onChange={(e) => update(r.id, { category: e.target.value })}>
                        <option value="">—</option>{CATEGORIES.map((s) => <option key={s}>{s}</option>)}
                      </select>
                    </div>
                    <div><label>OP number</label><input value={r.op_number} onChange={(e) => update(r.id, { op_number: e.target.value })} /></div>
                    <div><label>Phone</label><input type="tel" inputMode="tel" value={r.phone} onChange={(e) => update(r.id, { phone: e.target.value })} /></div>
                    <div><label>Sporting event</label><input value={r.sporting_event} onChange={(e) => update(r.id, { sporting_event: e.target.value })} /></div>
                    <div>
                      <label>What was done</label>
                      <select value={r.encounter_type} onChange={(e) => changeEnc(r, e.target.value as EncounterType)}>
                        {ENCOUNTERS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                      </select>
                    </div>
                    {!cond && (
                      <>
                        <div>
                          <label>Body region</label>
                          <select value={r.body_region} onChange={(e) => {
                            const list = INJURY_REGIONS[e.target.value] ?? [];
                            update(r.id, { body_region: e.target.value, injury: list.length === 1 ? list[0] : '', injury_other: '' });
                          }}>
                            <option value="">—</option>{Object.keys(INJURY_REGIONS).map((x) => <option key={x}>{x}</option>)}
                          </select>
                        </div>
                        <div>
                          <label>Type of injury</label>
                          <select value={r.injury} disabled={!r.body_region} onChange={(e) => update(r.id, { injury: e.target.value })}>
                            <option value="">—</option>{injuries.map((x) => <option key={x}>{x}</option>)}
                          </select>
                        </div>
                        {needsText && (
                          <div style={{ gridColumn: '1 / -1' }}>
                            <label>Injury as written</label>
                            <input value={r.injury_other} onChange={(e) => update(r.id, { injury_other: e.target.value })} />
                          </div>
                        )}
                        <div style={{ gridColumn: '1 / -1' }}>
                          <label>Treatment outcome</label>
                          <select value={r.outcome} onChange={(e) => update(r.id, { outcome: e.target.value })}>
                            <option value="">Not decided yet</option>{OUTCOMES.map((x) => <option key={x}>{x}</option>)}
                          </select>
                        </div>
                      </>
                    )}
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label>{cond ? 'Conditioning given' : 'Treatments given'}</label>
                      <div className="checks">
                        {TREATMENTS.map((t, k) => {
                          const code = k + 1;
                          const on = r.treatments.includes(code);
                          return (
                            <label key={code} className={`check ${on ? 'on' : ''}`} style={{ marginBottom: 0 }}>
                              <input type="checkbox" checked={on} onChange={() => update(r.id, {
                                treatments: on ? r.treatments.filter((c) => c !== code) : [...r.treatments, code].sort((a, b) => a - b),
                              })} />
                              <span>{code}. {t}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                    {r.treatments.includes(20) && (
                      <div style={{ gridColumn: '1 / -1' }}>
                        <label>Other treatment (as written)</label>
                        <input value={r.treatment_other} onChange={(e) => update(r.id, { treatment_other: e.target.value })} />
                      </div>
                    )}
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label>Remarks</label>
                      <textarea value={r.remarks} onChange={(e) => update(r.id, { remarks: e.target.value })} />
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          <button className="btn" disabled={saving || ticked === 0} onClick={saveAll}>
            {saving ? 'Saving…' : `Save ${ticked} ticked ${ticked === 1 ? 'entry' : 'entries'}`}
          </button>
        </div>
      )}
    </div>
  );
}
