-- ============================================================
-- Kerala Sports Ayurveda - UPDATE v2 (run ONCE; safe to run again)
-- Supabase > SQL Editor > New query > paste all > Run
--
-- Adds: optional fields, new player levels, treatment outcome,
-- doctor edit / soft delete (7-day window), audit log, permissions.
-- Existing entries are kept.
-- ============================================================

-- 1. Every entry field optional --------------------------------
alter table public.entries alter column doctor drop not null;
alter table public.entries alter column venue drop not null;
alter table public.entries alter column event drop not null;
alter table public.entries alter column sporting_event drop not null;
alter table public.entries alter column patient_name drop not null;
alter table public.entries alter column age drop not null;
alter table public.entries alter column sex drop not null;
alter table public.entries alter column op_number drop not null;
alter table public.entries alter column phone drop not null;
alter table public.entries alter column category drop not null;

-- 2. Player levels: State / National / International / College / School / Other / Coach
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.entries'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%category%'
  loop
    execute format('alter table public.entries drop constraint %I', c);
  end loop;
end $$;

alter table public.entries add constraint entries_category_check
  check (category in ('State player', 'National player', 'International player', 'College', 'School', 'Other', 'Coach'));

-- 3. Injury fields optional for injury visits; must be empty for conditioning
alter table public.entries drop constraint if exists injury_fields_match_encounter;
alter table public.entries add constraint injury_fields_match_encounter check (
  encounter_type in ('new_case', 'follow_up')
  or (encounter_type in ('pre_event', 'post_event') and body_region is null and injury is null and injury_other is null)
);

-- 4. New columns: outcome, edit and soft-delete tracking -------
alter table public.entries add column if not exists outcome text;
alter table public.entries add column if not exists updated_at timestamptz;
alter table public.entries add column if not exists updated_by uuid;
alter table public.entries add column if not exists deleted_at timestamptz;
alter table public.entries add column if not exists deleted_by uuid;

-- The eight outcome classifications (exact wording of the reporting template)
alter table public.entries drop constraint if exists entries_outcome_check;
alter table public.entries add constraint entries_outcome_check check (
  outcome is null or outcome in (
    'CURED',
    'PARTIALLY RESPONDED - TREATMENT COMPLETED',
    'PARTIALLY RESPONDED - TREATMENT COMPLETED; REHABILITATION/FOLLOW-UP REQUIRED',
    'PARTIALLY RESPONDED - TREATMENT NOT COMPLETED DUE TO PERSONAL REASONS',
    'NOT AT ALL RESPONDED - TREATMENT COMPLETED',
    'NOT AT ALL RESPONDED - TREATMENT COMPLETED; REHABILITATION/FOLLO-UP REQUIRED',
    'NOT AT ALL RESPONDED - TREATMENT NOT COMPLETED DUE TO PERSONAL REASONS',
    'REFERRED TO KISAR'
  )
);

create index if not exists entries_deleted_idx on public.entries (deleted_at);
create index if not exists entries_op_idx on public.entries (op_number);

-- 5. Audit log ---------------------------------------------------
create table if not exists public.audit_log (
  id bigserial primary key,
  entry_id uuid,
  action text not null,
  changed_by uuid,
  changed_at timestamptz not null default now(),
  old_data jsonb,
  new_data jsonb
);
create index if not exists audit_log_time_idx on public.audit_log (changed_at desc);
alter table public.audit_log enable row level security;
drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select to authenticated using (public.is_coordinator());

create or replace function public.entries_before_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Edits made by a signed-in user: stamp them, protect identity columns, and queue a re-sync.
  -- Updates made by the server (sync status only) have no auth.uid() and are left alone.
  if auth.uid() is not null then
    new.id := old.id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.updated_at := now();
    new.updated_by := auth.uid();
    select name into new.unit_name from public.units where id = new.unit_id;
    if new.deleted_at is distinct from old.deleted_at then
      new.deleted_by := case when new.deleted_at is null then null else auth.uid() end;
    end if;
    new.sync_status := 'pending';
    new.sync_error := null;
    new.synced_at := null;
  end if;
  return new;
end $$;

drop trigger if exists entries_before_update on public.entries;
create trigger entries_before_update before update on public.entries
  for each row execute function public.entries_before_update();

create or replace function public.entries_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  skip text[] := array['sync_status', 'synced_at', 'sync_error', 'updated_at', 'updated_by'];
  act text;
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (entry_id, action, changed_by, new_data)
    values (new.id, 'insert', auth.uid(), to_jsonb(new));
    return new;
  elsif tg_op = 'UPDATE' then
    if (to_jsonb(new) - skip) = (to_jsonb(old) - skip) then
      return new; -- only sync bookkeeping changed
    end if;
    act := case
      when new.deleted_at is not null and old.deleted_at is null then 'delete'
      when new.deleted_at is null and old.deleted_at is not null then 'restore'
      else 'update' end;
    insert into public.audit_log (entry_id, action, changed_by, old_data, new_data)
    values (new.id, act, auth.uid(), to_jsonb(old), to_jsonb(new));
    return new;
  else
    insert into public.audit_log (entry_id, action, changed_by, old_data)
    values (old.id, 'hard_delete', auth.uid(), to_jsonb(old));
    return old;
  end if;
end $$;

drop trigger if exists entries_audit on public.entries;
create trigger entries_audit after insert or update or delete on public.entries
  for each row execute function public.entries_audit();

-- 6. Access rules ------------------------------------------------
-- Read: coordinator sees everything (including deleted); unit users see their unit's live entries.
drop policy if exists entries_read on public.entries;
create policy entries_read on public.entries for select to authenticated
  using (
    public.is_coordinator()
    or (deleted_at is null and (created_by = auth.uid() or unit_id = public.my_unit()))
  );

-- Edit / soft-delete: coordinator any time; unit doctors for their unit within 7 days of creation.
drop policy if exists entries_update on public.entries;
create policy entries_update on public.entries for update to authenticated
  using (
    public.is_coordinator()
    or (unit_id = public.my_unit() and deleted_at is null and created_at > now() - interval '7 days')
  )
  with check (public.is_coordinator() or unit_id = public.my_unit());

-- Permanent delete stays coordinator-only (the app uses soft delete).
drop policy if exists entries_delete on public.entries;
create policy entries_delete on public.entries for delete to authenticated
  using (public.is_coordinator());

-- 7. Table permissions (needed on newer Supabase projects) -------
grant usage on schema public to anon, authenticated;
grant select on public.units to authenticated;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.entries to authenticated;
grant select on public.audit_log to authenticated;
grant execute on function public.is_coordinator() to authenticated;
grant execute on function public.my_unit() to authenticated;
