-- Chess Classroom v34: isolated teacher workspaces and teacher-specific student registration links.
-- Run AFTER the existing v33 migrations. Safe to run again.
-- Existing records and existing students are assigned to the earliest-created teacher account.
-- Promote every additional teacher account in Supabase Auth before that teacher signs in.

-- A teacher must already exist so legacy records can be assigned safely.
do $$
begin
  if not exists (select 1 from public.user_roles where role = 'teacher') then
    raise exception 'No teacher account exists. Promote your first teacher account before running this migration.';
  end if;
end $$;

-- Ownership columns.
alter table public.user_roles add column if not exists teacher_id uuid references auth.users(id) on delete cascade;
alter table public.exercises add column if not exists owner_id uuid references auth.users(id) on delete cascade;
alter table public.chess_classes add column if not exists owner_id uuid references auth.users(id) on delete cascade;
alter table public.subsections add column if not exists owner_id uuid references auth.users(id) on delete cascade;
alter table public.variations add column if not exists owner_id uuid references auth.users(id) on delete cascade;
alter table public.exercise_visibility add column if not exists owner_id uuid references auth.users(id) on delete cascade;
alter table public.moves add column if not exists teacher_id uuid references auth.users(id) on delete cascade;

-- Assign all existing data to the first/oldest teacher, preserving the current workspace.
do $$
declare primary_teacher uuid;
begin
  select user_id into primary_teacher
  from public.user_roles where role = 'teacher'
  order by created_at asc, user_id asc limit 1;

  update public.user_roles set teacher_id = primary_teacher
  where role = 'student' and teacher_id is null;
  update public.exercises set owner_id = primary_teacher where owner_id is null;
  update public.chess_classes set owner_id = primary_teacher where owner_id is null;
  update public.subsections set owner_id = primary_teacher where owner_id is null;
  update public.variations set owner_id = primary_teacher where owner_id is null;
  update public.exercise_visibility v
    set owner_id = e.owner_id
    from public.exercises e
    where v.exercise_id = e.id and v.owner_id is null;
  update public.moves m
    set teacher_id = coalesce(e.owner_id, primary_teacher)
    from public.exercises e
    where m.exercise_id = e.id and m.teacher_id is null;
  update public.moves set teacher_id = primary_teacher where teacher_id is null;
end $$;

alter table public.exercises alter column owner_id set not null;
alter table public.chess_classes alter column owner_id set not null;
alter table public.subsections alter column owner_id set not null;
alter table public.variations alter column owner_id set not null;
alter table public.exercise_visibility alter column owner_id set not null;
alter table public.moves alter column teacher_id set not null;

-- Subsection names are unique within a teacher's workspace, not globally.
alter table public.subsections drop constraint if exists subsections_section_name_key;
drop index if exists public.subsections_section_name_key;
create unique index if not exists subsections_owner_section_name_uidx
  on public.subsections(owner_id, section, name);

-- Registration links are private to the owning teacher. Students only receive the token in the URL.
create table if not exists public.teacher_registration_links (
  teacher_id uuid primary key references auth.users(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.teacher_registration_links enable row level security;
revoke all on public.teacher_registration_links from anon, authenticated;

create or replace function public.get_teacher_registration_token()
returns text
language plpgsql security definer set search_path = public as $$
declare result_token uuid;
begin
  if not public.has_chess_role('teacher') then raise exception 'Teachers only'; end if;
  insert into public.teacher_registration_links(teacher_id)
  values (auth.uid())
  on conflict (teacher_id) do update set active = true
  returning token into result_token;
  return result_token::text;
end;
$$;
revoke all on function public.get_teacher_registration_token() from public, anon;
grant execute on function public.get_teacher_registration_token() to authenticated;

-- Create or validate the owner of teacher-created records. Ownership cannot be transferred by the client.
create or replace function public.set_chess_record_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.has_chess_role('teacher') then raise exception 'Teachers only'; end if;
  if tg_op = 'INSERT' then
    new.owner_id := auth.uid();
  elsif old.owner_id <> auth.uid() or new.owner_id <> old.owner_id then
    raise exception 'You cannot modify another teacher''s records';
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['exercises','chess_classes','subsections','variations'] loop
    execute format('drop trigger if exists set_owner_%I on public.%I', t, t);
    execute format('create trigger set_owner_%I before insert or update on public.%I for each row execute function public.set_chess_record_owner()', t, t);
  end loop;
end $$;

create or replace function public.set_visibility_owner()
returns trigger language plpgsql security definer set search_path = public as $$
declare exercise_owner uuid;
begin
  if not public.has_chess_role('teacher') then raise exception 'Teachers only'; end if;
  select owner_id into exercise_owner from public.exercises where id = new.exercise_id;
  if exercise_owner is distinct from auth.uid() then raise exception 'Exercise does not belong to this teacher'; end if;
  new.owner_id := exercise_owner;
  return new;
end;
$$;
drop trigger if exists set_visibility_owner on public.exercise_visibility;
create trigger set_visibility_owner before insert or update on public.exercise_visibility
for each row execute function public.set_visibility_owner();

-- Every move is assigned to the student's teacher and must belong to that teacher's exercise.
create or replace function public.set_move_teacher()
returns trigger language plpgsql security definer set search_path = public as $$
declare assigned_teacher uuid; exercise_owner uuid;
begin
  select teacher_id into assigned_teacher from public.user_roles
    where user_id = auth.uid() and role = 'student' and coalesce(approved, true);
  select owner_id into exercise_owner from public.exercises where id = new.exercise_id;
  if assigned_teacher is null or exercise_owner is distinct from assigned_teacher then
    raise exception 'This exercise does not belong to your teacher';
  end if;
  if new.user_id is distinct from auth.uid() then raise exception 'Invalid student account'; end if;
  new.teacher_id := assigned_teacher;
  return new;
end;
$$;
drop trigger if exists set_move_teacher on public.moves;
create trigger set_move_teacher before insert on public.moves
for each row execute function public.set_move_teacher();

-- Replace the student signup trigger: every new student must present a valid teacher registration token.
create or replace function public.assign_chess_student_role()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  new_username text;
  assigned_teacher uuid;
  registration_token text;
begin
  new_username := lower(coalesce(nullif(new.raw_user_meta_data->>'username', ''), split_part(new.email, '@', 1)));
  registration_token := coalesce(new.raw_user_meta_data->>'registration_token', '');
  -- Auth users created manually by the site owner (without a student invite token)
  -- remain unassigned and unapproved until an administrator promotes them to teacher.
  if registration_token = '' then
    insert into public.user_roles(user_id, role, username, teacher_id, approved)
    values(new.id, 'student', 'pending_' || left(replace(new.id::text, '-', ''), 16), null, false)
    on conflict(user_id) do nothing;
    return new;
  end if;
  if registration_token !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Use the student registration link provided by your teacher';
  end if;
  select teacher_id into assigned_teacher from public.teacher_registration_links
    where token = registration_token::uuid and active = true;
  if assigned_teacher is null then raise exception 'This teacher registration link is invalid or inactive'; end if;
  if new_username !~ '^[a-z0-9_]{3,24}$' then
    raise exception 'Username must be 3 to 24 characters using letters, numbers or underscores';
  end if;
  insert into public.user_roles(user_id, role, username, teacher_id, approved)
  values(new.id, 'student', new_username, assigned_teacher, false)
  on conflict(user_id) do update set username = excluded.username, teacher_id = excluded.teacher_id;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created_chess_role on auth.users;
create trigger on_auth_user_created_chess_role after insert on auth.users
for each row execute procedure public.assign_chess_student_role();

-- Role helper: a teacher is always active; students must be approved and assigned to a teacher.
create or replace function public.has_chess_role(required_role text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role = required_role
      and (role = 'teacher' or (approved and teacher_id is not null))
  );
$$;

create or replace function public.student_can_view_exercise(ex_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.user_roles r
    join public.exercises e on e.id = ex_id and e.owner_id = r.teacher_id
    where r.user_id = auth.uid() and r.role = 'student' and r.approved
      and r.teacher_id is not null
      and exists (
        select 1 from public.exercise_visibility v
        where v.exercise_id = e.id and v.owner_id = r.teacher_id
          and ((v.target_type = 'student' and v.target_id = auth.uid())
            or (v.target_type = 'class' and r.class_id is not null and v.target_id = r.class_id))
      )
  );
$$;

-- Teacher-only student listing and account approval operations are scoped to the signed-in teacher.
create or replace function public.list_students()
returns table(user_id uuid, email text, full_name text, approved boolean)
language sql stable security definer set search_path = public as $$
  select u.id, u.email::text, u.raw_user_meta_data->>'full_name', r.approved
  from auth.users u join public.user_roles r on r.user_id = u.id
  where r.role = 'student' and r.teacher_id = auth.uid() and public.has_chess_role('teacher')
  order by r.approved, u.created_at desc;
$$;
create or replace function public.set_student_approval(student_id uuid, is_approved boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_chess_role('teacher') then raise exception 'Teachers only'; end if;
  update public.user_roles set approved = is_approved
  where user_id = student_id and role = 'student' and teacher_id = auth.uid();
  if not found then raise exception 'Student does not belong to your account'; end if;
end;
$$;
create or replace function public.reject_student(student_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_chess_role('teacher') then raise exception 'Teachers only'; end if;
  delete from auth.users u where u.id = student_id and exists (
    select 1 from public.user_roles r where r.user_id = u.id and r.role = 'student'
      and r.teacher_id = auth.uid() and not r.approved
  );
  if not found then raise exception 'Pending student does not belong to your account'; end if;
end;
$$;
revoke all on function public.student_can_view_exercise(uuid), public.list_students(),
  public.set_student_approval(uuid, boolean), public.reject_student(uuid) from public, anon;
grant execute on function public.student_can_view_exercise(uuid), public.list_students(),
  public.set_student_approval(uuid, boolean), public.reject_student(uuid) to authenticated;

-- Remove every previous policy on the tenant-scoped tables before installing strict policies.
do $$
declare p record;
begin
  for p in select schemaname, tablename, policyname from pg_policies
    where schemaname = 'public' and tablename in
      ('user_roles','exercises','moves','chess_classes','subsections','variations','exercise_visibility')
  loop
    execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

-- Account records: teachers can see only their own students; students can see their own role record.
alter table public.user_roles enable row level security;
create policy user_roles_read_own_or_assigned on public.user_roles for select to authenticated
  using (user_id = auth.uid() or (role = 'student' and teacher_id = auth.uid() and public.has_chess_role('teacher')));
create policy teacher_updates_own_students on public.user_roles for update to authenticated
  using (role = 'student' and teacher_id = auth.uid() and public.has_chess_role('teacher'))
  with check (role = 'student' and teacher_id = auth.uid() and public.has_chess_role('teacher'));
revoke insert, update, delete on public.user_roles from anon, authenticated;
grant select on public.user_roles to authenticated;
grant update(class_id, approved) on public.user_roles to authenticated;

-- Exercises: teachers own all CRUD; students only see exercises explicitly shared by their teacher.
alter table public.exercises enable row level security;
create policy exercises_teacher_all on public.exercises for all to authenticated
  using (owner_id = auth.uid() and public.has_chess_role('teacher'))
  with check (owner_id = auth.uid() and public.has_chess_role('teacher'));
create policy exercises_student_visible on public.exercises for select to authenticated
  using (public.student_can_view_exercise(id));
grant select, insert, update, delete on public.exercises to authenticated;
revoke all on public.exercises from anon;

-- Classes and subsections are private to their teacher; students only read their teacher's subsection labels.
-- Prevent assigning a teacher's student to a class owned by another teacher.
create or replace function public.check_student_class_owner()
returns trigger language plpgsql security definer set search_path = public as $$
declare class_owner uuid;
begin
  if new.class_id is not null then
    select owner_id into class_owner from public.chess_classes where id = new.class_id;
    if class_owner is distinct from new.teacher_id then
      raise exception 'You can only assign students to classes in your own workspace';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists check_student_class_owner on public.user_roles;
create trigger check_student_class_owner before insert or update of class_id, teacher_id on public.user_roles
for each row execute function public.check_student_class_owner();

alter table public.chess_classes enable row level security;
create policy classes_teacher_all on public.chess_classes for all to authenticated
  using (owner_id = auth.uid() and public.has_chess_role('teacher'))
  with check (owner_id = auth.uid() and public.has_chess_role('teacher'));
grant select, insert, update, delete on public.chess_classes to authenticated;
revoke all on public.chess_classes from anon;

alter table public.subsections enable row level security;
create policy subsections_teacher_all on public.subsections for all to authenticated
  using (owner_id = auth.uid() and public.has_chess_role('teacher'))
  with check (owner_id = auth.uid() and public.has_chess_role('teacher'));
create policy subsections_student_read on public.subsections for select to authenticated
  using (exists(select 1 from public.user_roles r where r.user_id = auth.uid() and r.role='student' and r.approved and r.teacher_id = owner_id));
grant select, insert, update, delete on public.subsections to authenticated;
revoke all on public.subsections from anon;

-- Variations are visible only with their parent exercise; teachers manage their own variations.
alter table public.variations enable row level security;
create policy variations_teacher_all on public.variations for all to authenticated
  using (owner_id = auth.uid() and public.has_chess_role('teacher'))
  with check (owner_id = auth.uid() and public.has_chess_role('teacher'));
create policy variations_student_read on public.variations for select to authenticated
  using (public.student_can_view_exercise(exercise_id));
grant select, insert, update, delete on public.variations to authenticated;
revoke all on public.variations from anon;

-- Visibility rules are private to the teacher who owns the exercise.
alter table public.exercise_visibility enable row level security;
create policy visibility_teacher_all on public.exercise_visibility for all to authenticated
  using (owner_id = auth.uid() and public.has_chess_role('teacher'))
  with check (owner_id = auth.uid() and public.has_chess_role('teacher'));
grant select, insert, update, delete on public.exercise_visibility to authenticated;
revoke all on public.exercise_visibility from anon;

-- Attempts are tied to the student's teacher. Neither students nor teachers can access another workspace's attempts.
alter table public.moves enable row level security;
create policy moves_student_insert_own on public.moves for insert to authenticated
  with check (user_id = auth.uid() and teacher_id = (select r.teacher_id from public.user_roles r where r.user_id = auth.uid() and r.role='student')
    and public.student_can_view_exercise(exercise_id));
create policy moves_student_read_own on public.moves for select to authenticated
  using (user_id = auth.uid() and public.has_chess_role('student'));
create policy moves_teacher_read_own on public.moves for select to authenticated
  using (teacher_id = auth.uid() and public.has_chess_role('teacher'));
create policy moves_teacher_delete_own on public.moves for delete to authenticated
  using (teacher_id = auth.uid() and public.has_chess_role('teacher'));
grant select, insert, delete on public.moves to authenticated;
revoke all on public.moves from anon;

notify pgrst, 'reload schema';
