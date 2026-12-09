-- Step 2: Circuit category back, library dividers, and planned workouts.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.

-- 1. Circuit is an exercise category again
alter table public.exercises drop constraint if exists exercises_category_check;
alter table public.exercises add constraint exercises_category_check
  check (category in ('Lift','Run','Bike','Circuit','Rehab'));

-- 2. Library dividers (e.g. "Squat") and the order of exercises inside them
create table if not exists public.exercise_groups (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null,
  sort       double precision not null default 0,
  created_at timestamptz not null default now()
);
alter table public.exercise_groups enable row level security;
drop policy if exists "own groups" on public.exercise_groups;
create policy "own groups" on public.exercise_groups for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
revoke all on public.exercise_groups from anon;
grant select, insert, update, delete on public.exercise_groups to authenticated;

alter table public.exercises add column if not exists group_id uuid references public.exercise_groups(id) on delete set null;
alter table public.exercises add column if not exists sort double precision not null default 0;

-- 3. Workouts. Each workout holds its exercises as a list:
--    items: [{id, ex: exercise id, sets: [{reps, weight, bw, hold}], segs: [{dist, pace, zone, time}], note}]
create table if not exists public.workouts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date       date not null,
  name       text not null default '',
  notes      text not null default '',
  is_circuit boolean not null default false,
  rounds     integer,
  items      jsonb not null default '[]',
  sort       double precision not null default 0,
  event_id   uuid,                                  -- used by Events later
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists workouts_by_date on public.workouts (user_id, date);
alter table public.workouts enable row level security;
drop policy if exists "own workouts" on public.workouts;
create policy "own workouts" on public.workouts for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
revoke all on public.workouts from anon;
grant select, insert, update, delete on public.workouts to authenticated;
