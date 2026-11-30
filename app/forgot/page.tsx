'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { getSupabase } from '@/lib/supabase';

export default function Forgot() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error } = await getSupabase().auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset`,
    });
    setBusy(false);
    if (error) setError(error.message);
    else setDone(true);
  }

  return (
    <div className="center">
      <div className="card">
        <h2>Forgot password</h2>
        {done ? (
          <div className="msg ok">
            If this email has an account, a reset link has been sent. Check your inbox and spam folder. If nothing arrives, ask the State Coordinator to reset your password.
          </div>
        ) : (
          <form onSubmit={submit} className="grid">
            <div>
              <label htmlFor="email">Your email</label>
              <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            {error && <div className="msg err">{error}</div>}
            <button className="btn" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
          </form>
        )}
        <p className="hint"><Link href="/login">Back to sign in</Link></p>
      </div>
    </div>
  );
}
