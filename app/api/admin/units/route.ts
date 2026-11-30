import { NextRequest, NextResponse } from 'next/server';
import { requireCoordinator } from '@/lib/serverAuth';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const r = await requireCoordinator(req);
  if ('error' in r) return r.error;
  const b = await req.json().catch(() => ({}));
  const name = String(b.name || '').trim();
  if (!name) return NextResponse.json({ error: 'Enter a unit name.' }, { status: 400 });
  const { error } = await r.caller.admin.from('units').insert({ name });
  if (error) {
    return NextResponse.json(
      { error: /duplicate/i.test(error.message) ? 'A unit with this name already exists.' : error.message },
      { status: 400 }
    );
  }
  return NextResponse.json({ ok: true });
}

// Rename a unit or hide / show it in the dropdowns (existing entries are kept).
export async function PATCH(req: NextRequest) {
  const r = await requireCoordinator(req);
  if ('error' in r) return r.error;
  const b = await req.json().catch(() => ({}));
  const id = Number(b.id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: 'Invalid unit' }, { status: 400 });
  const upd: Record<string, unknown> = {};
  if (b.active !== undefined) upd.active = !!b.active;
  if (b.name !== undefined && String(b.name).trim()) upd.name = String(b.name).trim();
  if (!Object.keys(upd).length) return NextResponse.json({ error: 'Nothing to change' }, { status: 400 });
  const { error } = await r.caller.admin.from('units').update(upd).eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
