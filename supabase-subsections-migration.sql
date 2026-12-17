-- Chess Classroom v16: subsections inside Opening, Middlegame and Endgame.
-- Run once in the Supabase SQL Editor. Safe to run again.
create table if not exists public.subsections (
  id uuid primary key default gen_random_uuid(),
  section text not null check (section in ('opening', 'middlegame', 'endgame')),
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (section, name)
);
alter table public.exercises
  add column if not exists subsection_id uuid references public.subsections(id) on delete set null;

alter table public.subsections enable row level security;
drop policy if exists "authenticated read subsections" on public.subsections;
drop policy if exists "teacher manages subsections" on public.subsections;
create policy "authenticated read subsections" on public.subsections
  for select to authenticated using (true);
create policy "teacher manages subsections" on public.subsections
  for all to authenticated
  using (public.has_chess_role('teacher'))
  with check (public.has_chess_role('teacher'));

grant select, insert, update, delete on public.subsections to authenticated;
revoke all on public.subsections from anon;
