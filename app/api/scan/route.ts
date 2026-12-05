import { NextRequest, NextResponse } from 'next/server';
import { getCaller } from '@/lib/serverAuth';
import { sanitizeRow } from '@/lib/scanSchema';
import { ScanError, readWithClaude, readWithGemini, type RawRead } from '@/lib/scanProviders';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_BASE64_CHARS = 4_000_000; // about 3 MB of image
const MAX_ROWS = 60;

// Reads one photographed register page and returns cleaned rows for the person to review.
// Nothing is saved here and the photo is not stored by this app.
//
// Reader choice (Vercel environment variables):
//   GEMINI_API_KEY    -> Google Gemini (has a free tier). Used first when present.
//   ANTHROPIC_API_KEY -> Claude (paid). Used when there is no Gemini key, or when SCAN_PROVIDER=anthropic.
//   SCAN_PROVIDER     -> optional: "gemini" or "anthropic" to force one.
//   SCAN_MODEL        -> optional: model name to use first.
export async function POST(req: NextRequest) {
  const r = await getCaller(req);
  if ('error' in r) return r.error;

  const gemini = process.env.GEMINI_API_KEY;
  const claude = process.env.ANTHROPIC_API_KEY;
  const forced = (process.env.SCAN_PROVIDER || '').toLowerCase();
  const provider = forced === 'anthropic' ? (claude ? 'anthropic' : null) : forced === 'gemini' ? (gemini ? 'gemini' : null) : gemini ? 'gemini' : claude ? 'anthropic' : null;
  if (!provider) {
    return NextResponse.json(
      { error: 'Register scanning is not set up yet: add GEMINI_API_KEY (free) in Vercel, then redeploy.' },
      { status: 503 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const image = typeof body.image === 'string' ? body.image : '';
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(image);
  if (!m) return NextResponse.json({ error: 'Send the photo as a JPEG, PNG or WebP image.' }, { status: 400 });
  if (m[2].length > MAX_BASE64_CHARS) return NextResponse.json({ error: 'The photo is too large.' }, { status: 413 });

  const deadline = Date.now() + 55000;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  let out: RawRead;
  try {
    out =
      provider === 'gemini'
        ? await readWithGemini(
            { mime: m[1], data: m[2] },
            gemini!,
            Array.from(new Set([process.env.SCAN_MODEL || 'gemini-3.8-flash', 'gemini-3.5-flash-lite'])),
            deadline,
            today
          )
        : await readWithClaude({ mime: m[1], data: m[2] }, claude!, process.env.SCAN_MODEL || 'claude-sonnet-5-5', deadline, today);
  } catch (e) {
    if (e instanceof ScanError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }

  const rows = out.rows
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .slice(0, MAX_ROWS)
    .map((x) => sanitizeRow(x, today));
  const rd = out.register_date;
  const validDate = typeof rd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rd) && rd <= today ? rd : null;
  return NextResponse.json({
    rows,
    register_date: validDate,
    page: { venue: out.page.venue, event: out.page.event, sporting_event: out.page.sporting_event, layout_notes: out.page.layout_notes },
    truncated: out.truncated,
  });
}
