# Kerala Sports Ayurveda – Daily Data Collection

Next.js (Vercel) + Supabase (database, login, row-level security) + Google Sheet via Apps Script.

## What it records
One entry per participant per visit:
unit, doctor, venue, date, event, sporting event, name, age, sex, OP number, phone,
player level (State / National / International player, or Coach), encounter type, injury, treatments.

**Encounter types:** New case, Follow-up, Pre-event conditioning, Post-event conditioning.
- New case / Follow-up: body region + type of injury (dropdowns from the injury-wise sheet taxonomy), and the treatments given.
- Pre/Post-event conditioning: injury fields are hidden. An optional "Conditioning given" checklist shows the same 20 options.
  "Tick suggested" fills the pre-event set (Abhyanga, Stretching / mobility, Taping / bandaging, Advice / counselling)
  or the post-event set (Abhyanga, Swedana, Stretching / mobility, Hydration / ORS, Cold application). Nothing is ticked automatically.

The 20 options live in `lib/constants.ts` (code = position in the list). Change the labels or suggested sets there.

## Setup

### 1. Supabase
1. Create a project. SQL Editor → paste `supabase/schema.sql` → Run.
2. Authentication → Users → add one user (email + password) per doctor, plus the coordinator.
3. Link each user to a unit with the `insert into public.profiles ...` examples at the bottom of `schema.sql`.
   Units are seeded as the 14 districts; rename or add units in the `units` table.
4. Project Settings → API: copy the URL, anon key and service-role key.

### 2. Google Sheet
1. Create a Google Sheet → Extensions → Apps Script → paste `apps-script/Code.gs`.
2. Project Settings → Script properties → add `SHARED_SECRET` (long random string).
3. Run `setup` once (authorise). It creates the `Entries` tab and a `Summary` tab.
4. Deploy → New deployment → Web app → Execute as **Me**, access **Anyone** → copy the `/exec` URL.
   (The URL alone does nothing: every request must carry the secret.)

### 3. Vercel
1. Push this folder to GitHub, import it in Vercel.
2. Add environment variables from `.env.example`:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
   `APPS_SCRIPT_URL`, `APPS_SCRIPT_SECRET` (same string as `SHARED_SECRET`).
3. Deploy.

Local run: `npm install`, copy `.env.example` to `.env.local`, `npm run dev`.

## How saving works
1. The entry is saved in Supabase first (this is the master copy).
2. The server then pushes it to the Google Sheet. If that fails the entry is kept and marked `pending`/`error`;
   **Retry sync** on the Entries page resends it. The sheet upserts by id, so no duplicates.

## Access rules (enforced by Supabase RLS, not just hidden in the UI)
- Unit users see and add entries for their own unit only.
- The coordinator sees all units and is the only one who can correct or delete entries.
- The service-role key and Apps Script secret are used only in `app/api/sync/route.ts` (server side).

## Notes
- The sheet holds names and phone numbers. Keep its sharing restricted to the coordinator.
- Not included in this version: editing/deleting by doctors, offline entry, the monthly two-sheet Excel report and statewide dashboards
  from the longer specification. The data model supports them (encounter type, region, injury, date, unit are all columns).
