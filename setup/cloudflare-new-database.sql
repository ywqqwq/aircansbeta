-- 仅在全新、空白的 D1 数据库执行一次。不要用于已有数据的数据库。
-- 等价于 migrations/0001、0002、0003，已包含迁移记录。

CREATE TABLE letters (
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
  consent_version TEXT NOT NULL DEFAULT '2026-11-07',
  visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','private')),
  name_mode TEXT NOT NULL DEFAULT 'nickname' CHECK(name_mode IN ('nickname','anonymous')),
  anonymous_descriptor TEXT NOT NULL DEFAULT ''
);
CREATE INDEX letters_status_date ON letters(status, created_at DESC, id DESC);
CREATE INDEX letters_category_status ON letters(category, status, created_at DESC, id DESC);
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  letter_id TEXT NOT NULL REFERENCES letters(id),
  actor TEXT NOT NULL,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX audit_letter ON audit_log(letter_id, id DESC);
CREATE TRIGGER letters_capacity BEFORE INSERT ON letters
WHEN (SELECT count(*) FROM letters) >= 1000
BEGIN SELECT RAISE(ABORT, 'LETTER_CAPACITY'); END;
CREATE TRIGGER letters_audit AFTER UPDATE OF status ON letters
WHEN OLD.status != NEW.status
BEGIN
  INSERT INTO audit_log(letter_id, actor, from_status, to_status, reason, created_at)
  VALUES(NEW.id, NEW.reviewed_by, OLD.status, NEW.status, NEW.reason, NEW.reviewed_at);
END;
CREATE TABLE reviewers (
  email TEXT PRIMARY KEY,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE reviewer_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL,
  active INTEGER NOT NULL, actor TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TRIGGER reviewer_added AFTER INSERT ON reviewers
BEGIN INSERT INTO reviewer_audit(email,active,actor,created_at) VALUES(NEW.email,NEW.active,NEW.updated_by,NEW.updated_at); END;
CREATE TRIGGER reviewer_changed AFTER UPDATE ON reviewers
BEGIN INSERT INTO reviewer_audit(email,active,actor,created_at) VALUES(NEW.email,NEW.active,NEW.updated_by,NEW.updated_at); END;
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL
);

ALTER TABLE letters ADD COLUMN ever_published INTEGER NOT NULL DEFAULT 0 CHECK(ever_published IN (0,1));
ALTER TABLE letters ADD COLUMN published INTEGER CHECK(published IN (0,1));
ALTER TABLE letters ADD COLUMN booklet_consent INTEGER NOT NULL DEFAULT 0 CHECK(booklet_consent IN (0,1));
ALTER TABLE letters ADD COLUMN preview_key TEXT;
ALTER TABLE letters ADD COLUMN preview_type TEXT;
ALTER TABLE letters ADD COLUMN region TEXT NOT NULL DEFAULT '';
ALTER TABLE letters ADD COLUMN submission_type TEXT NOT NULL DEFAULT 'letter' CHECK(submission_type IN ('letter','artwork'));
CREATE INDEX letters_public_date ON letters(status,visibility,created_at DESC,id DESC);
CREATE TABLE d1_migrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE,
  applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
);
INSERT INTO d1_migrations(name) VALUES
  ('0001_letters.sql'),
  ('0002_letter_categories.sql'),
  ('0003_letter_privacy.sql');
