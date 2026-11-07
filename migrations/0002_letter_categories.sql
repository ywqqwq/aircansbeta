-- Expand the category constraint while retaining letters and their audit history.
-- Run as one transaction (D1 migration runner or the local migration runner).
CREATE TABLE audit_log_backup AS SELECT * FROM audit_log;
DROP TABLE audit_log;
CREATE TABLE letters_expanded (
  id TEXT PRIMARY KEY,
  request_key TEXT NOT NULL UNIQUE,
  fingerprint TEXT NOT NULL,
  nickname TEXT NOT NULL,
  message TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('music','moments','wishes','free','tour')),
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
INSERT INTO letters_expanded SELECT * FROM letters;
DROP TABLE letters;
ALTER TABLE letters_expanded RENAME TO letters;
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  letter_id TEXT NOT NULL REFERENCES letters(id),
  actor TEXT NOT NULL,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
INSERT INTO audit_log SELECT * FROM audit_log_backup;
DROP TABLE audit_log_backup;
CREATE INDEX audit_letter ON audit_log(letter_id, id DESC);
CREATE INDEX letters_status_date ON letters(status, created_at DESC, id DESC);
CREATE INDEX letters_category_status ON letters(category, status, created_at DESC, id DESC);
CREATE TRIGGER letters_capacity BEFORE INSERT ON letters
WHEN (SELECT count(*) FROM letters) >= 1000
BEGIN SELECT RAISE(ABORT, 'LETTER_CAPACITY'); END;
CREATE TRIGGER letters_audit AFTER UPDATE OF status ON letters
WHEN OLD.status != NEW.status
BEGIN
  INSERT INTO audit_log(letter_id, actor, from_status, to_status, reason, created_at)
  VALUES(NEW.id, NEW.reviewed_by, OLD.status, NEW.status, NEW.reason, NEW.reviewed_at);
END;
