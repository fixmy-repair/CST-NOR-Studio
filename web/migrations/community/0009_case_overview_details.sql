ALTER TABLE community_cases ADD COLUMN edition TEXT NOT NULL DEFAULT '';
ALTER TABLE community_cases ADD COLUMN board_notes TEXT NOT NULL DEFAULT '';

CREATE TRIGGER publish_community_case_overview_details
AFTER INSERT ON community_cases
WHEN NEW.publication IS NOT NULL
BEGIN
  UPDATE community_cases SET edition = COALESCE(
    (SELECT item.value->>'edition' FROM community_case_publications p, json_each(p.payload, '$.cases') item
      WHERE p.digest = NEW.publication AND item.value->>'id' = NEW.id), ''
  ), board_notes = COALESCE(
    (SELECT item.value->>'boardNotes' FROM community_case_publications p, json_each(p.payload, '$.cases') item
      WHERE p.digest = NEW.publication AND item.value->>'id' = NEW.id), ''
  ) WHERE id = NEW.id;
END;
