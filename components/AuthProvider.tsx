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
  signOut: () => Promise<void>;
};

const AuthCtx = createContext<Ctx>({
  session: null,
  profile: null,
  units: [],
  loading: true,
  signOut: async () => {},
});

export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [units, setUnits] = useState<Unit[]>([]);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null);
      setUnits([]);
      return;
    }
    const sb = getSupabase();
    const [p, u] = await Promise.all([
      sb.from('profiles').select('id, full_name, role, unit_id').eq('id', s.user.id).maybeSingle(),
      sb.from('units').select('id, name').eq('active', true).order('name'),
    ]);
    setProfile((p.data as Profile) ?? null);
    setUnits((u.data as Unit[]) ?? []);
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
      // defer to avoid calling supabase inside the auth callback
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

  return <AuthCtx.Provider value={{ session, profile, units, loading, signOut }}>{children}</AuthCtx.Provider>;
}
