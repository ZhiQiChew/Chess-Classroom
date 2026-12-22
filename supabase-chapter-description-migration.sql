-- v56: preserve the original position name as a description.
alter table public.exercises add column if not exists description text;
notify pgrst, 'reload schema';
