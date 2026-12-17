-- Chess Classroom migration for persistent Take Back / Retry history.
-- Run this file once in Supabase SQL Editor after the existing tables are created.

alter table public.moves
  add column if not exists action text not null default 'move';

alter table public.moves
  add column if not exists move_key uuid not null default gen_random_uuid();

alter table public.moves
  add column if not exists target_move_key uuid;

create unique index if not exists moves_move_key_uidx
  on public.moves (move_key);

alter table public.moves
  drop constraint if exists moves_action_check;

alter table public.moves
  add constraint moves_action_check
  check (action in ('move', 'undo'));

-- Move rows and undo events are append-only. Existing student INSERT policy
-- is sufficient; no public SELECT, UPDATE, or DELETE permission is required.
