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
const env = {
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
      response = await handleRequest(request,env,{email:env.OWNER_EMAIL});
    } else {
      let path = decodeURIComponent(url.pathname).replace(/^\//,'');
      if (!path) path = 'index.html'; if (path === 'admin' || path === 'admin/') path = 'admin/index.html';
      if (!['GET','HEAD'].includes(incoming.method) || !isPublicPath(path)) response = new Response('Not found',{status:404});
      else {
        try { response = new Response(incoming.method === 'HEAD' ? null : await readFile(join(root,path)),{headers:{'Content-Type':mime[extname(path)] || 'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}}); }
        catch { response = new Response('Not found',{status:404}); }
      }
    }
    outgoing.writeHead(response.status,Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing); else outgoing.end();
  } catch { const response = json({error:'本地服务请求失败。'},500); outgoing.writeHead(500,Object.fromEntries(response.headers)); outgoing.end(await response.text()); }
});
server.listen(port,'127.0.0.1',() => console.log(`本地寄语预览 http://127.0.0.1:${port}/#messages\n管理后台 http://127.0.0.1:${port}/admin/\n仅监听本机；测试数据保存在 .letters-local/，不会上传。`));
process.on('SIGINT',() => server.close(() => { env.DB.close(); process.exit(0); }));
