-- Chess Classroom v9: categorise exercises into Opening, Middlegame and Endgame.
-- Run this once in Supabase SQL Editor before deploying v9.
alter table public.exercises
  add column if not exists section text not null default 'opening';

alter table public.exercises
  drop constraint if exists exercises_section_check;

alter table public.exercises
  add constraint exercises_section_check
  check (section in ('opening', 'middlegame', 'endgame'));

-- Existing exercises are placed in Opening by default. You can reclassify them:
-- update public.exercises set section = 'middlegame' where id = 'YOUR_EXERCISE_UUID';
-- update public.exercises set section = 'endgame' where id = 'YOUR_EXERCISE_UUID';
