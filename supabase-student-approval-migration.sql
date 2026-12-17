-- Chess Classroom v20: new students need teacher approval. Safe to run again.
-- Accounts that already exist stay approved; new sign-ups start as not approved.
alter table public.user_roles add column if not exists approved boolean not null default true;
alter table public.user_roles alter column approved set default false;

create or replace function public.has_chess_role(required_role text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role = required_role
      and (role = 'teacher' or approved)
  );
$$;

-- Only teachers and approved students can read lessons.
drop policy if exists "authenticated read exercises" on public.exercises;
create policy "authenticated read exercises" on public.exercises for select to authenticated
  using (public.has_chess_role('teacher') or public.has_chess_role('student'));
drop policy if exists "authenticated read variations" on public.variations;
create policy "authenticated read variations" on public.variations for select to authenticated
  using (public.has_chess_role('teacher') or public.has_chess_role('student'));
do $$ begin
  if to_regclass('public.subsections') is not null then
    drop policy if exists "authenticated read subsections" on public.subsections;
    create policy "authenticated read subsections" on public.subsections for select to authenticated
      using (public.has_chess_role('teacher') or public.has_chess_role('student'));
  end if;
end $$;

create or replace function public.list_students()
returns table (user_id uuid, email text, full_name text, approved boolean)
language sql stable security definer set search_path = public as $$
  select u.id, u.email::text, u.raw_user_meta_data->>'full_name', r.approved
  from auth.users u join public.user_roles r on r.user_id = u.id
  where r.role = 'student' and public.has_chess_role('teacher')
  order by r.approved, u.created_at desc;
$$;

create or replace function public.set_student_approval(student_id uuid, is_approved boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_chess_role('teacher') then raise exception 'Teachers only'; end if;
  update public.user_roles set approved = is_approved where user_id = student_id and role = 'student';
end;
$$;

create or replace function public.reject_student(student_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_chess_role('teacher') then raise exception 'Teachers only'; end if;
  delete from auth.users u where u.id = student_id and exists (
    select 1 from public.user_roles r where r.user_id = u.id and r.role = 'student' and not r.approved);
end;
$$;

revoke all on function public.list_students(), public.set_student_approval(uuid, boolean), public.reject_student(uuid) from public, anon;
grant execute on function public.list_students(), public.set_student_approval(uuid, boolean), public.reject_student(uuid) to authenticated;
notify pgrst, 'reload schema';
