# Version 37: username or email login

Both student and teacher login pages accept a username or email. Existing passwords and roles are unchanged. Username login requires deploying the included Edge Function; email login continues to work without it.

1. Keep your existing .env and deploy the updated website as usual.
2. Deploy the `username-login` Edge Function to the SAME Supabase project. With the Supabase CLI installed and linked to the project, run from the project folder:
   `supabase functions deploy username-login --no-verify-jwt`
   Alternatively, use the Supabase dashboard Edge Functions editor to create `username-login` from `supabase/functions/username-login/index.ts` and disable JWT verification for this login function. Do not put the service role key in the website or .env. The function uses Supabase's built-in server environment variables.
3. Existing usernames are in public.user_roles. In SQL Editor, run `select u.email, r.username, r.role from public.user_roles r join auth.users u on u.id = r.user_id order by r.role, u.email;` to check them. The v23 username migration must already have been applied (as required by v36).
4. To change a teacher username, run `update public.user_roles set username = 'teacher_name' where user_id = (select id from auth.users where lower(email) = lower('teacher@example.com')) and role = 'teacher';` Replace both values. Usernames must be unique, 3–24 lowercase letters, digits or underscores. Existing student usernames are unchanged.
5. Test both portals with a username and password. Role checks and student approval still apply. No new SQL migration is required for v36 installations.

The function returns session tokens only after Supabase Auth verifies the password. It does not return email addresses. Configure appropriate production rate limiting and monitor authentication/function usage; the function is publicly callable to allow signed-out users to log in.
