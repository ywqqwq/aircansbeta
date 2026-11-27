// Local-only voice preview. Never deployed or imported by Pages Functions.
import { createServer } from 'node:http';
import { mkdir,readFile,writeFile,unlink } from 'node:fs/promises';
import { resolve,join } from 'node:path';
import { Readable } from 'node:stream';
import { createD1 } from './local-storage.mjs';
import { isPublicPath } from './public-files.mjs';
import { handleVoice } from '../server/voice.mjs';
const root=resolve(import.meta.dirname,'..'),dir=join(root,'.voice-local');await mkdir(dir,{recursive:true});
const db=createD1(join(dir,'voice.sqlite'),'',[{name:'voice-v1',sql:await readFile(join(root,'setup/cloudflare-voice-database.sql'),'utf8')}]);
const filename=key=>{if(!/^voice\/[a-f0-9-]+$/.test(key))throw Error('Invalid key');return join(dir,key.replace('/','-'));};
const files={async put(key,bytes){await writeFile(filename(key),bytes);},async get(key,options){try{let body=await readFile(filename(key));if(options?.range)body=body.subarray(options.range.offset,options.range.offset+options.range.length);return {body};}catch(e){if(e.code==='ENOENT')return null;throw e;}},async delete(key){await unlink(filename(key));}};
const env={VOICE_DB:db,VOICE_FILES:files,RATE_LIMIT_SALT:'local-only',OWNER_EMAIL:'local@example.invalid',ACCESS_TEAM_DOMAIN:'local',ACCESS_AUD:'local'};
const port=Number(process.env.VOICE_PORT||4185);
createServer(async(req,res)=>{try{const url=new URL(req.url,`http://127.0.0.1:${port}`);let response;if(url.pathname.startsWith('/api/voice/')){const init={method:req.method,headers:req.headers};if(!['GET','HEAD'].includes(req.method)){init.body=Readable.toWeb(req);init.duplex='half';}response=await handleVoice(new Request(url,init),env,{email:env.OWNER_EMAIL});}else{const path=decodeURIComponent(url.pathname==='/'?'/voice.html':url.pathname).slice(1);if(!isPublicPath(path))response=new Response('Not found',{status:404});else{const type=path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':path.endsWith('.js')?'text/javascript':'application/octet-stream';response=new Response(await readFile(join(root,path)),{headers:{'Content-Type':type+';charset=utf-8','Cache-Control':'no-store'}});}}res.writeHead(response.status,Object.fromEntries(response.headers));if(req.method==='HEAD'||!response.body)res.end();else Readable.fromWeb(response.body).pipe(res);}catch{res.writeHead(500);res.end('Local preview error');}}).listen(port,'127.0.0.1',()=>console.log(`Voice preview: http://127.0.0.1:${port}/voice.html (local admin bypass, loopback only)`));
