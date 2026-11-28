DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE profile (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  rating REAL NOT NULL,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  draws INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE loadout (
  id INTEGER PRIMARY KEY,
  build_json TEXT NOT NULL,
  orders_json TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE presets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  build_json TEXT NOT NULL,
  orders_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE session (
  id INTEGER PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'lobby',
  role TEXT,
  rule TEXT,
  rounds INTEGER,
  desired_min REAL,
  desired_max REAL,
  note TEXT,
  started_at INTEGER,
  battle_json TEXT
);
--> statement-breakpoint
CREATE TABLE requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  handled_at INTEGER
);
--> statement-breakpoint
CREATE TABLE replays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  played_at INTEGER NOT NULL,
  opponent_name TEXT NOT NULL,
  opponent_rating REAL,
  my_rating_after REAL,
  result TEXT NOT NULL,
  rounds_for INTEGER NOT NULL,
  rounds_against INTEGER NOT NULL,
  score_for REAL NOT NULL,
  score_against REAL NOT NULL,
  seed INTEGER,
  rule TEXT NOT NULL DEFAULT '1v1',
  log_hash TEXT,
  my_build_json TEXT NOT NULL,
  opp_build_json TEXT,
  rounds_json TEXT
);
--> statement-breakpoint
INSERT INTO session (id, state) VALUES (1, 'lobby');
