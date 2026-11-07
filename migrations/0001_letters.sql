PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS letters (
  id TEXT PRIMARY KEY,
  request_key TEXT NOT NULL UNIQUE,
  fingerprint TEXT NOT NULL,
  nickname TEXT NOT NULL,
  message TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('music','moments','wishes')),
  image_key TEXT,
  image_type TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','hidden')),
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewed_by TEXT,
  reason TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  consent_version TEXT NOT NULL DEFAULT '2026-11-07'
);
CREATE INDEX IF NOT EXISTS letters_status_date ON letters(status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS letters_category_status ON letters(category, status, created_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  letter_id TEXT NOT NULL REFERENCES letters(id),
  actor TEXT NOT NULL,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_letter ON audit_log(letter_id, id DESC);
CREATE TRIGGER IF NOT EXISTS letters_capacity BEFORE INSERT ON letters
WHEN (SELECT count(*) FROM letters) >= 1000
BEGIN SELECT RAISE(ABORT, 'LETTER_CAPACITY'); END;
CREATE TRIGGER IF NOT EXISTS letters_audit AFTER UPDATE OF status ON letters
WHEN OLD.status != NEW.status
BEGIN
  INSERT INTO audit_log(letter_id, actor, from_status, to_status, reason, created_at)
  VALUES(NEW.id, NEW.reviewed_by, OLD.status, NEW.status, NEW.reason, NEW.reviewed_at);
END;
CREATE TABLE IF NOT EXISTS reviewers (
  email TEXT PRIMARY KEY,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reviewer_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL,
  active INTEGER NOT NULL, actor TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS reviewer_added AFTER INSERT ON reviewers
BEGIN INSERT INTO reviewer_audit(email,active,actor,created_at) VALUES(NEW.email,NEW.active,NEW.updated_by,NEW.updated_at); END;
CREATE TRIGGER IF NOT EXISTS reviewer_changed AFTER UPDATE ON reviewers
BEGIN INSERT INTO reviewer_audit(email,active,actor,created_at) VALUES(NEW.email,NEW.active,NEW.updated_by,NEW.updated_at); END;
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
