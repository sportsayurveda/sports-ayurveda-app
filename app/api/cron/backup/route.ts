import { NextRequest, NextResponse } from 'next/server';
import { adminClient } from '@/lib/serverAuth';
import { pushEntries } from '@/lib/syncCore';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Runs once a day (see vercel.json). Resends anything that has not reached the Google Sheet.
// Vercel calls this with "Authorization: Bearer <CRON_SECRET>".
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const admin = adminClient();
  if (!admin) return NextResponse.json({ error: 'Server is not configured' }, { status: 500 });

  let total = 0;
  let lastError: string | undefined;
  for (let i = 0; i < 4; i++) {
    const { data: rows } = await admin
      .from('entries')
      .select('*')
      .neq('sync_status', 'synced')
      .order('created_at', { ascending: true })
      .limit(200);
    if (!rows || rows.length === 0) break;
    const res = await pushEntries(admin, rows);
    total += res.synced;
    if (res.error) {
      lastError = res.error;
      break;
    }
  }
  return NextResponse.json({ synced: total, error: lastError });
}
