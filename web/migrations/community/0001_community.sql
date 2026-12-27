CREATE TABLE community_cases (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  board TEXT NOT NULL,
  model TEXT NOT NULL,
  symptoms TEXT NOT NULL,
  created_at TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0, 1))
);
CREATE INDEX community_cases_recent ON community_cases(hidden, created_at DESC, id DESC);

CREATE TABLE community_records (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES community_cases(id),
  kind TEXT NOT NULL CHECK(kind IN ('log', 'measurement', 'evidence', 'hypothesis', 'repair', 'diagnosis')),
  title TEXT NOT NULL,
  notes TEXT NOT NULL,
  code TEXT NOT NULL,
  source TEXT NOT NULL,
  related_id TEXT REFERENCES community_records(id),
  relation TEXT NOT NULL CHECK(relation IN ('', 'supports', 'contradicts')),
  created_at TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0, 1))
);
CREATE INDEX community_records_case ON community_records(case_id, hidden, created_at DESC, id DESC);
CREATE INDEX community_records_code ON community_records(code, hidden);

CREATE TABLE community_repair_votes (
  record_id TEXT NOT NULL REFERENCES community_records(id),
  voter TEXT NOT NULL,
  PRIMARY KEY (record_id, voter)
);
