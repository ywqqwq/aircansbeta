-- Existing submissions already consented to public display in the previous form.
ALTER TABLE letters ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','private'));
ALTER TABLE letters ADD COLUMN name_mode TEXT NOT NULL DEFAULT 'nickname' CHECK(name_mode IN ('nickname','anonymous'));
ALTER TABLE letters ADD COLUMN anonymous_descriptor TEXT NOT NULL DEFAULT '';
CREATE INDEX letters_public_date ON letters(status,visibility,created_at DESC,id DESC);
