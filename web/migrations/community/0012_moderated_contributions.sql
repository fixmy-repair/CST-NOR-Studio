CREATE TABLE community_members (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK(role IN ('owner','contributor')),
  status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),
  password_hash TEXT NOT NULL,
  application TEXT NOT NULL DEFAULT '',
  totp_cipher TEXT,
  last_totp_step INTEGER NOT NULL DEFAULT -1,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  CHECK(role = 'contributor' OR (username='fixmy' AND status='approved'))
);
CREATE UNIQUE INDEX community_single_owner ON community_members(role) WHERE role='owner';
CREATE INDEX community_members_status ON community_members(status,created_at);

CREATE TABLE community_sessions (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES community_members(id),
  stage TEXT NOT NULL CHECK(stage IN ('enroll','verify','active')),
  enrollment TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);
CREATE INDEX community_sessions_expiry ON community_sessions(expires_at);

ALTER TABLE community_submissions ADD COLUMN contributor_id TEXT REFERENCES community_members(id);

CREATE TABLE community_comments (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES community_cases(id),
  display_name TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL,
  decided_at TEXT
);
CREATE INDEX community_comments_case ON community_comments(case_id,status,created_at);
CREATE INDEX community_comments_queue ON community_comments(status,created_at);
