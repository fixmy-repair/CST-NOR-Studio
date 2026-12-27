CREATE TABLE community_submissions (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL CHECK(action IN ('case', 'record')),
  case_id TEXT REFERENCES community_cases(id),
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  created_at TEXT NOT NULL,
  CHECK((action = 'record') = (case_id IS NOT NULL))
);
CREATE INDEX community_submissions_recent ON community_submissions(created_at, id);

CREATE TABLE community_submission_decisions (
  submission_id TEXT PRIMARY KEY REFERENCES community_submissions(id),
  decision TEXT NOT NULL CHECK(decision IN ('approve', 'reject')),
  publication TEXT,
  payload TEXT CHECK(payload IS NULL OR json_valid(payload)),
  decided_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK((decision = 'approve' AND publication IS NOT NULL AND payload IS NOT NULL)
    OR (decision = 'reject' AND publication IS NULL AND payload IS NULL))
);

CREATE TRIGGER publish_community_submission
AFTER INSERT ON community_submission_decisions
WHEN NEW.decision = 'approve'
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM community_submissions s
    WHERE s.id = NEW.submission_id AND (
      (s.action = 'case' AND json_array_length(NEW.payload, '$.cases') = 1
        AND (NEW.payload->>'$.cases[0].id') = s.id
        AND (NEW.payload->>'$.records[0].caseId') = s.id)
      OR (s.action = 'record' AND json_array_length(NEW.payload, '$.cases') = 0
        AND (NEW.payload->>'$.records[0].id') = s.id AND (NEW.payload->>'$.records[0].caseId') = s.case_id
        AND EXISTS (SELECT 1 FROM community_cases c WHERE c.id = s.case_id AND c.hidden = 0))
    ) AND json_array_length(NEW.payload, '$.records') = 1
      AND length(COALESCE(NEW.payload->>'$.records[0].source','')) > 0
  ) THEN RAISE(ABORT, 'Approval needs reviewed evidence from this submission') END;

  INSERT INTO community_case_publications(digest,payload) VALUES (NEW.publication, NEW.payload);

  SELECT CASE WHEN (NEW.payload->>'$.records[0].relatedId') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM community_records target
    WHERE target.id = (NEW.payload->>'$.records[0].relatedId')
      AND target.case_id = (NEW.payload->>'$.records[0].caseId') AND target.hidden = 0
      AND target.id <> (NEW.payload->>'$.records[0].id')
  ) THEN RAISE(ABORT, 'Related evidence must be visible in the same case') END;

  UPDATE community_records
    SET related_id = NEW.payload->>'$.records[0].relatedId',
        relation = COALESCE(NEW.payload->>'$.records[0].relation','')
    WHERE id = (NEW.payload->>'$.records[0].id') AND publication = NEW.publication;
END;
