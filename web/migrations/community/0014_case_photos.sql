CREATE TABLE community_photo_publications (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES community_cases(id),
  record_id TEXT REFERENCES community_records(id),
  position INTEGER NOT NULL
);
CREATE INDEX community_photos_by_case ON community_photo_publications(case_id,record_id,position);

DROP TRIGGER publish_community_submission;

CREATE TRIGGER publish_community_submission
AFTER INSERT ON community_submission_decisions
WHEN NEW.decision = 'approve'
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM community_submissions s
    WHERE s.id = NEW.submission_id AND (
      (s.action = 'case' AND json_array_length(NEW.payload, '$.cases') = 1
        AND (NEW.payload->>'$.cases[0].id') = s.id
        AND (NEW.payload->>'$.records[0].caseId') = s.id
        AND json_array_length(NEW.payload, '$.records') = 1 + COALESCE(json_array_length(s.payload, '$.uartRecords'), 0)
        AND NOT EXISTS (
          SELECT 1 FROM json_each(NEW.payload, '$.records') reviewed
          WHERE reviewed.key > 0 AND (
            reviewed.value->>'caseId' IS NOT s.id
            OR reviewed.value->>'kind' IS NOT 'log'
            OR reviewed.value->>'source' IS NOT (NEW.payload->>'$.records[0].source')
            OR reviewed.value->>'relatedId' IS NOT NULL
            OR NOT EXISTS (
              SELECT 1 FROM json_each(s.payload, '$.uartRecords') captured
              WHERE captured.value->>'id' = reviewed.value->>'id'
                AND captured.value->>'code' IS (reviewed.value->>'code')
                AND captured.value->>'sequence' IS (reviewed.value->>'sequence')
            )
          )
        ))
      OR (s.action = 'record' AND json_array_length(NEW.payload, '$.cases') = 0
        AND json_array_length(NEW.payload, '$.records') = 1
        AND (NEW.payload->>'$.records[0].id') = s.id AND (NEW.payload->>'$.records[0].caseId') = s.case_id
        AND EXISTS (SELECT 1 FROM community_cases c WHERE c.id = s.case_id AND c.hidden = 0))
    )
  ) THEN RAISE(ABORT, 'Approval needs reviewed evidence from this submission') END;

  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM json_each(NEW.payload, '$.photoIds') chosen
    WHERE NOT EXISTS (
      SELECT 1 FROM community_submissions s, json_each(s.payload, '$.photoIds') supplied
      WHERE s.id=NEW.submission_id AND supplied.value=chosen.value
    )
  ) THEN RAISE(ABORT, 'Approved photos must come from this submission') END;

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
  INSERT INTO community_photo_publications(id,case_id,record_id,position)
    SELECT photo.value, NEW.payload->>'$.records[0].caseId',
      CASE WHEN json_array_length(NEW.payload,'$.cases')=0 THEN NEW.payload->>'$.records[0].id' END,
      photo.key
    FROM json_each(NEW.payload,'$.photoIds') photo;
END;
