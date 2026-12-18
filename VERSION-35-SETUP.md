# Version 35 setup: Checkmate section

Version 35 adds **Checkmate** as a fourth exercise section alongside Opening, Middlegame and Endgame.

## Database migration

1. Back up your Supabase project.
2. Open **Supabase → SQL Editor**.
3. Run the complete `supabase-checkmate-section-migration.sql` file.
4. Deploy the Version 35 website files.

Run this migration after the previous project migrations, including the Version 34 multi-teacher migration. It updates the allowed section values for exercises and subsections. Existing exercises and student records are preserved.

## Using Checkmate

- Teachers can select **Checkmate** when importing a Lichess study or PGN.
- The Exercises tab has a separate **Checkmate** section.
- Teachers can create Checkmate subsections and move exercises between sections.
- Students see Checkmate as a separate practice section.
- Checkmate attempts are saved and can be reviewed, like Middlegame and Endgame attempts.
