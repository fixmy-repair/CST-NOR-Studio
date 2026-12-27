ALTER TABLE community_comments ADD COLUMN author_id TEXT REFERENCES community_members(id);
ALTER TABLE community_comments ADD COLUMN author_key TEXT;
ALTER TABLE community_comments ADD COLUMN edited_at TEXT;
ALTER TABLE community_comments ADD COLUMN removed_at TEXT;

CREATE TABLE community_reports (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES community_cases(id),
  comment_id TEXT REFERENCES community_comments(id),
  reporter_key TEXT NOT NULL,
  reason TEXT NOT NULL CHECK(reason IN ('spam','abuse','privacy','incorrect','other')),
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE UNIQUE INDEX community_reports_per_reporter ON community_reports(case_id, COALESCE(comment_id,''), reporter_key);
CREATE INDEX community_open_reports ON community_reports(created_at,id) WHERE resolved_at IS NULL;

CREATE TRIGGER community_resolve_reports_on_comment_removal AFTER UPDATE OF removed_at ON community_comments
WHEN OLD.removed_at IS NULL AND NEW.removed_at IS NOT NULL
BEGIN
  UPDATE community_reports SET resolved_at=NEW.removed_at WHERE comment_id=NEW.id AND resolved_at IS NULL;
END;

CREATE TRIGGER community_resolve_reports_on_case_removal AFTER UPDATE OF hidden ON community_cases
WHEN OLD.hidden=0 AND NEW.hidden=1
BEGIN
  UPDATE community_reports SET resolved_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE case_id=NEW.id AND resolved_at IS NULL;
END;
