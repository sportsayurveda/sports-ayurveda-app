import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { buildWorkbook, type ReportEntry } from '@/lib/reportBuilder';

export const runtime = 'nodejs';
export const maxDuration = 60;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// GET /api/report?from=YYYY-MM-DD&to=YYYY-MM-DD&unit=all|<id>&label=NOVEMBER 2026
// Uses the caller's own login, so row-level security decides which entries are included.
export async function GET(req: NextRequest) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return NextResponse.json({ error: 'Server is not configured' }, { status: 500 });

  const sb = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: u, error: ue } = await sb.auth.getUser(token);
  if (ue || !u.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const from = sp.get('from') || '';
  const to = sp.get('to') || '';
  const unit = sp.get('unit') || 'all';
  const label = (sp.get('label') || '').replace(/[^\w\s\-–.()/]/g, '').slice(0, 60);
  if (!DATE.test(from) || !DATE.test(to) || from > to) {
    return NextResponse.json({ error: 'Invalid dates' }, { status: 400 });
  }

  const { data: prof } = await sb.from('profiles').select('role, unit_id').eq('id', u.user.id).maybeSingle();
  if (!prof) return NextResponse.json({ error: 'No profile for this login' }, { status: 403 });
  const coordinator = prof.role === 'coordinator';
  const unitId = coordinator ? (unit === 'all' ? null : Number(unit)) : prof.unit_id;
  if (coordinator && unit !== 'all' && !Number.isInteger(unitId)) {
    return NextResponse.json({ error: 'Invalid unit' }, { status: 400 });
  }

  let unitLabel = 'ALL UNITS (KERALA)';
  if (unitId) {
    const { data: un } = await sb.from('units').select('name').eq('id', unitId).maybeSingle();
    unitLabel = (un?.name ?? 'UNIT').toUpperCase();
  }

  const entries: ReportEntry[] = [];
  for (let start = 0; start < 50000; start += 1000) {
    let q = sb
      .from('entries')
      .select('encounter_type, sex, body_region, injury, outcome, unit_name')
      .is('deleted_at', null)
      .gte('entry_date', from)
      .lte('entry_date', to)
      .order('created_at', { ascending: true })
      .range(start, start + 999);
    if (unitId) q = q.eq('unit_id', unitId);
    const { data, error } = await q;
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    entries.push(...((data ?? []) as ReportEntry[]));
    if (!data || data.length < 1000) break;
  }

  const buf = await buildWorkbook(entries, {
    periodLabel: label || `${from} to ${to}`,
    unitLabel,
    byUnit: !unitId,
  });
  const fileName = `Sports-Ayurveda_${unitLabel.replace(/[^A-Z0-9]+/g, '-')}_${from}_to_${to}.xlsx`;
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Cache-Control': 'no-store',
    },
  });
}
