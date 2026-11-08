// Additive, idempotent upgrade for existing dashboard-created D1 databases.
// Cache per binding; on a cold start verify before any queries using the new column.
const upgrades=new WeakMap();
export async function ensureRegionColumn(db) {
  if(!upgrades.has(db)) {
    const work=(async()=>{
      const hasColumn=async()=> (await db.prepare('PRAGMA table_info(letters)').all()).results.some(row=>row.name==='region');
      if(await hasColumn())return;
      try {await db.prepare("ALTER TABLE letters ADD COLUMN region TEXT NOT NULL DEFAULT ''").run();}
      catch(error) {if(!await hasColumn())throw error;} // Another isolate may have completed it.
    })();
    upgrades.set(db,work);
  }
  try {await upgrades.get(db);}catch(error){upgrades.delete(db);throw error;}
}
