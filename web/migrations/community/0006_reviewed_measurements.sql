CREATE TRIGGER apply_reviewed_measurements
AFTER INSERT ON community_records
WHEN NEW.publication IS NOT NULL
BEGIN
  UPDATE community_records
  SET measurements = item.value -> 'measurements'
  FROM community_case_publications publication, json_each(publication.payload, '$.records') item
  WHERE publication.digest = NEW.publication AND item.value->>'id' = NEW.id
    AND item.value->>'caseId' = NEW.case_id AND community_records.id = NEW.id
    AND json_type(item.value, '$.measurements') IS NOT NULL;
END;
