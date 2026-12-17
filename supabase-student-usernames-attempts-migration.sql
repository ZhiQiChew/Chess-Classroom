-- Chess Classroom v23: student usernames and account-linked attempt history.
-- Run once in Supabase SQL Editor. Safe to run again.

-- Give every account a stable, unique username. Existing accounts receive a
-- username based on their current profile name or email prefix.
alter table public.user_roles add column if not exists username text;

with source as (
  select
    base.user_id,
    base.username_base,
    row_number() over (
      partition by base.username_base
      order by base.created_at, base.user_id
    ) as rn
  from (
    select
      r.user_id,
      r.created_at,
      left(
        regexp_replace(
          lower(coalesce(
            nullif(u.raw_user_meta_data->>'username', ''),
            nullif(u.raw_user_meta_data->>'full_name', ''),
            split_part(u.email, '@', 1),
            'student'
          )),
          '[^a-z0-9_]+', '_', 'g'
        ),
        18
      ) as username_base
    from public.user_roles r
    join auth.users u on u.id = r.user_id
    where r.username is null
  ) base
)
update public.user_roles r
set username = case
  when source.rn = 1 then source.username_base
  else left(source.username_base, 18) || '_' || source.rn::text
end
from source
where r.user_id = source.user_id;

update public.user_roles
set username = 'student_' || left(replace(user_id::text, '-', ''), 12)
where username is null or btrim(username) = '';

alter table public.user_roles alter column username set not null;
create unique index if not exists user_roles_username_lower_uidx
  on public.user_roles (lower(username));

-- Enforce username assignment for all future student registrations.
create or replace function public.assign_chess_student_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  new_username text;
begin
  new_username := lower(coalesce(
    nullif(new.raw_user_meta_data->>'username', ''),
    split_part(new.email, '@', 1)
  ));

  if new_username !~ '^[a-z0-9_]{3,24}$' then
    raise exception 'Username must be 3 to 24 characters using letters, numbers or underscores';
  end if;

  insert into public.user_roles (user_id, role, username)
  values (new.id, 'student', new_username)
  on conflict (user_id) do update
    set username = excluded.username;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_chess_role on auth.users;
create trigger on_auth_user_created_chess_role
after insert on auth.users
for each row execute procedure public.assign_chess_student_role();

-- Ensure every saved move is tied to the authenticated student account.
alter table public.moves
  add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table public.moves alter column user_id set default auth.uid();

-- Safely associate old attempts only where the typed student name uniquely
-- matches an existing account's full name. Ambiguous old rows remain unlinked.
with unique_names as (
  select
    lower(btrim(u.raw_user_meta_data->>'full_name')) as full_name,
    min(u.id::text)::uuid as user_id
  from auth.users u
  where nullif(btrim(u.raw_user_meta_data->>'full_name'), '') is not null
  group by lower(btrim(u.raw_user_meta_data->>'full_name'))
  having count(*) = 1
)
update public.moves m
set user_id = u.user_id
from unique_names u
where m.user_id is null
  and lower(btrim(m.student)) = u.full_name;

drop policy if exists "students submit moves" on public.moves;
create policy "students submit moves" on public.moves
  for insert to authenticated
  with check (public.has_chess_role('student') and user_id = auth.uid());

drop policy if exists "students read own moves" on public.moves;
create policy "students read own moves" on public.moves
  for select to authenticated
  using (public.has_chess_role('student') and user_id = auth.uid());

grant select, insert on public.moves to authenticated;
revoke insert, select on public.moves from anon;

notify pgrst, 'reload schema';
