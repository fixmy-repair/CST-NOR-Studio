ALTER TABLE community_records ADD COLUMN measurements TEXT NOT NULL DEFAULT '[]'
  CHECK(json_valid(measurements) AND json_type(measurements) = 'array'
    AND json_array_length(measurements) <= 8 AND (kind = 'measurement' OR measurements = '[]'));

CREATE INDEX community_measurement_records ON community_records(case_id, created_at DESC, id)
  WHERE kind = 'measurement' AND hidden = 0;
