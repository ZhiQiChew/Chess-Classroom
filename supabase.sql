create table exercises (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  fen text not null,
  solution text[],
  created_at timestamptz default now()
);
create table moves (
  id bigint generated always as identity primary key,
  attempt_id uuid not null,
  exercise_id uuid references exercises on delete cascade,
  student text not null check (char_length(student) between 1 and 40),
  ply int not null,
  san text not null,
  fen_after text not null,
  correct boolean,
  engine boolean default false,
  created_at timestamptz default now()
);
alter table exercises enable row level security;
alter table moves enable row level security;
-- Students (anon): read exercises, insert moves only.
create policy "anyone reads exercises" on exercises for select using (true);
create policy "anyone inserts moves" on moves for insert to anon, authenticated with check (true);
-- Teacher (signed-in user): everything. Disable public sign-ups in Supabase Auth!
create policy "teacher manages exercises" on exercises for all to authenticated using (true) with check (true);
create policy "teacher reads moves" on moves for select to authenticated using (true);
alter publication supabase_realtime add table moves;

-- Table-level permissions (some projects don't grant these automatically)
grant usage on schema public to anon, authenticated;
grant select on exercises to anon;
grant select, insert, update, delete on exercises to authenticated;
grant insert on moves to anon;
grant select, insert on moves to authenticated;

-- If you already created the moves table earlier, add the new column:
-- alter table moves add column if not exists engine boolean default false;
