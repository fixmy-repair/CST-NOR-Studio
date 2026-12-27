ALTER TABLE community_archived_links ADD COLUMN reviewed_relation TEXT NOT NULL DEFAULT ''
  CHECK(reviewed_relation IN ('', 'supports', 'contradicts') AND (relation = 'related' OR reviewed_relation = ''));

CREATE INDEX community_archived_links_target ON community_archived_links(target_id, record_id);

CREATE TRIGGER validate_previous_public_evidence
BEFORE INSERT ON community_archived_links
WHEN EXISTS (
  SELECT 1 FROM community_records source, community_records target
  WHERE source.id = NEW.record_id AND target.id = NEW.target_id AND source.publication IS NOT NULL
    AND source.publication IS NOT target.publication
)
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM community_records source
    JOIN community_case_publications publication ON publication.digest = source.publication
    JOIN community_records target ON target.id = NEW.target_id AND target.case_id = source.case_id
    JOIN json_each(publication.payload, '$.previous') reference
      ON reference.value->>'id' = target.id AND reference.value->>'caseId' = target.case_id
      AND reference.value->>'publication' = target.publication
    WHERE source.id = NEW.record_id AND target.hidden = 0
  ) THEN RAISE(ABORT, 'The previous public evidence is unavailable or its publication differs') END;
END;

CREATE TRIGGER apply_reviewed_evidence_relationship
AFTER INSERT ON community_archived_links
WHEN NEW.relation = 'related'
BEGIN
  UPDATE community_archived_links
  SET reviewed_relation = COALESCE((
    SELECT item.value->>'relationship' FROM community_records source
    JOIN community_case_publications publication ON publication.digest = source.publication
    JOIN json_each(publication.payload, '$.links') item
      ON item.value->>'recordId' = NEW.record_id AND item.value->>'targetId' = NEW.target_id
      AND item.value->>'relation' = NEW.relation
    WHERE source.id = NEW.record_id
  ), '')
  WHERE record_id = NEW.record_id AND target_id = NEW.target_id AND relation = NEW.relation;
END;
