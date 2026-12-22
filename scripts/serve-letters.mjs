import { handleFan } from '../server/fans.mjs';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, extname } from 'node:path';
import { createD1, createR2 } from './local-storage.mjs';
import { isPublicPath } from './public-files.mjs';
import { handleRequest, json } from '../server/letters.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = Number(process.env.LETTERS_PORT || 4178);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid LETTERS_PORT');
const directory = join(root,'.letters-local');
await mkdir(directory,{recursive:true});
const localCodes = ['localDemoPoint01','localDemoPoint02','localDemoPoint03'];
const previewBar = `<div style="position:relative;background:#fffdf4f5;display:flex;align-items:center;justify-content:center;gap:12px;padding:10px 0;color:#264d65;font-size:13px">
本机扫码测试 ${localCodes.map((code,i)=>`<a style="padding:6px 10px;border-radius:16px;color:white;background:#24546b" href="/events/hangzhou/s/${code}">第 ${i+1} 站</a>`).join('')}</div>`;
const env = {
  FAN_DB:createD1(join(directory,'fans.sqlite'),'',[
    {name:'fans_v1',sql:await readFile(join(root,'setup/fan-database.sql'),'utf8')},
    {name:'fans_nickname',sql:await readFile(join(root,'setup/fan-nickname.sql'),'utf8')}
  ]),
  DB:createD1(join(directory,'letters.sqlite'),await readFile(join(root,'migrations/0001_letters.sql'),'utf8'),[{name:'0002_letter_categories',sql:await readFile(join(root,'migrations/0002_letter_categories.sql'),'utf8')},{name:'0003_letter_privacy',sql:await readFile(join(root,'migrations/0003_letter_privacy.sql'),'utf8')}]),
  PHOTOS:await createR2(join(directory,'photos')),
  OWNER_EMAIL:'owner@aircans.test', RATE_LIMIT_SALT:'loopback-preview-only'
};
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server = createServer(async (incoming,outgoing) => {
  try {
    if (![ `127.0.0.1:${port}`,`localhost:${port}` ].includes(incoming.headers.host)) { outgoing.writeHead(403); outgoing.end('Loopback only'); return; }
    const url = new URL(incoming.url,`http://${incoming.headers.host}`);
    let response;
    if (url.pathname.startsWith('/api/')) {
      const request = new Request(url, {method:incoming.method, headers:incoming.headers, ...(!['GET','HEAD'].includes(incoming.method) ? {body:Readable.toWeb(incoming),duplex:'half'} : {})});
      response = url.pathname.startsWith('/api/fan/') ? await handleFan(request,env,{local:true,localCodes}) : await handleRequest(request,env,{email:env.OWNER_EMAIL});
    } else {
      let path = decodeURIComponent(url.pathname).replace(/^\//,'');
      if (path === 'events/hangzhou') { outgoing.writeHead(302,{Location:'/events/hangzhou/'+url.search}); outgoing.end(); return; }
      if (path === 'events/hangzhou/' || /^events\/hangzhou\/s\/[^/]+$/.test(path)) path='events/hangzhou/index.html';
      if (!path) path = 'index.html'; if (path === 'admin' || path === 'admin/') path = 'admin/index.html';
      if (!['GET','HEAD'].includes(incoming.method) || !isPublicPath(path)) response = new Response('Not found',{status:404});
      else {
        try {
          let payload = incoming.method === 'HEAD' ? null : await readFile(join(root,path));
          if (payload && path==='events/hangzhou/index.html' && !url.searchParams.has('demo'))
            payload = payload.toString().replace('</main>', '</main>'+previewBar);
          response = new Response(payload,{headers:{'Content-Type':mime[extname(path)] || 'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}}); }
        catch { response = new Response('Not found',{status:404}); }
      }
    }
    outgoing.writeHead(response.status,Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing); else outgoing.end();
  } catch { const response = json({error:'本地服务请求失败。'},500); outgoing.writeHead(500,Object.fromEntries(response.headers)); outgoing.end(await response.text()); }
});
server.listen(port,'127.0.0.1',() => console.log(`我的足迹 http://127.0.0.1:${port}/#me\n杭州扫码测试 http://127.0.0.1:${port}/events/hangzhou/\n本地寄语预览 http://127.0.0.1:${port}/#messages\n管理后台 http://127.0.0.1:${port}/admin/\n仅监听本机；测试数据保存在 .letters-local/，不会上传。`));
process.on('SIGINT',() => server.close(() => { env.DB.close(); env.FAN_DB.close(); process.exit(0); }));
