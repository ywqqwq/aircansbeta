// Additive upgrade: existing recordings and their publication state are untouched.
const ready=new WeakMap();
export async function ensureVoiceSchema(db){
  if(!ready.has(db))ready.set(db,db.prepare(`CREATE TABLE IF NOT EXISTS voice_signatures (
    voice_id TEXT PRIMARY KEY NOT NULL REFERENCES voice_messages(id),
    object_key TEXT NOT NULL UNIQUE,
    content_type TEXT NOT NULL CHECK(content_type IN ('image/jpeg','image/png','image/webp')),
    size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 1 AND 524288)
  )`).run());
  try{await ready.get(db);}catch(error){ready.delete(db);throw error;}
}
