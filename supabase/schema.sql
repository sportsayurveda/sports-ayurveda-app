-- Kerala Sports Ayurveda - daily data collection
-- Run once in Supabase: SQL Editor > New query > paste > Run.

create table if not exists public.units (
  id serial primary key,
  name text not null unique,
  active boolean not null default true
);

-- Placeholder units (one per district). Rename / add / deactivate as needed.
insert into public.units (name) values
  ('Thiruvananthapuram'), ('Kollam'), ('Pathanamthitta'), ('Alappuzha'), ('Kottayam'),
  ('Idukki'), ('Ernakulam'), ('Thrissur'), ('Palakkad'), ('Malappuram'),
  ('Kozhikode'), ('Wayanad'), ('Kannur'), ('Kasaragod')
on conflict (name) do nothing;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role text not null default 'unit' check (role in ('unit', 'coordinator')),
  unit_id int references public.units(id)
);

-- Helper functions (security definer so RLS policies do not recurse)
create or replace function public.is_coordinator() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'coordinator');
$$;

create or replace function public.my_unit() returns int
language sql stable security definer set search_path = public as $$
  select unit_id from public.profiles where id = auth.uid();
$$;

create table if not exists public.entries (
  id uuid primary key,
  entry_date date not null,
  unit_id int not null references public.units(id),
  unit_name text not null default '',
  doctor text not null,
  venue text not null,
  event text not null,
  sporting_event text not null,
  patient_name text not null,
  age smallint not null check (age between 3 and 100),
  sex text not null check (sex in ('Male', 'Female', 'Other')),
  op_number text not null,
  phone text not null check (phone ~ '^[0-9]{10}$'),
  category text not null check (category in ('State player', 'National player', 'International player', 'Coach')),
  -- pre_event / post_event conditioning are encounter types, alongside new_case and follow_up
  encounter_type text not null check (encounter_type in ('new_case', 'follow_up', 'pre_event', 'post_event')),
  body_region text,
  injury text,
  injury_other text,
  -- codes 1..20 from the shared treatment list (see lib/constants.ts). Optional for conditioning.
  treatments smallint[] not null default '{}'
    check (treatments <@ '{1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20}'::smallint[]),
  treatment_other text,
  remarks text,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  sync_status text not null default 'pending' check (sync_status in ('pending', 'synced', 'error')),
  synced_at timestamptz,
  sync_error text,
  -- injury fields are required for injury visits and must be empty for conditioning
  constraint injury_fields_match_encounter check (
    (encounter_type in ('new_case', 'follow_up') and body_region is not null and injury is not null)
    or
    (encounter_type in ('pre_event', 'post_event') and body_region is null and injury is null and injury_other is null)
  )
);

create index if not exists entries_date_idx on public.entries (entry_date);
create index if not exists entries_unit_date_idx on public.entries (unit_id, entry_date);

-- Fill unit_name from the unit and force created_by to the signed-in user.
create or replace function public.entries_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select name into new.unit_name from public.units where id = new.unit_id;
  if auth.uid() is not null then new.created_by := auth.uid(); end if;
  new.sync_status := 'pending';
  new.synced_at := null;
  new.sync_error := null;
  return new;
end $$;

drop trigger if exists entries_before_insert on public.entries;
create trigger entries_before_insert before insert on public.entries
  for each row execute function public.entries_before_insert();

-- Row level security
alter table public.units enable row level security;
alter table public.profiles enable row level security;
alter table public.entries enable row level security;

drop policy if exists units_read on public.units;
create policy units_read on public.units for select to authenticated using (true);

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_coordinator());

drop policy if exists entries_read on public.entries;
create policy entries_read on public.entries for select to authenticated
  using (created_by = auth.uid() or unit_id = public.my_unit() or public.is_coordinator());

-- Unit users can only add entries for their own unit; the coordinator can add for any unit.
drop policy if exists entries_insert on public.entries;
create policy entries_insert on public.entries for insert to authenticated
  with check (created_by = auth.uid() and (unit_id = public.my_unit() or public.is_coordinator()));

-- Only the coordinator can correct or remove entries (sync columns are written by the server with the service role).
drop policy if exists entries_update on public.entries;
create policy entries_update on public.entries for update to authenticated
  using (public.is_coordinator()) with check (public.is_coordinator());

drop policy if exists entries_delete on public.entries;
create policy entries_delete on public.entries for delete to authenticated
  using (public.is_coordinator());

-- ---------------------------------------------------------------
-- After creating users in Authentication > Users, link each one:
--
-- insert into public.profiles (id, full_name, role, unit_id)
-- values ('<auth user uuid>', 'Dr. Name', 'unit', (select id from public.units where name = 'Kollam'));
--
-- insert into public.profiles (id, full_name, role)
-- values ('<coordinator uuid>', 'State Coordinator', 'coordinator');
-- ---------------------------------------------------------------
