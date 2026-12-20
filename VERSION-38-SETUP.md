# Version 38: profiles and progress
Run supabase-profile-progress-migration.sql in the Supabase SQL Editor after v37 setup. Deploy the website, retaining your existing .env. The v37 username-login function is unchanged.

In Supabase Authentication > URL Configuration, allow your deployed website URL as a redirect URL. Password reset emails use the current website URL; ensure the reset email template contains the confirmation link. The user opens the email link and sets a new password. Test with a real account and email before use.

Both roles have My profile. Student progress counts each visible exercise once, when the complete study line is played or the student wins by checkmate against the engine. Self-play does not count. Opening completion is saved without saving opening move history. Earlier attempts are not automatically counted; students must complete the exercise again. Progress is based on visible exercises and updates on opening the profile. Teacher profiles show account details and password reset only.
