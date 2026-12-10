-- Step 7: daily steps and body weight, plus a way for an Apple Shortcut to send steps.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists public.daily_log (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date       date not null,
  steps      integer check (steps between 0 and 200000),
  weight     numeric(5,1) check (weight between 50 and 700),
  updated_at timestamptz not null default now(),
  primary key (user_id, date)
);
alter table public.daily_log enable row level security;
drop policy if exists "own daily log" on public.daily_log;
create policy "own daily log" on public.daily_log for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
revoke all on public.daily_log from anon;
grant select, insert, update, delete on public.daily_log to authenticated;

-- A long random code that lets a Shortcut on your phone add steps without logging in.
-- It can only write steps/weight for you; it cannot read anything. Make a new code in the
-- app to cut off the old one.
create table if not exists public.ingest_tokens (
  token      text primary key check (length(token) >= 32),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.ingest_tokens enable row level security;
drop policy if exists "own tokens" on public.ingest_tokens;
create policy "own tokens" on public.ingest_tokens for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
revoke all on public.ingest_tokens from anon;
grant select, insert, delete on public.ingest_tokens to authenticated;

create or replace function public.log_steps(p_token text, p_date date, p_steps numeric default null, p_weight numeric default null)
returns text language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  select user_id into uid from public.ingest_tokens where token = p_token;
  if uid is null then raise exception 'Unknown code. Make a new one in Hub.'; end if;
  if p_date is null or p_date > current_date + 1 or p_date < current_date - 400 then raise exception 'Bad date'; end if;
  if p_steps is null and p_weight is null then return 'nothing to save'; end if;
  insert into public.daily_log (user_id, date, steps, weight)
    values (uid, p_date, round(p_steps)::integer, nullif(round(p_weight, 1), 0))
  on conflict (user_id, date) do update
    set steps = coalesce(excluded.steps, daily_log.steps),
        weight = coalesce(excluded.weight, daily_log.weight),
        updated_at = now();
  return 'saved';
end $$;
revoke all on function public.log_steps(text, date, numeric, numeric) from public;
grant execute on function public.log_steps(text, date, numeric, numeric) to anon, authenticated;
