ALTER TABLE community_records ADD COLUMN repair_result TEXT NOT NULL DEFAULT ''
  CHECK(repair_result IN ('', 'pending', 'restored', 'persisted', 'partial', 'inconclusive'));
ALTER TABLE community_records ADD COLUMN verification TEXT NOT NULL DEFAULT '';
ALTER TABLE community_records ADD COLUMN validates_repair TEXT REFERENCES community_records(id);
CREATE INDEX community_records_repair_result ON community_records(repair_result, created_at DESC, id)
  WHERE kind = 'repair' AND hidden = 0;
CREATE INDEX community_records_repair_validation ON community_records(validates_repair, created_at DESC, id)
  WHERE validates_repair IS NOT NULL AND hidden = 0;

CREATE TRIGGER apply_reviewed_repair_outcome
AFTER INSERT ON community_records
WHEN NEW.publication IS NOT NULL AND NEW.kind = 'repair'
BEGIN
  UPDATE community_records
  SET repair_result = COALESCE(item.value->>'result', ''),
      verification = COALESCE(item.value->>'verification', '')
  FROM community_case_publications publication, json_each(publication.payload, '$.records') item
  WHERE publication.digest = NEW.publication AND item.value->>'id' = NEW.id AND community_records.id = NEW.id;
END;
