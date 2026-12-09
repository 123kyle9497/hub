-- Step 1: Exercise library + photo storage.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists public.exercises (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null,
  category    text not null check (category in ('Lift','Run','Bike','Circuit','Rehab')),
  description text not null default '',
  cues        text not null default '',           -- one cue per line
  resources   jsonb not null default '[]',        -- [{title, url}]
  images      jsonb not null default '[]',        -- storage paths in the exercise-images bucket
  components  jsonb not null default '[]',        -- circuits only: [{id, target}]
  archived    boolean not null default false,     -- "deleted" but kept for workout history
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists exercises_unique_name on public.exercises (user_id, lower(name)) where not archived;

alter table public.exercises enable row level security;
drop policy if exists "own exercises" on public.exercises;
create policy "own exercises" on public.exercises for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
revoke all on public.exercises from anon;
grant select, insert, update, delete on public.exercises to authenticated;

-- Private photo bucket; each user can only touch files in their own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exercise-images', 'exercise-images', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "exercise images: read own"   on storage.objects;
drop policy if exists "exercise images: add own"    on storage.objects;
drop policy if exists "exercise images: change own" on storage.objects;
drop policy if exists "exercise images: delete own" on storage.objects;
create policy "exercise images: read own"   on storage.objects for select to authenticated using (bucket_id = 'exercise-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "exercise images: add own"    on storage.objects for insert to authenticated with check (bucket_id = 'exercise-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "exercise images: change own" on storage.objects for update to authenticated using (bucket_id = 'exercise-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "exercise images: delete own" on storage.objects for delete to authenticated using (bucket_id = 'exercise-images' and (storage.foldername(name))[1] = auth.uid()::text);

-- Starter library from the current training plan (skips any that already exist).
insert into public.exercises (user_id, name, category)
select u.id, x.name, x.category
from (select id from auth.users order by created_at limit 1) u,
     (values ('Back squat','Lift'), ('Zercher squat','Lift'), ('Deficit sumo squat','Lift'),
             ('Snatch grip deficit deadlift','Lift'), ('Single leg RDL','Lift'), ('Split squat','Lift'),
             ('Leg curl','Lift'), ('Leg raise','Lift'), ('Push ups','Lift'), ('Pin bench','Lift'),
             ('Pull ups','Lift'), ('Incline DB press','Lift'), ('Barbell row','Lift'),
             ('Run','Run'), ('Calisthenic circuit','Circuit'), ('Sandbag circuit','Circuit')) as x(name, category)
on conflict do nothing;
