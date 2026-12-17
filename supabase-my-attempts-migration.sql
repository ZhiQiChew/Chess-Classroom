-- Chess Classroom v21: students can read their own attempts. Safe to run again.
-- Run after the student approval migration. Older rows stay unlinked (user_id is null).
alter table public.moves add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table public.moves alter column user_id set default auth.uid();

drop policy if exists "students submit moves" on public.moves;
create policy "students submit moves" on public.moves for insert to authenticated
  with check (public.has_chess_role('student') and user_id = auth.uid());
drop policy if exists "students read own moves" on public.moves;
create policy "students read own moves" on public.moves for select to authenticated
  using (public.has_chess_role('student') and user_id = auth.uid());
notify pgrst, 'reload schema';
