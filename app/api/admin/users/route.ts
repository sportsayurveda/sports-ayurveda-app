import { NextRequest, NextResponse } from 'next/server';
import { requireCoordinator } from '@/lib/serverAuth';

export const runtime = 'nodejs';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// List every login with its profile (coordinator only).
export async function GET(req: NextRequest) {
  const r = await requireCoordinator(req);
  if ('error' in r) return r.error;
  const { admin } = r.caller;

  const [users, profiles, units] = await Promise.all([
    admin.auth.admin.listUsers({ perPage: 1000 }),
    admin.from('profiles').select('id, full_name, role, unit_id'),
    admin.from('units').select('id, name, active').order('name'),
  ]);
  if (users.error) return NextResponse.json({ error: users.error.message }, { status: 500 });

  const pmap = new Map((profiles.data ?? []).map((p) => [p.id, p]));
  const list = users.data.users.map((u) => {
    const p = pmap.get(u.id);
    const bannedUntil = (u as { banned_until?: string | null }).banned_until;
    return {
      id: u.id,
      email: u.email ?? '',
      full_name: p?.full_name ?? '',
      role: p?.role ?? null,
      unit_id: p?.unit_id ?? null,
      has_profile: !!p,
      active: !(bannedUntil && new Date(bannedUntil) > new Date()),
      last_sign_in_at: u.last_sign_in_at ?? null,
    };
  });
  list.sort((a, b) => a.email.localeCompare(b.email));
  return NextResponse.json({ users: list, units: units.data ?? [] });
}

// Create a doctor login and link it to a unit.
export async function POST(req: NextRequest) {
  const r = await requireCoordinator(req);
  if ('error' in r) return r.error;
  const { admin } = r.caller;
  const b = await req.json().catch(() => ({}));

  const email = String(b.email || '').trim().toLowerCase();
  const password = String(b.password || '');
  const fullName = String(b.full_name || '').trim();
  const unitId = Number(b.unit_id);
  if (!EMAIL.test(email)) return NextResponse.json({ error: 'Enter a valid email.' }, { status: 400 });
  if (password.length < 8) return NextResponse.json({ error: 'Password must be at least 8 characters.' }, { status: 400 });
  if (!fullName) return NextResponse.json({ error: 'Enter the doctor’s name.' }, { status: 400 });
  if (!Number.isInteger(unitId)) return NextResponse.json({ error: 'Choose a unit.' }, { status: 400 });

  const { data: un } = await admin.from('units').select('id').eq('id', unitId).maybeSingle();
  if (!un) return NextResponse.json({ error: 'Unit not found.' }, { status: 400 });

  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) {
    return NextResponse.json({ error: created.error?.message || 'Could not create login' }, { status: 400 });
  }
  const { error: pe } = await admin
    .from('profiles')
    .insert({ id: created.data.user.id, full_name: fullName, role: 'unit', unit_id: unitId });
  if (pe) {
    await admin.auth.admin.deleteUser(created.data.user.id); // do not leave a login without a profile
    return NextResponse.json({ error: pe.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true, id: created.data.user.id });
}

// Change name / unit, reset password, activate or deactivate.
export async function PATCH(req: NextRequest) {
  const r = await requireCoordinator(req);
  if ('error' in r) return r.error;
  const { admin, userId } = r.caller;
  const b = await req.json().catch(() => ({}));
  const id = String(b.id || '');
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

  if (b.password !== undefined) {
    if (String(b.password).length < 8) {
      return NextResponse.json({ error: 'Password must be at least 8 characters.' }, { status: 400 });
    }
    const { error } = await admin.auth.admin.updateUserById(id, { password: String(b.password) });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (b.active !== undefined) {
    if (id === userId && !b.active) {
      return NextResponse.json({ error: 'You cannot deactivate your own login.' }, { status: 400 });
    }
    const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: b.active ? 'none' : '876000h' });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const upd: Record<string, unknown> = {};
  if (b.full_name !== undefined) upd.full_name = String(b.full_name).trim();
  if (b.unit_id !== undefined) {
    const unitId = Number(b.unit_id);
    if (!Number.isInteger(unitId)) return NextResponse.json({ error: 'Invalid unit' }, { status: 400 });
    upd.unit_id = unitId;
  }
  if (Object.keys(upd).length) {
    const { error } = await admin.from('profiles').update(upd).eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
