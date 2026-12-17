-- Require an authenticated Supabase account to submit chess moves.
-- Run once in Supabase SQL Editor after the existing Chess Classroom setup.
-- Exercise reading can remain public; the app itself requires student sign-in.

drop policy if exists "anyone inserts moves" on public.moves;

drop policy if exists "signed-in users insert moves" on public.moves;
create policy "signed-in users insert moves"
  on public.moves
  for insert
  to authenticated
  with check (true);

revoke insert on public.moves from anon;
grant insert on public.moves to authenticated;
