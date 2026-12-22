# ChessClass v68 – Navigation and answer placement

## Changes
- Moved the student-facing **Check answer** control into the exercise's **Attempt** screen. The answer expands there and displays answer lines, move annotations, and comments.
- After a teacher successfully saves all answers, the app returns to the teacher portal's Exercises tab.
- The answer editor's Back button rebuilds the teacher portal instead of trying to update a page that is no longer mounted.
- Student navigation remembers the selected section and subsection filter, and restores the previous scroll position when returning from an exercise, attempt history, or study view.
- Teacher navigation remembers the selected section/subsection and restores the Exercises view and previous scroll position when returning from the answer editor.

## Deployment
Replace the existing project files with this ZIP's contents, commit the changes to GitHub, and allow Vercel to deploy. No Supabase schema migration is required for these UI/navigation changes.
