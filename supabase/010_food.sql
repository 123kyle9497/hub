-- Step 10: food log. One row for each meal, and a private place for its photos.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists public.meals (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date       date not null,
  at         text,                          -- when it was eaten, '12:40'
  name       text not null default '',
  said       text not null default '',      -- what was typed about it: words, links, weights
  photos     jsonb not null default '[]',   -- ids; the files are <user>/<id>.jpg in the meal-photos bucket
  items      jsonb,                         -- the foods (see js/macros.js). Empty (null) until it's been counted
  note       text not null default '',      -- what the count assumed
  sources    jsonb not null default '[]',   -- [{title, url}]
  run        text,                          -- which count the foods come from
  kcal       numeric,                       -- and what they add up to
  protein    numeric,
  carbs      numeric,
  fat        numeric,
  fiber      numeric,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists meals_by_date on public.meals (user_id, date);
alter table public.meals enable row level security;
drop policy if exists "own meals" on public.meals;
create policy "own meals" on public.meals for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
revoke all on public.meals from anon;
grant select, insert, update, delete on public.meals to authenticated;

-- Each day added up, for the charts. (security_invoker: whoever looks sees only their own meals here too.)
create or replace view public.meal_days with (security_invoker = true) as
  select date, count(*)::int as meals, sum(kcal) as kcal, sum(protein) as protein, sum(carbs) as carbs, sum(fat) as fat, sum(fiber) as fiber
  from public.meals where kcal is not null group by date;
revoke all on public.meal_days from anon;
grant select on public.meal_days to authenticated;

-- Private photo bucket; each user can only touch files in their own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('meal-photos', 'meal-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists "meal photos: read own"   on storage.objects;
drop policy if exists "meal photos: add own"    on storage.objects;
drop policy if exists "meal photos: change own" on storage.objects;
drop policy if exists "meal photos: delete own" on storage.objects;
create policy "meal photos: read own"   on storage.objects for select to authenticated using (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "meal photos: add own"    on storage.objects for insert to authenticated with check (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "meal photos: change own" on storage.objects for update to authenticated using (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "meal photos: delete own" on storage.objects for delete to authenticated using (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = auth.uid()::text);
