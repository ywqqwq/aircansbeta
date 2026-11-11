import { cp, mkdir, readFile, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { publicFiles } from './public-files.mjs';
import './build-lyrics-engine.mjs';

const root = fileURLToPath(new URL('../',import.meta.url)), output = join(root,'.site');
await mkdir(output,{recursive:true});
// Only copy a fixed public file list and tracked assets. Never publish the repo root:
// it contains local SQLite data, server sources, migrations, and maintenance material.
const assets = execFileSync('git',['ls-files','-z','assets'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean);
const files = [...publicFiles,...assets];
const allowed = new Set(files);
async function verify(directory,prefix='') {
  for (const item of await readdir(directory,{withFileTypes:true})) {
    const path = prefix + item.name;
    if (item.isDirectory()) await verify(join(directory,item.name),path+'/');
    else if (!allowed.has(path)) throw Error(`Unexpected file in .site: ${path}. Use a clean staging directory before deployment.`);
  }
}
await verify(output);
for (const file of files) { await mkdir(dirname(join(output,file)),{recursive:true}); await cp(join(root,file),join(output,file)); }
const html = await readFile(join(output,'index.html'),'utf8');
for (const match of html.matchAll(/(?:src|href)="([^"#]+\.(?:js|css))(?:\?[^\"]*)?"/g)) {
  if (!allowed.has(match[1])) throw Error(`Missing public dependency: ${match[1]}`);
}
console.log(`Prepared ${files.length} public files in .site. Pages Functions remain in functions/ at the repository root.`);
