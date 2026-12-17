-- Separate student and teacher portals with database-enforced roles.
-- Run once in Supabase SQL Editor after the existing Chess Classroom setup.

create table if not exists public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('student', 'teacher')) default 'student',
  created_at timestamptz not null default now()
);

alter table public.user_roles enable row level security;
drop policy if exists "users read own role" on public.user_roles;
create policy "users read own role" on public.user_roles
  for select to authenticated using (auth.uid() = user_id);
grant select on public.user_roles to authenticated;
revoke insert, update, delete on public.user_roles from anon, authenticated;

-- Helper used by RLS policies. SECURITY DEFINER allows checking a role without
-- exposing other users' role rows to the current account.
create or replace function public.has_chess_role(required_role text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role = required_role
  );
$$;
revoke all on function public.has_chess_role(text) from public;
grant execute on function public.has_chess_role(text) to authenticated;

-- Automatically assign every newly created Auth user the student role.
create or replace function public.assign_chess_student_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_roles (user_id, role)
  values (new.id, 'student')
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_chess_role on auth.users;
create trigger on_auth_user_created_chess_role
after insert on auth.users
for each row execute procedure public.assign_chess_student_role();

-- Existing Auth users become students by default. Promote the teacher account
-- separately using the SQL statement in STUDENT-LOGIN-SETUP.md.
insert into public.user_roles (user_id, role)
select id, 'student' from auth.users
on conflict (user_id) do nothing;

-- Restrict exercise creation, editing and deletion to teacher accounts.
drop policy if exists "anyone reads exercises" on public.exercises;
drop policy if exists "teacher manages exercises" on public.exercises;
drop policy if exists "authenticated read exercises" on public.exercises;
drop policy if exists "teacher manages exercises by role" on public.exercises;
create policy "authenticated read exercises" on public.exercises
  for select to authenticated using (true);
create policy "teacher manages exercises by role" on public.exercises
  for all to authenticated
  using (public.has_chess_role('teacher'))
  with check (public.has_chess_role('teacher'));

grant select on public.exercises to authenticated;
grant insert, update, delete on public.exercises to authenticated;
revoke all on public.exercises from anon;

-- Only authenticated student accounts can submit moves; only teachers can read them.
drop policy if exists "anyone inserts moves" on public.moves;
drop policy if exists "signed-in users insert moves" on public.moves;
drop policy if exists "teacher reads moves" on public.moves;
drop policy if exists "students submit moves" on public.moves;
drop policy if exists "teachers read moves" on public.moves;
create policy "students submit moves" on public.moves
  for insert to authenticated
  with check (public.has_chess_role('student'));
create policy "teachers read moves" on public.moves
  for select to authenticated
  using (public.has_chess_role('teacher'));

grant insert on public.moves to authenticated;
grant select on public.moves to authenticated;
revoke insert, select on public.moves from anon;
