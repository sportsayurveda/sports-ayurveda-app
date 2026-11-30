import { NextRequest, NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function adminClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !service) return null;
  return createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function bearer(req: NextRequest) {
  return (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
}

export type Caller = {
  userId: string;
  role: 'unit' | 'coordinator';
  unitId: number | null;
  admin: SupabaseClient;
};

// Verifies the signed-in user and loads their role. Used by every server route.
export async function getCaller(req: NextRequest): Promise<{ caller: Caller } | { error: NextResponse }> {
  const token = bearer(req);
  if (!token) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const admin = adminClient();
  if (!admin) return { error: NextResponse.json({ error: 'Server is not configured' }, { status: 500 }) };
  const { data: u, error: ue } = await admin.auth.getUser(token);
  if (ue || !u.user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const { data: p } = await admin.from('profiles').select('role, unit_id').eq('id', u.user.id).maybeSingle();
  if (!p) return { error: NextResponse.json({ error: 'No profile for this login' }, { status: 403 }) };
  return { caller: { userId: u.user.id, role: p.role, unitId: p.unit_id, admin } };
}

export async function requireCoordinator(req: NextRequest) {
  const r = await getCaller(req);
  if ('error' in r) return r;
  if (r.caller.role !== 'coordinator') {
    return { error: NextResponse.json({ error: 'Coordinator only' }, { status: 403 }) };
  }
  return r;
}
