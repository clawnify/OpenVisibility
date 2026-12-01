-- OpenVisibility: how often AI answers name and recommend your brand.
-- One schema, edited in place. Each deployed app tracks its own migrations.

-- The brand being tracked, the market it sells in, and the schedule. One row,
-- created by the app on first read (the schema holds no data).
CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  brand TEXT NOT NULL DEFAULT '',
  domain TEXT NOT NULL DEFAULT '',
  -- Other names answers use for the brand, as a JSON array of strings.
  aliases TEXT NOT NULL DEFAULT '[]',
  -- What the brand sells and to whom: the prompts are written from it.
  description TEXT NOT NULL DEFAULT '',
  -- Market: a DataForSEO location code and language code (2840 / en is the United States).
  location_code INTEGER NOT NULL DEFAULT 2840,
  language_code TEXT NOT NULL DEFAULT 'en',
  -- The engines asked on each run, as a JSON array of engine ids.
  engines TEXT NOT NULL DEFAULT '["chatgpt","gemini","google_ai_mode"]',
  -- 'weekly' runs on its own every seven days; 'off' runs only when asked.
  cadence TEXT NOT NULL DEFAULT 'weekly' CHECK (cadence IN ('weekly', 'off')),
  next_run_at TEXT,
  -- The queue job booked for the next step, so a new booking can cancel it.
  job_id TEXT,
  -- The agent fixes are handed to, when the workspace has more than one.
  agent_id TEXT
);

CREATE TABLE IF NOT EXISTS competitors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  domain TEXT NOT NULL DEFAULT '',
  aliases TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The questions buyers ask. 'category' uses the words of people who know the
-- category, 'buyer' describes the problem in the buyer's own words, 'branded'
-- names the brand and is a fact check, never counted in the score.
CREATE TABLE IF NOT EXISTS prompts (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'category' CHECK (kind IN ('category', 'buyer', 'branded')),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- One pass over every active prompt on every chosen engine.
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'collecting' CHECK (status IN ('collecting', 'scoring', 'done', 'failed')),
  engines TEXT NOT NULL DEFAULT '[]',
  brand TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  finished_at TEXT,
  error TEXT
);
CREATE INDEX IF NOT EXISTS runs_started ON runs (started_at);

-- One engine's answer to one prompt in one run, kept word for word.
CREATE TABLE IF NOT EXISTS answers (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
  prompt_id TEXT NOT NULL,
  -- The prompt as it was asked, so editing a prompt never rewrites history.
  prompt_text TEXT NOT NULL,
  prompt_kind TEXT NOT NULL,
  engine TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'posted', 'done', 'failed')),
  -- The collector's task id while the answer is being fetched.
  task_id TEXT,
  posted_at TEXT,
  text TEXT,
  -- Cited sources, as a JSON array of { url, domain, title }.
  citations TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  -- Scoring. mentions: tracked brands named, in order of first mention.
  -- recommended: brands the answer presents as a good choice, in its order.
  scored INTEGER NOT NULL DEFAULT 0,
  mentions TEXT NOT NULL DEFAULT '[]',
  recommended TEXT NOT NULL DEFAULT '[]',
  -- Vendors the answer recommends that are not tracked: competitors you may be missing.
  others TEXT NOT NULL DEFAULT '[]',
  own_cited INTEGER NOT NULL DEFAULT 0,
  collected_at TEXT
);
CREATE INDEX IF NOT EXISTS answers_run ON answers (run_id, engine);
CREATE INDEX IF NOT EXISTS answers_status ON answers (status);

-- A finding handed to the workspace's agent to draft a fix for.
CREATE TABLE IF NOT EXISTS handoffs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'done', 'failed')),
  task_id TEXT,
  agent_id TEXT,
  result TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
