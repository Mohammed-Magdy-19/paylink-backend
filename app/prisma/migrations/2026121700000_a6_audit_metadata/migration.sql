ALTER TABLE audit_records
  ADD COLUMN actor_role VARCHAR(64) NOT NULL DEFAULT 'system',
  ADD COLUMN entity_type VARCHAR(64) NOT NULL DEFAULT 'unknown',
  ADD COLUMN entity_id VARCHAR(64) NOT NULL DEFAULT 'unknown',
  ADD COLUMN correlation_id VARCHAR(64);
