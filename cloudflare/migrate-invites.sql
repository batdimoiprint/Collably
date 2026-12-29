-- Run once on a database created before managed invites.
ALTER TABLE devices ADD COLUMN role TEXT NOT NULL DEFAULT 'member';
ALTER TABLE devices ADD COLUMN revoked INTEGER;
CREATE TABLE IF NOT EXISTS invites (
  digest TEXT PRIMARY KEY,
  project TEXT NOT NULL,
  device TEXT NOT NULL,
  role TEXT NOT NULL,
  expires INTEGER NOT NULL,
  used INTEGER
);
CREATE INDEX IF NOT EXISTS pending ON invites(project,device);
