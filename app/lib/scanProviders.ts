import { EXTRACT_TOOL, buildSystemPrompt, jsonShapeText, type ScanMode } from './scanSchema';

export type PageInfo = { register_date: string | null; venue?: string; event?: string; sporting_event?: string; layout_notes?: string };
export type RawRead = { rows: unknown[]; register_date: string | null; truncated: boolean; page: PageInfo };

const t = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : undefined);
const pageInfo = (o: Record<string, unknown> | null | undefined): PageInfo => ({
  register_date: typeof o?.register_date === 'string' ? o.register_date : null,
  venue: t(o?.venue),
  event: t(o?.event),
  sporting_event: t(o?.sporting_event),
  layout_notes: t(o?.layout_notes),
});

export class ScanError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type FetchLike = typeof fetch;
const left = (deadline: number) => Math.max(1000, deadline - Date.now() - 2000);

// ---------------- Gemini (free tier available) ----------------
// Tries each model in turn: a missing model (404) or a used-up free quota (429 / 503) moves on to the next one.
// For each model it first asks for schema-checked JSON, then falls back to plain JSON if Google rejects that field.
type Img = { mime: string; data: string };

export async function readWithGemini(
  image: Img | Img[],
  apiKey: string,
  models: string[],
  deadline: number,
  today: string,
  f: FetchLike = fetch,
  mode: ScanMode = 'register'
): Promise<RawRead> {
  const system = `${buildSystemPrompt(today, mode)}\n\n${jsonShapeText()}`;
  const body = (generationConfig: Record<string, unknown>) =>
    JSON.stringify({
      system_instruction: { parts: [{ text: system }] },
      contents: [
        {
          role: 'user',
          parts: [
            ...([] as Img[]).concat(image).map((im) => ({ inline_data: { mime_type: im.mime, data: im.data } })),
            { text: mode === 'card' ? 'Read this OP card and reply with the JSON object containing one row.' : 'Transcribe every row of this register page and reply with the JSON object.' },
          ],
        },
      ],
      generationConfig: { temperature: 0, maxOutputTokens: 8192, ...generationConfig },
    });

  const variants: Record<string, unknown>[] = [
    { responseFormat: { text: { mimeType: 'application/json', schema: EXTRACT_TOOL.input_schema } } },
    { responseMimeType: 'application/json' },
    {},
  ];

  let lastStatus = 502;
  let lastMsg = 'The reading service did not answer.';

  for (const model of models) {
    for (let v = 0; v < variants.length; v++) {
      if (deadline - Date.now() < 4000) throw new ScanError(504, 'Reading took too long. Try again with one page.');
      let res: Response;
      try {
        res = await f(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: body(variants[v]),
          signal: AbortSignal.timeout(left(deadline)),
        });
      } catch (e) {
        throw new ScanError(502, 'Could not reach the reading service: ' + (e as Error).message);
      }
      const text = await res.text();
      if (res.ok) return parseGemini(text);

      let detail = text.slice(0, 200);
      try {
        detail = JSON.parse(text).error?.message ?? detail;
      } catch {}
      lastStatus = res.status;
      lastMsg = `Reading service error (${res.status}): ${detail}`;

      if (res.status === 400 && v < variants.length - 1 && !/API key/i.test(detail)) continue; // try the simpler request format
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        const keyProblem = /API key|permission|denied|not valid|unauthor/i.test(detail);
        throw new ScanError(502, keyProblem ? `The Gemini key was not accepted. Check GEMINI_API_KEY in Vercel. (${detail})` : lastMsg);
      }
      break; // 404 / 429 / 5xx: try the next model
    }
  }
  if (lastStatus === 429) {
    throw new ScanError(429, 'The free reading limit has been reached for now. Wait a minute and tap "Read photos" again; if it keeps happening, try again tomorrow.');
  }
  throw new ScanError(502, lastMsg);
}

function parseGemini(text: string): RawRead {
  let data: { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[]; promptFeedback?: { blockReason?: string } };
  try {
    data = JSON.parse(text);
  } catch {
    throw new ScanError(502, 'Unexpected reply from the reading service.');
  }
  const cand = data.candidates?.[0];
  if (!cand) throw new ScanError(502, `The page could not be read${data.promptFeedback?.blockReason ? ` (${data.promptFeedback.blockReason})` : ''}.`);
  const raw = (cand.content?.parts ?? []).map((p) => p.text ?? '').join('').trim();
  const truncated = cand.finishReason === 'MAX_TOKENS';
  const parsed = parseJsonLoose(raw);
  if (!parsed) {
    throw new ScanError(502, truncated ? 'The page was too long to read in one go. Photograph it in two parts.' : 'The reply could not be understood. Try again.');
  }
  const rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed.rows) ? parsed.rows : [];
  const page = pageInfo(Array.isArray(parsed) ? null : (parsed as Record<string, unknown>));
  return { rows, register_date: page.register_date, truncated, page };
}

// Accepts clean JSON, JSON inside a code fence, or JSON cut off mid-way (keeps the complete rows).
export function parseJsonLoose(raw: string): { rows?: unknown[]; register_date?: unknown } | unknown[] | null {
  let s = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(s);
  } catch {}
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(s.slice(start, end + 1));
    } catch {}
  }
  // cut-off output: salvage every complete row object
  const rowsAt = s.indexOf('"rows"');
  if (rowsAt >= 0) {
    const arrStart = s.indexOf('[', rowsAt);
    if (arrStart >= 0) {
      const rows: unknown[] = [];
      let depth = 0, from = -1, inStr = false, esc = false;
      for (let i = arrStart + 1; i < s.length; i++) {
        const ch = s[i];
        if (inStr) {
          if (esc) esc = false;
          else if (ch === '\\') esc = true;
          else if (ch === '"') inStr = false;
          continue;
        }
        if (ch === '"') inStr = true;
        else if (ch === '{') {
          if (depth === 0) from = i;
          depth++;
        } else if (ch === '}') {
          depth--;
          if (depth === 0 && from >= 0) {
            try {
              rows.push(JSON.parse(s.slice(from, i + 1)));
            } catch {}
            from = -1;
          }
        }
      }
      if (rows.length) return { rows };
    }
  }
  return null;
}

// ---------------- Claude (paid) ----------------
export async function readWithClaude(
  image: Img | Img[],
  apiKey: string,
  model: string,
  deadline: number,
  today: string,
  f: FetchLike = fetch,
  mode: ScanMode = 'register'
): Promise<RawRead> {
  let res: Response;
  try {
    res = await f('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model,
        max_tokens: 8000,
        system: buildSystemPrompt(today, mode),
        tools: [EXTRACT_TOOL],
        tool_choice: { type: 'tool', name: EXTRACT_TOOL.name },
        messages: [
          {
            role: 'user',
            content: [
              ...([] as Img[]).concat(image).map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.mime, data: im.data } })),
              { type: 'text', text: mode === 'card' ? 'Read this OP card by calling record_register_rows with one row.' : 'Transcribe every row of this register page by calling record_register_rows.' },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(left(deadline)),
    });
  } catch (e) {
    throw new ScanError(502, 'Could not reach the reading service: ' + (e as Error).message);
  }
  const text = await res.text();
  if (!res.ok) {
    let detail = text.slice(0, 200);
    try {
      detail = JSON.parse(text).error?.message ?? detail;
    } catch {}
    throw new ScanError(502, `Reading service error (${res.status}): ${detail}`);
  }
  let data: { content?: { type: string; input?: Record<string, unknown> }[]; stop_reason?: string };
  try {
    data = JSON.parse(text);
  } catch {
    throw new ScanError(502, 'Unexpected reply from the reading service.');
  }
  const block = data.content?.find((c) => c.type === 'tool_use');
  const page = pageInfo(block?.input);
  return {
    rows: Array.isArray(block?.input?.rows) ? (block!.input!.rows as unknown[]) : [],
    register_date: page.register_date,
    truncated: data.stop_reason === 'max_tokens',
    page,
  };
}
