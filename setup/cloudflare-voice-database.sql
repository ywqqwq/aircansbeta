-- Run once in the NEW, empty voice_message D1 database (binding: VOICE_DB).
-- Audio bytes belong in the private R2 bucket bound as VOICE_FILES.
-- Voice APIs also create the optional signature table automatically for older databases.
-- The application must validate actual media, enforce duration/size limits,
-- and check approved + public + published=1 on EVERY public audio read.

CREATE TABLE voice_messages (
  id TEXT PRIMARY KEY NOT NULL,
  request_key TEXT NOT NULL UNIQUE,
  nickname TEXT NOT NULL CHECK(length(trim(nickname)) BETWEEN 1 AND 30),
  message TEXT NOT NULL DEFAULT '' CHECK(length(message) <= 1000),
  audio_key TEXT NOT NULL UNIQUE CHECK(length(audio_key) > 0),
  audio_type TEXT NOT NULL CHECK(length(audio_type) > 0),
  audio_bytes INTEGER NOT NULL CHECK(audio_bytes > 0),
  duration_ms INTEGER NOT NULL CHECK(duration_ms > 0),
  visibility TEXT NOT NULL DEFAULT 'private'
    CHECK(visibility IN ('public','private')),
  name_mode TEXT NOT NULL DEFAULT 'nickname'
    CHECK(name_mode IN ('nickname','anonymous')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending','approved','rejected','hidden')),
  published INTEGER NOT NULL DEFAULT 0 CHECK(published IN (0,1)),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
  consent_version TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  reviewed_at TEXT,
  reviewed_by TEXT,
  reason TEXT NOT NULL DEFAULT '',
  CHECK(published = 0 OR (status = 'approved' AND visibility = 'public'))
);

CREATE INDEX voice_messages_review
  ON voice_messages(status, created_at DESC, id DESC);
CREATE INDEX voice_messages_public
  ON voice_messages(status, visibility, published, created_at DESC, id DESC);

-- Append a review record in the same database batch as the review update.
CREATE TABLE voice_audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  voice_id TEXT NOT NULL REFERENCES voice_messages(id),
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  from_published INTEGER NOT NULL CHECK(from_published IN (0,1)),
  to_published INTEGER NOT NULL CHECK(to_published IN (0,1)),
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX voice_audit_message ON voice_audit_log(voice_id, id DESC);

-- Store hashed rate-limit identifiers, never raw IP addresses.
CREATE TABLE voice_rate_limits (
  key TEXT PRIMARY KEY NOT NULL,
  count INTEGER NOT NULL CHECK(count >= 0),
  expires_at INTEGER NOT NULL
);
CREATE INDEX voice_rate_limits_expiry ON voice_rate_limits(expires_at);

-- Optional signature metadata; bytes remain in VOICE_FILES alongside the audio.
CREATE TABLE IF NOT EXISTS voice_signatures (
  voice_id TEXT PRIMARY KEY NOT NULL REFERENCES voice_messages(id),
  object_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL CHECK(content_type IN ('image/jpeg','image/png','image/webp')),
  size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 1 AND 524288)
);
