DROP TRIGGER publish_community_submission;

CREATE TRIGGER publish_community_submission
AFTER INSERT ON community_submission_decisions
WHEN NEW.decision = 'approve'
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM community_submissions s
    WHERE s.id = NEW.submission_id AND length(COALESCE(NEW.payload->>'$.records[0].source','')) > 0 AND (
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
