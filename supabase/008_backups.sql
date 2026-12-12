-- Step 8: automatic backups of the budget / earmarks / worship bundle.
-- Every time it is saved, the copy being replaced is kept here (at most one every
-- 15 minutes, newest 500), so an older version can be restored from the app.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists public.hub_state_history (
  id       bigserial primary key,
  user_id  uuid not null references auth.users(id) on delete cascade,
  data     jsonb not null,
  saved_at timestamptz not null default now()
);
create index if not exists hub_state_history_by_user on public.hub_state_history (user_id, saved_at desc);
alter table public.hub_state_history enable row level security;
drop policy if exists "own history" on public.hub_state_history;
create policy "own history" on public.hub_state_history for select to authenticated using (auth.uid() = user_id);
revoke all on public.hub_state_history from anon;
grant select on public.hub_state_history to authenticated;

create or replace function public.keep_hub_state_history() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.data is distinct from new.data and not exists (
    select 1 from public.hub_state_history
    where user_id = old.user_id and saved_at > now() - interval '15 minutes'
  ) then
    insert into public.hub_state_history (user_id, data) values (old.user_id, old.data);
    delete from public.hub_state_history
    where user_id = old.user_id and id not in (
      select id from public.hub_state_history where user_id = old.user_id order by saved_at desc limit 500);
  end if;
  return new;
end $$;
revoke all on function public.keep_hub_state_history() from public, anon, authenticated;
drop trigger if exists hub_state_history_trg on public.hub_state;
create trigger hub_state_history_trg before update on public.hub_state
  for each row execute function public.keep_hub_state_history();
