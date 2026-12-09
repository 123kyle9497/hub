-- Step 6: how long each workout took (from the Today timer).
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
alter table public.workouts add column if not exists duration_sec integer;
