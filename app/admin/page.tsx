'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { getSupabase } from '@/lib/supabase';

type U = {
  id: string; email: string; full_name: string; role: string | null; unit_id: number | null;
  has_profile: boolean; active: boolean; last_sign_in_at: string | null;
};
type Un = { id: number; name: string; active: boolean };

async function api(method: string, path: string, body?: unknown) {
  const token = (await getSupabase().auth.getSession()).data.session?.access_token;
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `Request failed (${res.status})`);
  return j;
}

export default function AdminPage() {
  const { session, profile, loading } = useAuth();
  const router = useRouter();
  const [users, setUsers] = useState<U[]>([]);
  const [units, setUnits] = useState<Un[]>([]);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const [fName, setFName] = useState('');
  const [fEmail, setFEmail] = useState('');
  const [fPass, setFPass] = useState('');
  const [fUnit, setFUnit] = useState('');
  const [newUnit, setNewUnit] = useState('');

  useEffect(() => {
    if (!loading && !session) router.replace('/login');
    if (!loading && profile && profile.role !== 'coordinator') router.replace('/entry');
  }, [loading, session, profile, router]);

  const load = useCallback(async () => {
    try {
      const j = await api('GET', '/api/admin/users');
      setUsers(j.users);
      setUnits(j.units);
    } catch (e) {
      setMsg({ kind: 'err', text: (e as Error).message });
    }
  }, []);

  useEffect(() => {
    if (profile?.role === 'coordinator') load();
  }, [profile, load]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ kind: 'ok', text: ok });
      await load();
    } catch (e) {
      setMsg({ kind: 'err', text: (e as Error).message });
    }
    setBusy(false);
  }

  async function addDoctor(e: FormEvent) {
    e.preventDefault();
    await run(() => api('POST', '/api/admin/users', { full_name: fName, email: fEmail, password: fPass, unit_id: fUnit }), `Added ${fName}.`);
    setFName(''); setFEmail(''); setFPass('');
  }

  async function addUnit(e: FormEvent) {
    e.preventDefault();
    await run(() => api('POST', '/api/admin/units', { name: newUnit }), `Unit "${newUnit}" added.`);
    setNewUnit('');
  }

  if (loading || !profile) return <p>Loading…</p>;
  if (profile.role !== 'coordinator') return null;

  const unitName = (id: number | null) => units.find((u) => u.id === id)?.name ?? '';

  return (
    <div>
      {msg && <div className={`msg ${msg.kind}`}>{msg.text}</div>}

      <div className="card">
        <h2>Add a doctor</h2>
        <form onSubmit={addDoctor} className="grid two">
          <div><label htmlFor="fn">Name</label><input id="fn" value={fName} onChange={(e) => setFName(e.target.value)} required /></div>
          <div><label htmlFor="fe">Email</label><input id="fe" type="email" value={fEmail} onChange={(e) => setFEmail(e.target.value)} required /></div>
          <div><label htmlFor="fp">Password (min 8 characters)</label><input id="fp" type="text" value={fPass} onChange={(e) => setFPass(e.target.value)} required minLength={8} autoComplete="off" /></div>
          <div>
            <label htmlFor="fu">Unit</label>
            <select id="fu" value={fUnit} onChange={(e) => setFUnit(e.target.value)} required>
              <option value="">Select unit</option>
              {units.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </div>
          <div style={{ gridColumn: '1 / -1' }}><button className="btn" disabled={busy}>Add doctor</button></div>
        </form>
        <p className="hint">The login works immediately. Give the doctor the email and password privately.</p>
      </div>

      <div className="card">
        <h2>People ({users.length})</h2>
        <div className="scroll">
          <table>
            <thead><tr><th>Name</th><th>Email</th><th>Unit</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>{u.full_name || <span className="tiny">no profile</span>}{u.role === 'coordinator' && <><br /><span className="tiny">Coordinator</span></>}</td>
                  <td>{u.email}</td>
                  <td>
                    {u.role === 'coordinator' ? (
                      <span className="tiny">All units</span>
                    ) : (
                      <select
                        value={u.unit_id ?? ''}
                        disabled={busy || !u.has_profile}
                        onChange={(e) => run(() => api('PATCH', '/api/admin/users', { id: u.id, unit_id: e.target.value }), `Moved ${u.full_name}.`)}
                        style={{ minHeight: 40 }}
                        aria-label={`Unit for ${u.email}`}
                      >
                        <option value="">—</option>
                        {units.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </select>
                    )}
                    <span className="tiny" style={{ display: 'none' }}>{unitName(u.unit_id)}</span>
                  </td>
                  <td><span className={`badge ${u.active ? 'synced' : 'error'}`}>{u.active ? 'active' : 'deactivated'}</span></td>
                  <td>
                    <div className="actions">
                      <button
                        className="btn alt small"
                        disabled={busy}
                        onClick={() => {
                          const p = window.prompt(`New password for ${u.email} (min 8 characters):`);
                          if (p) run(() => api('PATCH', '/api/admin/users', { id: u.id, password: p }), `Password changed for ${u.email}.`);
                        }}
                      >
                        Reset password
                      </button>
                      <button
                        className={`btn alt small ${u.active ? 'danger' : ''}`}
                        disabled={busy}
                        onClick={() => {
                          if (!u.active || window.confirm(`Deactivate ${u.email}? They will no longer be able to sign in. Their entries are kept.`)) {
                            run(() => api('PATCH', '/api/admin/users', { id: u.id, active: !u.active }), u.active ? 'Deactivated.' : 'Activated.');
                          }
                        }}
                      >
                        {u.active ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h2>Units ({units.length})</h2>
        <form onSubmit={addUnit} className="row">
          <input value={newUnit} onChange={(e) => setNewUnit(e.target.value)} placeholder="New unit name" required style={{ flex: '2 1 200px' }} />
          <button className="btn small" disabled={busy}>Add unit</button>
        </form>
        <div className="scroll" style={{ marginTop: 10 }}>
          <table>
            <thead><tr><th>Unit</th><th>Shown in dropdowns</th></tr></thead>
            <tbody>
              {units.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td>
                  <td>
                    <button className="btn alt small" disabled={busy} onClick={() => run(() => api('PATCH', '/api/admin/units', { id: u.id, active: !u.active }), 'Updated.')}>
                      {u.active ? 'Yes – click to hide' : 'Hidden – click to show'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">Hiding a unit keeps all of its entries; it only removes the unit from dropdowns.</p>
      </div>
    </div>
  );
}
