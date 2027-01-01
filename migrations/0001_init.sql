-- DouGame play & like counters
CREATE TABLE IF NOT EXISTS game_stats (
  slug TEXT PRIMARY KEY,
  plays INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_game_stats_plays ON game_stats (plays DESC);
CREATE INDEX IF NOT EXISTS idx_game_stats_likes ON game_stats (likes DESC);
