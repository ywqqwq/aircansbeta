// Offline only. Verify the original NFC links before producing preview links.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { events } from '../server/fan-events.mjs';

const dir = new URL('../.letters-local/',import.meta.url);
const event = events.find(entry=>entry.id==='hangzhou-01');
const lines = (await readFile(new URL('hangzhou-links.txt',dir),'utf8')).trim().split(/\r?\n/);
if (lines.length!==event.spots.length) throw Error('杭州点位数量不匹配。');
const preview = lines.map((line,index)=>{
  const url = new URL(line.split(/\s+/).at(-1));
  const code = url.searchParams.get('k') || '';
  if (url.origin!=='https://aircans.top' || url.pathname!==event.path ||
      url.searchParams.get('spot')!==event.spots[index] ||
      createHash('sha256').update(code).digest('hex')!==event.hashes[index])
    throw Error('杭州链接与活动配置不匹配，请检查原始文件。');
  return line.replace(url.origin,'https://fan-test.aircansbeta.pages.dev');
});
await writeFile(new URL('fan-test-links.txt',dir),preview.join('\n')+'\n',{mode:0o600});
console.log('已核对杭州点位，预览链接已保存至 .letters-local/fan-test-links.txt。');
