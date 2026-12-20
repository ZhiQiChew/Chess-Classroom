-- Run after v37 setup. Progress is separate from move history (including Opening).
create table if not exists public.exercise_completions (
  user_id uuid not null references auth.users(id) on delete cascade,
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  completed_at timestamptz not null default now(),
  primary key (user_id, exercise_id)
);
alter table public.exercise_completions enable row level security;
drop policy if exists completion_read_own on public.exercise_completions;
create policy completion_read_own on public.exercise_completions for select to authenticated using (user_id = auth.uid());
drop policy if exists completion_insert_own on public.exercise_completions;
create policy completion_insert_own on public.exercise_completions for insert to authenticated with check (
  user_id = auth.uid() and exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role = 'student' and r.approved)
  and exists (select 1 from public.exercises e where e.id = exercise_id)
);
grant select, insert on public.exercise_completions to authenticated;
