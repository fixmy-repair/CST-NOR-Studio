ALTER TABLE community_records ADD COLUMN soc_temperature_c REAL
  CHECK(soc_temperature_c IS NULL OR (kind = 'log' AND soc_temperature_c BETWEEN -273.15 AND 255.99));

ALTER TABLE community_records ADD COLUMN ambient_temperature_c REAL
  CHECK(ambient_temperature_c IS NULL OR (kind = 'log' AND ambient_temperature_c BETWEEN -273.15 AND 255.99));

CREATE TRIGGER apply_reviewed_uart_temperatures
AFTER INSERT ON community_records
WHEN NEW.publication IS NOT NULL AND NEW.kind = 'log'
BEGIN
  UPDATE community_records
  SET soc_temperature_c = item.value->>'socTemperatureC',
      ambient_temperature_c = item.value->>'ambientTemperatureC'
  FROM community_case_publications p, json_each(p.payload, '$.records') item
  WHERE p.digest = NEW.publication AND item.value->>'id' = NEW.id AND community_records.id = NEW.id;
END;
