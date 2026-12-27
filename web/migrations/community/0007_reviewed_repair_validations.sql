CREATE TRIGGER validate_reviewed_repair_test
BEFORE INSERT ON community_case_publications
WHEN EXISTS (
  SELECT 1 FROM json_each(NEW.payload, '$.records') test
  WHERE test.value->>'validatesRepair' IS NOT NULL AND (
    (test.value->>'kind') IS NOT 'evidence'
    OR COALESCE(test.value->>'result', '') NOT IN ('restored', 'persisted', 'partial', 'inconclusive')
    OR length(trim(COALESCE(test.value->>'verification', ''))) NOT BETWEEN 1 AND 1500
    OR NOT EXISTS (
      SELECT 1 FROM json_each(NEW.payload, '$.links') link
      WHERE link.value->>'recordId' = test.value->>'id' AND link.value->>'targetId' = test.value->>'validatesRepair'
        AND link.value->>'relation' = 'related'
    )
  )
)
BEGIN
  SELECT RAISE(ABORT, 'A reviewed validation needs its repair, test conditions, and an observed result');
END;

CREATE TRIGGER apply_reviewed_repair_test
AFTER INSERT ON community_archived_links
WHEN NEW.relation = 'related'
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM community_records source
    JOIN community_case_publications publication ON publication.digest = source.publication
    JOIN json_each(publication.payload, '$.records') test
      ON test.value->>'id' = source.id AND test.value->>'validatesRepair' = NEW.target_id
    JOIN community_records target ON target.id = NEW.target_id
    WHERE source.id = NEW.record_id AND (target.kind <> 'repair' OR target.case_id <> source.case_id OR target.hidden <> 0)
  ) THEN RAISE(ABORT, 'The repair tested must be a visible repair from the same case') END;

  UPDATE community_records
  SET validates_repair = NEW.target_id, repair_result = test.value->>'result', verification = test.value->>'verification'
  FROM community_case_publications publication, json_each(publication.payload, '$.records') test
  WHERE community_records.id = NEW.record_id AND community_records.publication = publication.digest
    AND test.value->>'id' = NEW.record_id AND test.value->>'validatesRepair' = NEW.target_id;
END;
