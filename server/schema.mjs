// Additive, idempotent upgrades preserve letters, images, review state and audit history.
const upgrades=new WeakMap();
export async function ensureLetterSchema(db) {
  if(!upgrades.has(db)) {
    const work=(async()=>{
      const columns=async()=>new Set((await db.prepare('PRAGMA table_info(letters)').all()).results.map(row=>row.name));
      const existing=await columns();
      const additions=[['region',"ALTER TABLE letters ADD COLUMN region TEXT NOT NULL DEFAULT ''"],['submission_type',"ALTER TABLE letters ADD COLUMN submission_type TEXT NOT NULL DEFAULT 'letter' CHECK(submission_type IN ('letter','artwork'))"]];
      for(const [name,sql] of additions) {
        if(existing.has(name))continue;
        try {await db.prepare(sql).run();}
        catch(error){if(!(await columns()).has(name))throw error;}
      }
    })();
    upgrades.set(db,work);
  }
  try {await upgrades.get(db);}catch(error){upgrades.delete(db);throw error;}
}
