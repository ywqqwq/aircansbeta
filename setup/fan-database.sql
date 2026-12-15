-- Aircans 新建歌迷库专用。只在 aircans-fans 中没有 fan_* 表时初始化。
-- 请勿与上版九表脚本叠加执行。无需执行寄语库或语音库的建表脚本。
CREATE TABLE fan_profiles (
  id TEXT PRIMARY KEY NOT NULL,
  credential TEXT UNIQUE,
  display_name TEXT CHECK(display_name IS NULL OR length(trim(display_name)) BETWEEN 1 AND 24),
  created_at INTEGER NOT NULL
);

CREATE TABLE fan_sessions (
  digest TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES fan_profiles(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX fan_sessions_user ON fan_sessions(user_id);
CREATE INDEX fan_sessions_expiry ON fan_sessions(expires_at);

CREATE TABLE fan_checkins (
  user_id TEXT NOT NULL REFERENCES fan_profiles(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  spots TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(spots) AND json_type(spots)='object'),
  completed_at INTEGER,
  rank INTEGER CHECK(rank IS NULL OR rank > 0),
  PRIMARY KEY (user_id,event_id),
  UNIQUE(event_id,rank),
  CHECK((completed_at IS NULL) = (rank IS NULL))
);

CREATE TABLE fan_name_rules (
  term TEXT NOT NULL CHECK(length(trim(term))>0),
  match_mode TEXT NOT NULL CHECK(match_mode IN ('exact','contains')),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  PRIMARY KEY(term,match_mode)
);

INSERT INTO fan_name_rules(term,match_mode,enabled) VALUES
  ('艾热','exact',1),
  ('air','exact',1),
  ('艾热air','exact',1),
  ('艾热本人','exact',1),
  ('管理员','exact',1),
  ('站长','exact',1),
  ('客服','exact',1),
  ('官方','exact',1),
  ('aircans','exact',1),
  ('艾热官方','contains',1),
  ('官方艾热','contains',1),
  ('艾热工作室','contains',1),
  ('air官方','contains',1),
  ('air工作室','contains',1),
  ('aircans官方','contains',1),
  ('本站管理员','contains',1),
  ('官方客服','contains',1),
  ('加微信买票','contains',1),
  ('加微购票','contains',1),
  ('博彩开户','contains',1),
  ('代抢门票','contains',1),
  ('高价收票','contains',1);

SELECT (SELECT COUNT(*) FROM sqlite_schema WHERE type='table' AND name GLOB 'fan_*') AS fan_tables,
       (SELECT COUNT(*) FROM fan_name_rules) AS name_rules;
