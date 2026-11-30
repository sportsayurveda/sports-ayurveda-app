'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { getSupabase } from '@/lib/supabase';

// Opened from the link in the reset email. Supabase signs the person in with a temporary session.
export default function Reset() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const sb = getSupabase();
    sb.auth.getSession().then(({ data }) => {
      if (data.session) setReady(true);
    });
    const { data: sub } = sb.auth.onAuthStateChange((evt, s) => {
      if (evt === 'PASSWORD_RECOVERY' || s) setReady(true);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (pw.length < 8) return setMsg({ kind: 'err', text: 'Use at least 8 characters.' });
    if (pw !== pw2) return setMsg({ kind: 'err', text: 'The two passwords do not match.' });
    setBusy(true);
    const { error } = await getSupabase().auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setMsg({ kind: 'err', text: error.message });
    setMsg({ kind: 'ok', text: 'Password changed. Taking you to the app…' });
    setTimeout(() => router.replace('/entry'), 1200);
  }

  return (
    <div className="center">
      <div className="card">
        <h2>Set a new password</h2>
        {!ready ? (
          <p>Checking your reset link… If this stays here, the link may have expired. Request a new one from the sign-in page.</p>
        ) : (
          <form onSubmit={submit} className="grid">
            <div><label htmlFor="p1">New password</label><input id="p1" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
            <div><label htmlFor="p2">Repeat new password</label><input id="p2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
            {msg && <div className={`msg ${msg.kind}`}>{msg.text}</div>}
            <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
