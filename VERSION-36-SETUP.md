# Version 36: import orientation and side to move

1. Back up Supabase and run supabase-board-orientation-migration.sql in SQL Editor, after all previous migrations (including v35).
2. Deploy the updated website; keep your existing .env unchanged.
3. In Teacher > Import PGN, enter a study URL or paste PGN and select Preview positions. Each chapter shows its side to move, board orientation, Flip board and Student plays controls. Import saves the preview settings. If the source includes an Orientation or BoardOrientation PGN tag with white/black, it is used; otherwise orientation defaults to the side to move. PGN/FEN do not reliably include Lichess's visual orientation, so set it manually when absent. Student side defaults to the FEN turn, independently of orientation; it can be overridden. Existing exercises retain their previous orientation until changed using the Board selector in Exercises.

The position's turn comes from the FEN; it is not changed by flipping the board. If student side is manually set to the other colour, the existing play logic applies. Lichess study PGN exports may omit orientation; a study URL alone does not guarantee it can be recovered. No need to rerun supabase.sql.
