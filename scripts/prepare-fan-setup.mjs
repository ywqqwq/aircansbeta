// Verify offline QR / NFC links. Do not log codes or publish this directory.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { events } from '../server/fan-events.mjs';

const dir = new URL('../.letters-local/',import.meta.url);
const event = events.find(entry=>entry.id==='hangzhou-01');
const {spots} = JSON.parse(await readFile(new URL('../events/hangzhou/content.json',import.meta.url),'utf8'));
const lines = (await readFile(new URL('hangzhou-links.txt',dir),'utf8')).trim().split(/\r?\n/);
if (lines.length!==event.spots.length || new Set(event.hashes).size!==lines.length)
  throw Error('杭州点位数量不匹配或短码重复。');
const preview = lines.map((line,index)=>{
  const name = spots.find(s=>s.id===event.spots[index])?.name;
  const match = line.match(/^(.+?)\s+https:\/\/hz\.aircans\.top\/([A-Za-z0-9]{16})$/);
  if (!match || match[1]!==name || createHash('sha256').update(match[2]).digest('hex')!==event.hashes[index])
    throw Error('杭州链接与活动配置不匹配，请检查原始文件。');
  return name+'  https://fan-test.aircansbeta.pages.dev'+event.path+'s/'+match[2];
});
await writeFile(new URL('fan-test-links.txt',dir),preview.join('\n')+'\n',{mode:0o600});
console.log('已核对杭州点位，预览链接已保存至 .letters-local/fan-test-links.txt。');
