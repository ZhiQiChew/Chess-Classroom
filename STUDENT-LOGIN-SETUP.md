# Student login setup

## 1. Add the teacher email to the deployment environment

Add `VITE_TEACHER_EMAIL` to the same environment-variable settings where the Supabase URL and anon key are configured. Set it to the exact email address used by the teacher's Supabase Auth account. Keep the existing `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` values unchanged, then redeploy.

## 2. Create each student account

In the Supabase dashboard:

1. Open **Authentication → Users**.
2. Select **Add user**.
3. Enter the student's email address and a temporary password.
4. If shown, enable email confirmation / mark the email as confirmed when appropriate for your classroom setup.
5. Give the student their sign-in details privately.

Students sign in on the Chess Classroom home page. There is no public sign-up option. Students can sign out from the exercise list.

## 3. Restrict move submissions to signed-in users

Open **SQL Editor** in Supabase and run `supabase-student-login-migration.sql` once. This replaces the previous anonymous move-insert policy with an authenticated-user policy. Existing exercise data and move history are not deleted.

## Notes

- Do not share the Supabase service-role key with students or put it in frontend environment variables.
- The teacher dashboard is restricted in the app to the email configured in `VITE_TEACHER_EMAIL`.
- Supabase Auth manages the passwords; the app does not store student passwords in its own tables.
