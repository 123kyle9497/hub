-- Step 3: logging what you actually did (Today), and marking imported rows.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- What you did for each exercise is stored inside workouts.items (actual sets, status, note).
alter table public.workouts add column if not exists completed    boolean not null default false;
alter table public.workouts add column if not exists completed_at timestamptz;
alter table public.workouts add column if not exists log_notes    text not null default '';
alter table public.workouts add column if not exists rounds_done  integer;
alter table public.workouts add column if not exists source       text;   -- e.g. 'sheet' for the spreadsheet import
