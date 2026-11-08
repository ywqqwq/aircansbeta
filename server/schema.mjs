// Additive, idempotent upgrades preserve letters, images, review state and audit history.
const upgrades=new WeakMap();
export async function ensureLetterSchema(db) {
  if(!upgrades.has(db)) {
    const work=(async()=>{
      const columns=async()=>new Set((await db.prepare('PRAGMA table_info(letters)').all()).results.map(row=>row.name));
      const existing=await columns();
      const additions=[['ever_published',"ALTER TABLE letters ADD COLUMN ever_published INTEGER NOT NULL DEFAULT 0 CHECK(ever_published IN (0,1))"],['published',"ALTER TABLE letters ADD COLUMN published INTEGER CHECK(published IN (0,1))"],['booklet_consent',"ALTER TABLE letters ADD COLUMN booklet_consent INTEGER NOT NULL DEFAULT 0 CHECK(booklet_consent IN (0,1))"],['preview_key',"ALTER TABLE letters ADD COLUMN preview_key TEXT"],['preview_type',"ALTER TABLE letters ADD COLUMN preview_type TEXT"],['region',"ALTER TABLE letters ADD COLUMN region TEXT NOT NULL DEFAULT ''"],['submission_type',"ALTER TABLE letters ADD COLUMN submission_type TEXT NOT NULL DEFAULT 'letter' CHECK(submission_type IN ('letter','artwork'))"]];
      for(const [name,sql] of additions) {
        if(existing.has(name))continue;
        try {await db.prepare(sql).run();}
        catch(error){if(!(await columns()).has(name))throw error;}
      }
      // Recover historical publication from current state and existing moderation history.
      await db.prepare(`UPDATE letters SET ever_published=1 WHERE ever_published=0 AND
        ((status='approved' AND visibility='public' AND COALESCE(published,1)=1) OR status='hidden' OR
         EXISTS (SELECT 1 FROM audit_log a WHERE a.letter_id=letters.id AND
           (a.reason LIKE '收录并公开%' OR a.reason LIKE '公开：1 → 0%' OR a.reason LIKE '公开：0 → 1%')))`).run();
      await db.prepare(`CREATE TRIGGER IF NOT EXISTS letters_publication_audit AFTER UPDATE OF published,booklet_consent ON letters
        WHEN OLD.status = NEW.status AND (COALESCE(OLD.published,1) != COALESCE(NEW.published,1) OR OLD.booklet_consent != NEW.booklet_consent)
        BEGIN INSERT INTO audit_log(letter_id,actor,from_status,to_status,reason,created_at)
        VALUES(NEW.id,NEW.reviewed_by,OLD.status,NEW.status,
          '公开：' || COALESCE(OLD.published,1) || ' → ' || COALESCE(NEW.published,1) || '；入册用途确认：' || OLD.booklet_consent || ' → ' || NEW.booklet_consent || '。' || NEW.reason,NEW.reviewed_at); END`).run();
    })();
    upgrades.set(db,work);
  }
  try {await upgrades.get(db);}catch(error){upgrades.delete(db);throw error;}
}
