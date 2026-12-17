-- Chess Classroom v19: let teachers delete student attempts. Safe to run again.
drop policy if exists "teachers delete moves" on public.moves;
create policy "teachers delete moves" on public.moves
  for delete to authenticated using (public.has_chess_role('teacher'));
grant delete on public.moves to authenticated;
