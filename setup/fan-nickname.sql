-- 仅用于已有四张表、尚未增加 nickname 的歌迷库。共用 D1 只执行一次。
ALTER TABLE fan_profiles ADD COLUMN nickname TEXT COLLATE NOCASE
  CHECK (nickname IS NULL OR (length(nickname) BETWEEN 2 AND 16 AND nickname = trim(nickname)));
CREATE UNIQUE INDEX IF NOT EXISTS fan_nickname_unique ON fan_profiles(nickname);
