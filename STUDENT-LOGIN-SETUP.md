# Separate Student and Teacher Login Setup

The app has separate portals:
- `/#/student-login` — student sign-in
- `/#/teacher-login` — teacher sign-in
- `/#/student` — student dashboard (requires the `student` role)
- `/#/teacher` — teacher dashboard (requires the `teacher` role)

Hash-based routes are used so direct links work on static hosting such as GitHub Pages.

## 1. Configure Supabase

Keep your existing `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` environment variables. There is no longer a teacher-email environment variable.

Run `supabase-student-login-migration.sql` once in Supabase SQL Editor. It creates a role table, automatically assigns newly created Auth users the `student` role, and restricts exercise management and move-history access to teacher accounts.

## 2. Create the teacher account

1. In Supabase, open **Authentication → Users → Add user**.
2. Create the teacher account using the teacher's email and a strong password.
3. Open SQL Editor and promote that account to the teacher role. Replace the email below with the exact teacher email:

```sql
update public.user_roles
set role = 'teacher'
where user_id = (
  select id from auth.users where lower(email) = lower('teacher@example.com')
);
```

Confirm that exactly one row was updated. Do not share the teacher password with students.

## 3. Create student accounts

For each student, use **Authentication → Users → Add user** and create an email/password account. Newly created accounts are automatically assigned the `student` role by the database trigger. Give each student their own login details. Do not promote student accounts to teacher.

If email confirmation is enabled in Supabase, either confirm the accounts or configure the Auth settings to suit the way you distribute student credentials.

## 4. Deploy

Set the two Supabase environment variables in your hosting provider, then deploy the updated project. The home page offers separate Student and Teacher login links. The role checks are enforced both in the app and through Supabase Row Level Security policies.

## Important

- Do not expose a Supabase `service_role` key in the website or `.env` variables prefixed with `VITE_`.
- Run the SQL migration only once.
- Keep the original database tables and existing move-history migration. This role migration replaces the earlier student-login migration file; use this version of the SQL file.
