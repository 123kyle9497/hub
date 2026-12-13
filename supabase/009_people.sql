-- Step 9: plan workouts for two people on one account.
-- Every workout already saved becomes 'me'. New ones are 'me' or 'her'.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
alter table public.workouts add column if not exists person text not null default 'me';
alter table public.workouts drop constraint if exists workouts_person_check;
alter table public.workouts add constraint workouts_person_check check (person in ('me', 'her'));
