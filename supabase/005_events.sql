-- Step 5: Events (races and other goals) that workouts can be tagged to.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists public.events (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name          text not null,
  date          date,
  location      text not null default '',
  distance      text not null default '',
  status        text not null default 'considering'
                check (status in ('considering','signed_up','done','skipped')),
  description   text not null default '',
  training_plan text not null default '',
  equipment     jsonb not null default '[]',   -- [{t: "Running vest", done: true}]
  tasks         jsonb not null default '[]',   -- [{t: "Pump tires", done: false}]
  links         jsonb not null default '[]',   -- [{title, url}]
  result        text not null default '',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists events_by_date on public.events (user_id, date);
alter table public.events enable row level security;
drop policy if exists "own events" on public.events;
create policy "own events" on public.events for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
revoke all on public.events from anon;
grant select, insert, update, delete on public.events to authenticated;

-- a workout's event; deleting an event untags its workouts
update public.workouts w set event_id = null
  where event_id is not null and not exists (select 1 from public.events e where e.id = w.event_id);
alter table public.workouts drop constraint if exists workouts_event_id_fkey;
alter table public.workouts add constraint workouts_event_id_fkey
  foreign key (event_id) references public.events(id) on delete set null;
create index if not exists workouts_by_event on public.workouts (event_id);
