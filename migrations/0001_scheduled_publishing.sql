-- Safe additive migration: existing content remains untouched.
CREATE TABLE IF NOT EXISTS schema_migrations (
  name TEXT PRIMARY KEY,
  applied_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_drafts_scheduled_status ON drafts(status, scheduled_at);
INSERT OR IGNORE INTO schema_migrations(name) VALUES ('0001_scheduled_publishing');
