# Multi-teacher setup (Version 34)

This update gives each teacher a separate workspace. Student registrations are assigned to the teacher whose registration link they use.

## 1. Back up your Supabase project

Before changing database policies, make a Supabase backup or export. The migration below changes row-level security policies and ownership columns.

## 2. Run the new migration

1. Open **Supabase → SQL Editor**.
2. Open `supabase-multi-teacher-isolation-migration.sql` from this project.
3. Run the complete SQL once. It is safe to run again.
4. The migration assigns all existing exercises, classes, subsections, variations, visibility rules, attempts and existing students to the earliest-created teacher account. This preserves the current teacher's workspace.

Run this after all earlier migrations in the Version 33 project, including the show-to visibility migration.

## 3. Create another teacher account

For each additional teacher:

1. Open **Supabase → Authentication → Users → Add user**.
2. Create the new teacher's email and password.
3. Copy the new user's UUID from the Users page.
4. In SQL Editor, run this statement with the new email address:

```sql
update public.user_roles
set role = 'teacher', teacher_id = null, approved = true
where user_id = (
  select id from auth.users
  where lower(email) = lower('newteacher@example.com')
);
```

The new teacher can now sign in at the existing Teacher login page. Do not assign them to the existing teacher's workspace.

## 4. Generate each teacher's student registration link

1. Sign in as the teacher.
2. Open **Class & Students**.
3. Click **Generate my student registration link**.
4. Copy and share that teacher's link with their students.

Students must register using their own teacher's link. Their account will be assigned to that teacher automatically and will initially wait for that teacher's approval.

## 5. Deploy the website

Replace the project files with this version, but keep your existing `.env` file. Deploy as usual. No npm package changes are required.

## Important notes

- Existing student accounts are assigned to the original/earliest teacher. They are not automatically shared with new teachers.
- New teachers start with empty classes, exercises, variations and attempts.
- A student registering without a valid teacher link cannot access a teacher's workspace.
- Teacher separation is enforced by Supabase row-level security, not just by hiding items in the interface.
- Keep the Supabase service-role key private. It must never be placed in `.env` variables prefixed with `VITE_` or shipped to the browser.
