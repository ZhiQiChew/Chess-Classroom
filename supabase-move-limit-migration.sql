-- Chess Classroom v54: optional move limit per exercise (Middlegame and Checkmate). Safe to run again.
alter table public.exercises
  add column if not exists move_limit integer check (move_limit is null or move_limit between 1 and 200);
notify pgrst, 'reload schema';
