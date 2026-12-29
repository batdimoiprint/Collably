CREATE TABLE IF NOT EXISTS devices (
  digest TEXT PRIMARY KEY,
  project TEXT NOT NULL,
  device TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  revoked INTEGER,
  UNIQUE(project, device)
);
CREATE TABLE IF NOT EXISTS invites (
  digest TEXT PRIMARY KEY,
  project TEXT NOT NULL,
  device TEXT NOT NULL,
  role TEXT NOT NULL,
  expires INTEGER NOT NULL,
  used INTEGER
);
CREATE INDEX IF NOT EXISTS pending ON invites(project,device);
CREATE TABLE IF NOT EXISTS messages (
  seq INTEGER PRIMARY KEY,
  id TEXT UNIQUE NOT NULL,
  project TEXT NOT NULL,
  recipient TEXT,
  payload TEXT NOT NULL,
  task TEXT,
  status TEXT,
  UNIQUE(project,task,status)
);
CREATE INDEX IF NOT EXISTS inbox ON messages(project,recipient,seq);
