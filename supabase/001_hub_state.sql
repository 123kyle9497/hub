-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- One row per signed-in user holding all of their Hub data.
create table if not exists public.hub_state (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

-- Row level security: each user can only ever see and change their own row.
alter table public.hub_state enable row level security;

create policy "read own"   on public.hub_state for select to authenticated using (auth.uid() = user_id);
create policy "insert own" on public.hub_state for insert to authenticated with check (auth.uid() = user_id);
create policy "update own" on public.hub_state for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

revoke all on public.hub_state from anon;
grant select, insert, update on public.hub_state to authenticated;
