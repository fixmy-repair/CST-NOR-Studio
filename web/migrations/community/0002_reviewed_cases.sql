CREATE TABLE community_case_publications (
  digest TEXT PRIMARY KEY,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  published_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

ALTER TABLE community_cases ADD COLUMN publication TEXT REFERENCES community_case_publications(digest);
ALTER TABLE community_cases ADD COLUMN status TEXT NOT NULL DEFAULT '';
ALTER TABLE community_records ADD COLUMN publication TEXT REFERENCES community_case_publications(digest);
ALTER TABLE community_records ADD COLUMN classification TEXT NOT NULL DEFAULT '';
ALTER TABLE community_records ADD COLUMN sequence TEXT NOT NULL DEFAULT '';
CREATE INDEX community_records_sequence ON community_records(sequence, hidden) WHERE sequence <> '';

CREATE TABLE community_archived_links (
  record_id TEXT NOT NULL REFERENCES community_records(id),
  target_id TEXT NOT NULL REFERENCES community_records(id),
  relation TEXT NOT NULL CHECK(relation IN ('related', 'supersedes')),
  PRIMARY KEY(record_id, target_id, relation),
  CHECK(record_id <> target_id)
);

CREATE TRIGGER apply_community_case_publication
AFTER INSERT ON community_case_publications
BEGIN
  INSERT INTO community_cases(id,title,board,model,symptoms,created_at,status,publication)
  SELECT json_extract(value,'$.id'),json_extract(value,'$.title'),json_extract(value,'$.board'),
    json_extract(value,'$.model'),json_extract(value,'$.symptoms'),json_extract(value,'$.createdAt'),
    json_extract(value,'$.status'),NEW.digest
  FROM json_each(NEW.payload,'$.cases') WHERE 1
  ON CONFLICT(id) DO NOTHING;

  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM json_each(NEW.payload,'$.cases') item
    JOIN community_cases c ON c.id = json_extract(item.value,'$.id')
    WHERE c.publication IS NULL OR c.hidden <> 0
      OR c.title <> json_extract(item.value,'$.title') OR c.board <> json_extract(item.value,'$.board')
      OR c.model <> json_extract(item.value,'$.model') OR c.symptoms <> json_extract(item.value,'$.symptoms')
      OR c.created_at <> json_extract(item.value,'$.createdAt') OR c.status <> json_extract(item.value,'$.status')
  ) THEN RAISE(ABORT, 'Public case conflicts with the reviewed case') END;

  INSERT INTO community_records(id,case_id,kind,title,notes,code,source,related_id,relation,created_at,classification,sequence,publication)
  SELECT json_extract(value,'$.id'),json_extract(value,'$.caseId'),json_extract(value,'$.kind'),
    json_extract(value,'$.title'),json_extract(value,'$.notes'),json_extract(value,'$.code'),
    json_extract(value,'$.source'),NULL,'',json_extract(value,'$.createdAt'),
    json_extract(value,'$.classification'),json_extract(value,'$.sequence'),NEW.digest
  FROM json_each(NEW.payload,'$.records');

  INSERT INTO community_archived_links(record_id,target_id,relation)
  SELECT json_extract(value,'$.recordId'),json_extract(value,'$.targetId'),json_extract(value,'$.relation')
  FROM json_each(NEW.payload,'$.links');

  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM json_each(NEW.payload,'$.links') item
    JOIN community_records source ON source.id = json_extract(item.value,'$.recordId')
    JOIN community_records target ON target.id = json_extract(item.value,'$.targetId')
    WHERE source.case_id <> target.case_id OR target.publication IS NULL
  ) THEN RAISE(ABORT, 'Archived evidence must link to a record of the same case') END;
END;
