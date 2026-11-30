'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { getSupabase } from '@/lib/supabase';

export type Profile = {
  id: string;
  full_name: string;
  role: 'unit' | 'coordinator';
  unit_id: number | null;
};
export type Unit = { id: number; name: string };

type Ctx = {
  session: Session | null;
  profile: Profile | null;
  units: Unit[];
  loading: boolean;
  profileError: string;
  signOut: () => Promise<void>;
};

const AuthCtx = createContext<Ctx>({
  session: null,
  profile: null,
  units: [],
  loading: true,
  profileError: '',
  signOut: async () => {},
});

export const useAuth = () => useContext(AuthCtx);

const CACHE_KEY = 'sa_profile_cache_v1';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [units, setUnits] = useState<Unit[]>([]);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState('');

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null);
      setUnits([]);
      setProfileError('');
      try {
        localStorage.removeItem(CACHE_KEY);
      } catch {}
      return;
    }
    const sb = getSupabase();
    try {
      const [p, u] = await Promise.all([
        sb.from('profiles').select('id, full_name, role, unit_id').eq('id', s.user.id).maybeSingle(),
        sb.from('units').select('id, name').eq('active', true).order('name'),
      ]);
      if (p.error) throw new Error(p.error.message);
      setProfile((p.data as Profile) ?? null);
      setUnits((u.data as Unit[]) ?? []);
      setProfileError(p.data ? '' : 'No profile row was found for this login.');
      if (p.data) {
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify({ uid: s.user.id, profile: p.data, units: u.data ?? [] }));
        } catch {}
      }
    } catch (e) {
      // Offline or temporary failure: fall back to the last known profile so entry still works.
      try {
        const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
        if (c && c.uid === s.user.id) {
          setProfile(c.profile);
          setUnits(c.units);
          setProfileError('');
          return;
        }
      } catch {}
      setProfileError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    const sb = getSupabase();
    let alive = true;
    sb.auth.getSession().then(async ({ data }) => {
      if (!alive) return;
      setSession(data.session);
      await loadProfile(data.session);
      if (alive) setLoading(false);
    });
    const { data: sub } = sb.auth.onAuthStateChange((_evt, s) => {
      setSession(s);
      setTimeout(() => loadProfile(s), 0);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signOut = useCallback(async () => {
    await getSupabase().auth.signOut();
  }, []);

  return (
    <AuthCtx.Provider value={{ session, profile, units, loading, profileError, signOut }}>{children}</AuthCtx.Provider>
  );
}
