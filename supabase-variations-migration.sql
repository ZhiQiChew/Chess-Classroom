-- Chess Classroom v14: saved variations (extra branches) for each exercise.
-- Run once in the Supabase SQL Editor. Safe to run again.
create table if not exists public.variations (
  id uuid primary key default gen_random_uuid(),
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  moves text[] not null check (array_length(moves, 1) >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists variations_exercise_idx on public.variations (exercise_id);

alter table public.variations enable row level security;
drop policy if exists "authenticated read variations" on public.variations;
drop policy if exists "teacher manages variations" on public.variations;
-- Any signed-in user (students and teachers) can read saved variations.
create policy "authenticated read variations" on public.variations
  for select to authenticated using (true);
-- Only teacher accounts can create, edit or delete them.
create policy "teacher manages variations" on public.variations
  for all to authenticated
  using (public.has_chess_role('teacher'))
  with check (public.has_chess_role('teacher'));

grant select on public.variations to authenticated;
grant insert, update, delete on public.variations to authenticated;
revoke all on public.variations from anon;
