-- Switch exercise visibility from a hide-list to an allow-list.
-- Run once in the Supabase SQL Editor after deploying the matching application code.
-- Existing visibility rows represented exclusions, so clear only those rules.
-- Exercises will then be hidden from all students until the teacher grants access.

delete from public.exercise_visibility;

create or replace function public.student_can_view_exercise(ex_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.user_roles r
    where r.user_id = auth.uid()
      and r.role = 'student'
      and coalesce(r.approved, true)
      and exists (
        select 1
        from public.exercise_visibility v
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

notify pgrst, 'reload schema';
