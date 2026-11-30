# Update Guide – Version 2

Do these steps IN ORDER. Total time: about 30 minutes.

## What is new
- Doctors can edit or delete their own entries for 7 days (every change is kept in an audit trail).
- Treatment outcome (the 8 classifications) on injury visits.
- Excel reports: the two-sheet monthly report, plus quarter, half-year, financial year, calendar year and custom range. The coordinator can download one unit or all of Kerala.
- Dashboard with charts-as-bars and a "last 7 days by unit" view to spot missing entries.
- Works offline: entries are saved on the phone and upload when the signal returns. The app can be installed on the home screen.
- Find a previous participant and fill their details; warning for a repeated OP number; suggestions for venue, event and sport.
- Admin page: add doctors, move them between units, reset passwords, deactivate, add or hide units.
- Change password, and "Forgot password" by email.
- Audit page for the coordinator; deleted entries can be restored.
- Daily automatic retry of any entries that did not reach the Google Sheet.
- Phone numbers are shown only to the State Coordinator.

---

## STEP 1 – Update the database (do this first)

1. Supabase -> SQL Editor -> New query.
2. Open `supabase/migration_v2_all.sql` in Notepad, copy everything, paste, click Run.
3. You should see "Success". It is safe to run twice. Your existing entries are kept.
4. Check it worked - run this and you should see 6 or more rows:
```sql
select tablename, policyname from pg_policies where schemaname = 'public' order by 1;
```

(Fresh install on a new Supabase project instead? Run `supabase/schema.sql` first, then `migration_v2_all.sql`.)

## STEP 2 – Update the Google Sheet script

1. Open your Google Sheet -> Extensions -> Apps Script.
2. Select all the code, delete it, and paste the new `apps-script/Code.gs`.
3. Save. Check that the Script Property `SHARED_SECRET` is still there (Project Settings).
4. Choose the function `setup` and click Run. (It adds three columns at the end: outcome, deleted, updated_at.)
5. Deploy -> Manage deployments -> the pencil icon -> Version: **New version** -> Deploy.
   The web app URL stays the same.

## STEP 3 – Update the code on GitHub

This version has many new files.
1. Unzip `sports-ayurveda-app.zip`.
2. On github.com open your repository -> Add file -> Upload files.
3. Drag the contents of the unzipped folder (app, components, lib, public, supabase, apps-script, package.json, vercel.json ...).
   GitHub allows about 100 files per upload. If it complains, upload in two or three rounds: first `app`, then `components`, `lib`, `public`, then the loose files.
4. Files with the same name are replaced. Commit changes.

## STEP 4 – Add one setting in Vercel

1. Vercel -> your project -> Settings -> Environment Variables.
2. Add `CRON_SECRET` with any long random text (letters and numbers, no spaces). This protects the daily retry job.
3. After the GitHub upload, Vercel redeploys by itself. If you changed only the variable, go to Deployments -> three dots -> Redeploy.

## STEP 5 – Allow the password-reset email link

1. Supabase -> Authentication -> URL Configuration.
2. Site URL: your Vercel address, for example `https://sports-ayurveda-app.vercel.app`
3. Redirect URLs -> Add URL: `https://sports-ayurveda-app.vercel.app/reset` (use your own address).
4. Save.

Note: the free Supabase email sender is limited to a few emails per hour. If a doctor does not receive a reset email, use Admin -> Reset password instead.

## STEP 6 – Test (10 minutes)

1. Sign in as a doctor on a phone. Save a New case with a body region, injury and an outcome. Check Entries shows it and the sheet shows "synced".
2. Edit that entry (Entries -> Edit), change the outcome, save. Check the Google Sheet row updated (same row, not a new one).
3. Delete it. It disappears for the doctor. Sign in as coordinator -> Entries -> tick "Show deleted" -> Restore.
4. Coordinator -> Audit: you should see the edit, delete and restore.
5. Coordinator -> Reports -> pick the month -> Download Excel. Open it: Sheet1 and Sheet2, GRAND TOTAL row, yellow cells for IP / on-field / awareness.
6. Coordinator -> Admin: add a test doctor, then deactivate them.
7. Offline test: on the phone, turn on airplane mode, save an entry (message says it is saved on the phone), turn airplane mode off, wait about 30 seconds: the banner clears and the entry appears.
8. Install: Chrome menu (three dots) -> Add to Home screen / Install app.

Offline use needs the app to have been opened once with internet first.

## Things to know
- Reports count each entry as one visit. IP, on-field and awareness numbers are not collected by the daily form, so those cells in Sheet1 are highlighted yellow for you to type in.
- Injury visits with no outcome yet are shown on a separate line below GRAND TOTAL, so the totals only include visits that have an outcome.
- Only the coordinator can restore a deleted entry or edit after 7 days.
- Hiding phone numbers is done on screen and in downloads: doctors never see them in the app, but they are still stored in the database for the coordinator.
