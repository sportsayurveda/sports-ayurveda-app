'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { getSupabase } from '@/lib/supabase';

export default function AccountPage() {
  const { session, profile, units, loading } = useAuth();
  const router = useRouter();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && !session) router.replace('/login');
  }, [loading, session, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (pw.length < 8) return setMsg({ kind: 'err', text: 'Use at least 8 characters.' });
    if (pw !== pw2) return setMsg({ kind: 'err', text: 'The two passwords do not match.' });
    setBusy(true);
    const { error } = await getSupabase().auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setMsg({ kind: 'err', text: error.message });
    setPw('');
    setPw2('');
    setMsg({ kind: 'ok', text: 'Password changed.' });
  }

  if (loading || !session) return <p>Loading…</p>;
  const unit = units.find((u) => u.id === profile?.unit_id)?.name;

  return (
    <div>
      <div className="card">
        <h2>My account</h2>
        <p><b>{profile?.full_name}</b><br />{session.user.email}<br />{profile?.role === 'coordinator' ? 'State Coordinator' : unit ?? ''}</p>
      </div>
      <div className="card">
        <h2>Change password</h2>
        <form onSubmit={submit} className="grid">
          <div><label htmlFor="p1">New password</label><input id="p1" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          <div><label htmlFor="p2">Repeat new password</label><input id="p2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
          {msg && <div className={`msg ${msg.kind}`}>{msg.text}</div>}
          <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
        </form>
      </div>
    </div>
  );
}
