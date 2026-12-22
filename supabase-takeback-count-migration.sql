-- Run once in Supabase SQL Editor after the existing multi-teacher migrations.
-- Atomically remove the undone move rows and record one count-only event per click.
create or replace function public.chess_takeback(
  p_exercise uuid, p_attempt uuid, p_keys uuid[], p_fen text, p_ply integer, p_student text
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); n integer;
begin
  if uid is null or not public.has_chess_role('student') or
     not public.student_can_view_exercise(p_exercise) then
    raise exception 'Not permitted';
  end if;
  if p_keys is null or cardinality(p_keys) = 0 or p_ply < 0 then
    raise exception 'Invalid take-back';
  end if;
  delete from public.moves where exercise_id = p_exercise and attempt_id = p_attempt
    and user_id = uid and action = 'move' and move_key = any(p_keys);
  get diagnostics n = row_count;
  if n <> cardinality(p_keys) then raise exception 'Move not found'; end if;
  insert into public.moves (attempt_id, exercise_id, user_id, student, ply, san, fen_after, correct, engine, action, target_move_key)
  values (p_attempt, p_exercise, uid, p_student, p_ply, 'UNDO', p_fen, null, false, 'undo', null);
end;
$$;
revoke all on function public.chess_takeback(uuid,uuid,uuid[],text,integer,text) from public, anon;
grant execute on function public.chess_takeback(uuid,uuid,uuid[],text,integer,text) to authenticated;
