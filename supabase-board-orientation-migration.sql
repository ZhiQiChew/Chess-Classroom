-- Run once in Supabase SQL Editor after the earlier migrations.
-- Existing exercises retain their previous orientation (student colour).
alter table public.exercises add column if not exists board_orientation text;
alter table public.exercises drop constraint if exists exercises_board_orientation_check;
alter table public.exercises add constraint exercises_board_orientation_check
  check (board_orientation in ('white', 'black'));
