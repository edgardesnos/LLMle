-- Totals only. Nothing here says who played, so nothing can be traced back to a player.
CREATE TABLE counts (
  day TEXT NOT NULL,       -- when it happened, in UTC, such as 2026-12-26
  event TEXT NOT NULL,     -- visit, answer, finish, share or again
  language TEXT NOT NULL,
  puzzle TEXT NOT NULL,    -- its name and edition. Empty for a visit
  step INTEGER NOT NULL,   -- answer: which sentence. visit: days since the first visit
  tier TEXT NOT NULL,      -- answer: how good it was
  n INTEGER NOT NULL,
  points INTEGER NOT NULL, -- of all n together
  PRIMARY KEY (day, event, language, puzzle, step, tier)
) WITHOUT ROWID;
