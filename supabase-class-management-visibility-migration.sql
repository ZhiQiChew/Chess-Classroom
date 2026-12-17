-- Chess Classroom v27: one class per student and exercise visibility controls.
-- Run once in Supabase SQL Editor after the existing student-login migrations.

create table if not exists public.chess_classes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now()
);

alter table public.user_roles
  add column if not exists class_id uuid references public.chess_classes(id) on delete set null;

create table if not exists public.exercise_visibility (
  id bigint generated always as identity primary key,
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  target_type text not null check (target_type in ('class', 'student')),
  target_id uuid not null,
  created_at timestamptz not null default now(),
  unique (exercise_id, target_type, target_id)
);

alter table public.chess_classes enable row level security;
alter table public.exercise_visibility enable row level security;

drop policy if exists "teachers manage chess classes" on public.chess_classes;
create policy "teachers manage chess classes" on public.chess_classes
  for all to authenticated
  using (public.has_chess_role('teacher'))
  with check (public.has_chess_role('teacher'));

drop policy if exists "teachers manage exercise visibility" on public.exercise_visibility;
create policy "teachers manage exercise visibility" on public.exercise_visibility
  for all to authenticated
  using (public.has_chess_role('teacher'))
  with check (public.has_chess_role('teacher'));

grant select, insert, update, delete on public.chess_classes to authenticated;
grant select, insert, update, delete on public.exercise_visibility to authenticated;
grant select, update on public.user_roles to authenticated;

-- A student can see an exercise only when no matching class/student hide rule exists.
create or replace function public.student_can_view_exercise(ex_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles r
    where r.user_id = auth.uid()
      and r.role = 'student'
      and coalesce(r.approved, true)
      and not exists (
        select 1 from public.exercise_visibility v
        where v.exercise_id = ex_id
          and (
            (v.target_type = 'student' and v.target_id = auth.uid())
            or (v.target_type = 'class' and r.class_id is not null and v.target_id = r.class_id)
          )
      )
  );
$$;
revoke all on function public.student_can_view_exercise(uuid) from public, anon;
grant execute on function public.student_can_view_exercise(uuid) to authenticated;

-- Replace the broad student SELECT policy with per-student visibility enforcement.
drop policy if exists "authenticated read exercises" on public.exercises;
drop policy if exists "anyone reads exercises" on public.exercises;
drop policy if exists "students see assigned exercises" on public.exercises;
create policy "students see assigned exercises" on public.exercises
  for select to authenticated
  using (
    public.has_chess_role('teacher')
    or public.student_can_view_exercise(id)
  );

-- Teachers can manage class assignments; students can read only their own role row.
drop policy if exists "teacher updates student class" on public.user_roles;
create policy "teacher updates student class" on public.user_roles
  for update to authenticated
  using (public.has_chess_role('teacher'))
  with check (public.has_chess_role('teacher'));
drop policy if exists "students read own role" on public.user_roles;
create policy "students read own role" on public.user_roles
  for select to authenticated
  using (user_id = auth.uid() or public.has_chess_role('teacher'));

notify pgrst, 'reload schema';

drop policy if exists "teachers read all student roles" on public.user_roles;
create policy "teachers read all student roles" on public.user_roles
  for select to authenticated using (public.has_chess_role('teacher'));
