// Offline, one time. Do not print credentials or include them in the Pages build.
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { events } from '../server/fan-events.mjs';

const dir = new URL('../.letters-local/',import.meta.url);
const secretFile = new URL('fan-cloudflare.env',dir);
const stationFile = new URL('hangzhou-links.txt',dir);
const event = events.find(entry=>entry.id==='hangzhou-01');
const content = JSON.parse(await readFile(new URL('../events/hangzhou/content.json',import.meta.url),'utf8'));
await mkdir(dir,{recursive:true,mode:0o700});
const keys = event.spots.map(()=>randomBytes(16).toString('hex'));
try {
  await writeFile(secretFile,
    'FAN_ID_SECRET='+randomBytes(32).toString('hex')+'\n'+event.keys+'='+keys.join(',')+'\n',
    {flag:'wx',mode:0o600});
} catch(error) {
  if (error.code!=='EEXIST') throw error;
  console.log('沿用已有密钥，不会覆盖。');
}
const codes = (await readFile(secretFile,'utf8')).split('\n').find(row=>row.startsWith(event.keys+'=')).split('=')[1].split(',');
if (codes.length!==event.spots.length || codes.some(code=>!/^[a-f0-9]{32}$/.test(code))) throw Error('点位配置不完整。');
const links = event.spots.map((spot,i)=>{
  const url = new URL(event.path,'https://aircans.top');
  url.search = new URLSearchParams({spot,k:codes[i]});
  return content.spots.find(s=>s.id===spot).name+'  '+url.href;
});
await writeFile(stationFile,links.join('\n')+'\n',{mode:0o600});
console.log('部署配置及点位链接已存入 .letters-local/，未上传。');
