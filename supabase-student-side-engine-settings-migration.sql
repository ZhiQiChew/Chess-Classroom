-- Chess Classroom v13: teacher-selected student colour for each exercise.
-- Run this migration once in Supabase SQL Editor before deploying v13.
alter table public.exercises
  add column if not exists student_color text not null default 'white';

alter table public.exercises
  drop constraint if exists exercises_student_color_check;

alter table public.exercises
  add constraint exercises_student_color_check
  check (student_color in ('white', 'black'));
