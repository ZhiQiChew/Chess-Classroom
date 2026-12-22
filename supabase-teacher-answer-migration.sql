-- Run once in Supabase SQL Editor. Existing exercise access policies remain in force.
alter table public.exercises add column if not exists teacher_answer text;
