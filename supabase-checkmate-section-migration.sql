-- Chess Classroom v35: add Checkmate as a fourth exercise section.
-- Run once in the Supabase SQL Editor before deploying v35. Safe to rerun.

alter table public.exercises
  drop constraint if exists exercises_section_check;

alter table public.exercises
  add constraint exercises_section_check
  check (section in ('opening', 'middlegame', 'endgame', 'checkmate'));

alter table public.subsections
  drop constraint if exists subsections_section_check;

alter table public.subsections
  add constraint subsections_section_check
  check (section in ('opening', 'middlegame', 'endgame', 'checkmate'));
