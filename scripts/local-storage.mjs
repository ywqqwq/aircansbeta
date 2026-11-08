import { DatabaseSync } from 'node:sqlite';
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';

export function createD1(filename, schema, migrations = []) {
  const sqlite = new DatabaseSync(filename);
  sqlite.exec(schema);
  sqlite.exec('CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)');
  for (const {name,sql} of migrations) {
    if (sqlite.prepare('SELECT name FROM local_migrations WHERE name=?').get(name)) continue;
    sqlite.exec('BEGIN');
    try {
      sqlite.exec(sql);
      sqlite.prepare('INSERT INTO local_migrations(name) VALUES (?)').run(name);
      sqlite.exec('COMMIT');
    } catch (e) { sqlite.exec('ROLLBACK'); sqlite.close(); throw e; }
  }
  const batchExecute = new WeakMap();
  const prepare = (sql, args = []) => {const statement = {
    bind(...values) { return prepare(sql, values); },
    async first(column) { const row = sqlite.prepare(sql).get(...args) || null; return column && row ? row[column] : row; },
    async all() { return { results:sqlite.prepare(sql).all(...args), success:true }; },
    async run() { const result = sqlite.prepare(sql).run(...args); return { success:true,meta:{changes:Number(result.changes)} }; }
  };
    batchExecute.set(statement,()=>({results:sqlite.prepare(sql).all(...args),success:true}));
    return statement;
  };
  async function batch(statements) {
    sqlite.exec('BEGIN');
    try {
      const results=[];
      for(const statement of statements)results.push(batchExecute.get(statement)());
      sqlite.exec('COMMIT');return results;
    } catch(error) {sqlite.exec('ROLLBACK');throw error;}
  }
  return { prepare, batch, close:() => sqlite.close(), exec:sql => sqlite.exec(sql) };
}
export async function createR2(directory) {
  await mkdir(directory, { recursive:true });
  const filename = key => {
    if (!/^letters\/[0-9a-f-]+(?:-preview)?$/.test(key)) throw Error('Invalid object key');
    return join(directory, key.replace('/', '-'));
  };
  return {
    async put(key, bytes) { await writeFile(filename(key), new Uint8Array(bytes)); },
    async get(key) { try { return { body:await readFile(filename(key)) }; } catch(e) { if (e.code === 'ENOENT') return null; throw e; } },
    async delete(key) { try { await unlink(filename(key)); } catch(e) { if (e.code !== 'ENOENT') throw e; } }
  };
}
