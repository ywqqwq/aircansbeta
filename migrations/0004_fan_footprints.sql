-- Independent of the staff login and letters tables. A guest has no credential.
CREATE TABLE IF NOT EXISTS fan_profiles (
  id TEXT PRIMARY KEY,
  credential TEXT UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS fan_sessions (
  digest TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES fan_profiles(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS fan_expiry ON fan_sessions(expires_at);
CREATE INDEX IF NOT EXISTS fan_owner ON fan_sessions(owner);
CREATE TABLE IF NOT EXISTS fan_checkins (
  owner TEXT NOT NULL REFERENCES fan_profiles(id) ON DELETE CASCADE,
  event TEXT NOT NULL,
  spot TEXT NOT NULL,
  arrived INTEGER NOT NULL,
  PRIMARY KEY (owner,event,spot)
);
CREATE TABLE IF NOT EXISTS fan_finishes (
  owner TEXT NOT NULL REFERENCES fan_profiles(id) ON DELETE CASCADE,
  event TEXT NOT NULL,
  position INTEGER NOT NULL,
  completed INTEGER NOT NULL,
  PRIMARY KEY (owner,event),
  UNIQUE (event,position)
);
CREATE TABLE IF NOT EXISTS fan_limits (
  bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS fan_limit_expiry ON fan_limits(expires_at);
