import { ensureVoiceSchema } from './voice-schema.mjs';
import { requireAdmin } from './admin-auth.mjs';

const MAX_BYTES=5*1024*1024, MAX_MS=60000, MAX_SIGNATURE=512*1024;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
async function bounded(request,max){
  if(Number(request.headers.get('content-length'))>max)throw fail(413,'提交内容过大，请缩小音频或签名图片。');
  const reader=request.body?.getReader();if(!reader)throw fail(400,'提交内容为空。');
  const chunks=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw fail(413,'提交内容过大。');}chunks.push(value);}
  const out=new Uint8Array(size);let offset=0;for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.length;}return out;
}
export function audioType(bytes){
  const text=(a,b)=>new TextDecoder().decode(bytes.slice(a,b));
  if(bytes.length<16)return null;
  if(bytes[0]===0x1a&&bytes[1]===0x45&&bytes[2]===0xdf&&bytes[3]===0xa3)return 'audio/webm';
  if(text(4,8)==='ftyp')return 'audio/mp4';
  if(text(0,4)==='OggS')return 'audio/ogg';
  if(text(0,4)==='RIFF'&&text(8,12)==='WAVE')return 'audio/wav';
  if(text(0,3)==='ID3'||(bytes[0]===255&&(bytes[1]&0xe0)===0xe0))return 'audio/mpeg';
  return null;
}
function signatureType(bytes){
  if(bytes.length<12)return null;
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
  if([137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return 'image/png';
  const text=(a,b)=>new TextDecoder().decode(bytes.slice(a,b));
  return text(0,4)==='RIFF'&&text(8,12)==='WEBP'?'image/webp':null;
}
function missing(env){return ['VOICE_DB','VOICE_FILES','RATE_LIMIT_SALT'].filter(key=>!env[key]);}
async function rateLimit(request,env){
  const ip=request.headers.get('CF-Connecting-IP')||'unknown';
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(env.RATE_LIMIT_SALT+':voice:'+ip));
  const digest=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  const hour=Math.floor(Date.now()/3600000),key=hour+':'+digest;
  const row=await env.VOICE_DB.prepare('INSERT INTO voice_rate_limits(key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count').bind(key,(hour+2)*3600).first();
  if(row.count>10)throw fail(429,'提交太频繁，请稍后再试（每小时最多 10 次）。');
  await env.VOICE_DB.prepare('DELETE FROM voice_rate_limits WHERE expires_at < ?').bind(Math.floor(Date.now()/1000)).run();
}
async function submit(request,env){
  if(missing(env).length)throw fail(503,'语音上传尚未配置完成。');
  await rateLimit(request,env);
  const contentType=request.headers.get('content-type')||'';
  if(!contentType.startsWith('multipart/form-data'))throw fail(415,'请使用语音投稿表单。');
  let form;try{form=await new Response(await bounded(request,MAX_BYTES+MAX_SIGNATURE+16000),{headers:{'Content-Type':contentType}}).formData();}catch(e){if(e.status)throw e;throw fail(400,'无法读取投稿。');}
  const str=key=>typeof form.get(key)==='string'?form.get(key).trim():'';
  const nickname=str('nickname'),message=str('message'),requestKey=str('requestKey');
  const visibility=str('visibility'),nameMode=str('nameMode'),duration=Number(str('durationMs'));
  if(!uuid.test(requestKey)||!nickname||[...nickname].length>30||[...message].length>1000)throw fail(400,'请填写 1～30 字昵称，附言最多 1000 字。');
  if(!['public','private'].includes(visibility)||!['nickname','anonymous'].includes(nameMode))throw fail(400,'请选择公开方式。');
  if(!Number.isInteger(duration)||duration<=0||duration>MAX_MS)throw fail(400,'录音应为 60 秒以内。');
  if(str('website'))throw fail(400,'投稿未通过验证。');
  const files=form.getAll('audio'),file=files[0];
  if(files.length!==1||typeof file==='string'||!file?.size||file.size>MAX_BYTES)throw fail(400,'请添加一条 5 MB 以内的录音。');
  const bytes=new Uint8Array(await file.arrayBuffer()),type=audioType(bytes);
  if(!type)throw fail(415,'支持 M4A、MP3、WebM、OGG 或 WAV 音频。');
  const signatures=form.getAll('signature');let signature=null,signatureMime=null;
  if(signatures.length>1)throw fail(400,'手写签名最多上传一张。');
  if(signatures.length){
    const image=signatures[0];
    if(typeof image==='string'||!image?.size||image.size>MAX_SIGNATURE)throw fail(400,'手写签名请使用 0.5 MB 以内的图片。');
    signature=new Uint8Array(await image.arrayBuffer());signatureMime=signatureType(signature);
    if(!signatureMime)throw fail(415,'手写签名支持 JPG、PNG 或 WebP 图片。');
  }
  const existing=await env.VOICE_DB.prepare('SELECT id FROM voice_messages WHERE request_key=?').bind(requestKey).first();
  if(existing)return json({ok:true,id:existing.id});
  const id=crypto.randomUUID(),key='voice/'+id,signatureKey=key+'-signature';
  try{
    await env.VOICE_FILES.put(key,bytes,{httpMetadata:{contentType:type}});
    if(signature)await env.VOICE_FILES.put(signatureKey,signature,{httpMetadata:{contentType:signatureMime}});
    const statements=[env.VOICE_DB.prepare('INSERT INTO voice_messages(id,request_key,nickname,message,audio_key,audio_type,audio_bytes,duration_ms,visibility,name_mode,consent_version) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(id,requestKey,nickname,message,key,type,bytes.length,duration,visibility,nameMode,'voice-2026-11-v2')];
    if(signature)statements.push(env.VOICE_DB.prepare('INSERT INTO voice_signatures(voice_id,object_key,content_type,size_bytes) VALUES (?,?,?,?)').bind(id,signatureKey,signatureMime,signature.length));
    await env.VOICE_DB.batch(statements);
  }catch(error){
    // Only remove files once a database read confirms this upload was not committed.
    const saved=await env.VOICE_DB.prepare('SELECT id FROM voice_messages WHERE request_key=?').bind(requestKey).first();
    if(saved?.id!==id){await env.VOICE_FILES.delete(key);if(signature)await env.VOICE_FILES.delete(signatureKey);}
    if(saved)return json({ok:true,id:saved.id});
    throw error;
  }
  return json({ok:true,id},201);
}
async function list(env,url,isAdmin){
  const offset=Math.max(0,Math.min(100000,Number.parseInt(url.searchParams.get('offset')||'0',10)||0));
  const ever="EXISTS(SELECT 1 FROM voice_audit_log a WHERE a.voice_id=voice_messages.id AND a.to_published=1)";
  const filters=[],args=[];
  if(isAdmin){
    const status=url.searchParams.get('status'),publication=url.searchParams.get('publication')||'all';
    if(status&&!['pending','approved','rejected','hidden'].includes(status))throw fail(400,'审核状态无效。');
    if(status){filters.push('status=?');args.push(status);}
    const states={all:'1=1',ready:`visibility='public' AND published=0 AND NOT ${ever}`,published:'published=1',withdrawn:`visibility='public' AND published=0 AND ${ever}`,private:"visibility='private'"};
    if(!Object.hasOwn(states,publication))throw fail(400,'公开状态无效。');
    if(publication!=='all')filters.push("status='approved'",states[publication]);
  }else filters.push("status='approved'","visibility='public'",'published=1');
  const where=filters.length?' WHERE '+filters.join(' AND '):'';
  const fields=isAdmin?`id,nickname,message,duration_ms,status,visibility,name_mode,published,version,created_at,reason,reviewed_by,reviewed_at,${ever} AS ever_published`:"id,CASE WHEN name_mode='anonymous' THEN '热气球' ELSE nickname END AS nickname,message,duration_ms,created_at";
  const {results}=await env.VOICE_DB.prepare(`SELECT ${fields},EXISTS(SELECT 1 FROM voice_signatures s WHERE s.voice_id=voice_messages.id) AS has_signature FROM voice_messages${where} ORDER BY created_at DESC,id DESC LIMIT 21 OFFSET ?`).bind(...args,offset).all();
  const extra={};
  if(isAdmin){
    extra.total=(await env.VOICE_DB.prepare(`SELECT COUNT(*) AS n FROM voice_messages${where}`).bind(...args).first()).n;
    extra.counts=Object.fromEntries((await env.VOICE_DB.prepare('SELECT status,COUNT(*) AS n FROM voice_messages GROUP BY status').all()).results.map(r=>[r.status,r.n]));
  }
  return json({...extra,rows:results.slice(0,20).map(({has_signature,...row})=>({...row,signatureUrl:has_signature?`/api/voice/${isAdmin?'admin/':''}signatures/${row.id}`:null,audioUrl:`/api/voice/${isAdmin?'admin/':''}audio/${row.id}`})),nextOffset:results.length>20?offset+20:null});
}
async function review(request,env,id,actor){
  let data;try{data=JSON.parse(new TextDecoder().decode(await bounded(request,8000)));}catch(e){if(e.status)throw e;throw fail(400,'审核格式不正确。');}
  if(!data||typeof data!=='object'||Array.isArray(data))throw fail(400,'审核格式不正确。');
  const row=await env.VOICE_DB.prepare('SELECT * FROM voice_messages WHERE id=?').bind(id).first();
  if(!row)throw fail(404,'录音不存在。');
  if(!Number.isInteger(data.version)||data.version!==row.version)throw fail(409,'内容已更新，请刷新后重试。');
  if(!['approve','publish','hide','reject','pending'].includes(data.action))throw fail(400,'审核操作无效。');
  if(data.action==='publish'&&(row.visibility!=='public'||row.status!=='approved'))throw fail(400,'只能公开已收录且投稿者允许公开的录音。');
  const status=data.action==='pending'?'pending':data.action==='reject'?'rejected':data.action==='approve'?'approved':row.status;
  const published=data.action==='publish'?1:0,reason=String(data.reason||'').slice(0,500),time=new Date().toISOString();
  const result=await env.VOICE_DB.batch([
    env.VOICE_DB.prepare('INSERT INTO voice_audit_log(voice_id,actor,action,from_status,to_status,from_published,to_published,reason,created_at) SELECT id,?,?,status,?,published,?,?,? FROM voice_messages WHERE id=? AND version=?').bind(actor,data.action,status,published,reason,time,id,row.version),
    env.VOICE_DB.prepare('UPDATE voice_messages SET status=?,published=?,reason=?,reviewed_at=?,reviewed_by=?,version=version+1 WHERE id=? AND version=? RETURNING id').bind(status,published,reason,time,actor,id,row.version)
  ]);
  if(!result[1].results?.length)throw fail(409,'内容已更新，请刷新后重试。');
  return json({ok:true});
}
export function byteRange(value,size){
  if(!value)return null;
  const match=/^bytes=(\d*)-(\d*)$/.exec(value);
  if(!match||(!match[1]&&!match[2]))throw fail(416,'无效的播放范围。');
  const start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]));
  const end=match[1]?(match[2]?Math.min(size-1,Number(match[2])):size-1):size-1;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=size)throw fail(416,'无效的播放范围。');
  return {offset:start,length:end-start+1};
}
async function audio(request,env,id,isAdmin){
  const row=await env.VOICE_DB.prepare('SELECT audio_key,audio_type,audio_bytes,status,visibility,published FROM voice_messages WHERE id=?').bind(id).first();
  if(!row||(!isAdmin&&(row.status!=='approved'||row.visibility!=='public'||row.published!==1)))throw fail(404,'录音不存在或未公开。');
  let range;try{range=byteRange(request.headers.get('range'),row.audio_bytes);}catch(e){return new Response(null,{status:416,headers:{'Content-Range':`bytes */${row.audio_bytes}`,'Cache-Control':'no-store'}});}
  const headers={'Content-Type':row.audio_type,'Content-Length':String(range?.length||row.audio_bytes),'Accept-Ranges':'bytes','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Disposition':'inline'};
  if(range)headers['Content-Range']=`bytes ${range.offset}-${range.offset+range.length-1}/${row.audio_bytes}`;
  if(request.method==='HEAD')return new Response(null,{status:range?206:200,headers});
  const object=await env.VOICE_FILES.get(row.audio_key,range?{range}:undefined);
  if(!object)throw fail(404,'录音文件不存在。');
  return new Response(object.body,{status:range?206:200,headers});
}
async function signatureImage(request,env,id,isAdmin){
  const row=await env.VOICE_DB.prepare('SELECT s.object_key,s.content_type,s.size_bytes,v.status,v.visibility,v.published FROM voice_signatures s JOIN voice_messages v ON v.id=s.voice_id WHERE v.id=?').bind(id).first();
  if(!row||(!isAdmin&&(row.status!=='approved'||row.visibility!=='public'||row.published!==1)))throw fail(404,'签名不存在或未公开。');
  const headers={'Content-Type':row.content_type,'Content-Length':String(row.size_bytes),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
  if(request.method==='HEAD')return new Response(null,{headers});
  const object=await env.VOICE_FILES.get(row.object_key);if(!object)throw fail(404,'签名文件不存在。');
  return new Response(object.body,{headers});
}
export async function handleVoice(request,env,local=null){
  try{
    const url=new URL(request.url),path=url.pathname,method=request.method;
    if(!['GET','HEAD','POST'].includes(method))throw fail(405,'不支持的请求。');
    if(method==='POST'&&(request.headers.get('origin')!==url.origin||request.headers.get('X-Air-Voice')!=='1'))throw fail(403,'请从本站提交。');
    if(path==='/api/voice/config'&&method==='GET'){
      const absent=missing(env);let schemaReady=false;
      if(env.VOICE_DB)try{await ensureVoiceSchema(env.VOICE_DB);await env.VOICE_DB.prepare('SELECT id FROM voice_messages LIMIT 1').all();await env.VOICE_DB.prepare('SELECT id FROM voice_audit_log LIMIT 1').all();await env.VOICE_DB.prepare('SELECT key FROM voice_rate_limits LIMIT 1').all();schemaReady=true;}catch{}
      return json({available:!absent.length&&schemaReady,missing:absent,schemaReady,maxBytes:MAX_BYTES,maxDurationMs:MAX_MS,maxSignatureBytes:MAX_SIGNATURE,adminConfigured:!!(env.DB&&env.OWNER_EMAIL),adminUrl:'/admin/#voice'});
    }
    if(!env.VOICE_DB||!env.VOICE_FILES)throw fail(503,'语音数据库或文件存储尚未绑定。');
    await ensureVoiceSchema(env.VOICE_DB);
    const isAdmin=path.startsWith('/api/voice/admin/');let actor;
    if(isAdmin)actor=(await requireAdmin(request,env,local)).email;
    if(path==='/api/voice/messages'&&method==='POST')return await submit(request,env);
    if((path==='/api/voice/messages'||path==='/api/voice/admin/messages')&&method==='GET')return await list(env,url,isAdmin);
    const match=path.match(/^\/api\/voice\/(?:admin\/)?audio\/([a-f0-9-]+)$/);
    if(match&&['GET','HEAD'].includes(method))return await audio(request,env,match[1],isAdmin);
    const signature=path.match(/^\/api\/voice\/(?:admin\/)?signatures\/([a-f0-9-]+)$/);
    if(signature&&['GET','HEAD'].includes(method))return await signatureImage(request,env,signature[1],isAdmin);
    const history=path.match(/^\/api\/voice\/admin\/messages\/([a-f0-9-]+)\/history$/);
    if(history&&method==='GET')return json(await env.VOICE_DB.prepare('SELECT actor,action,from_status,to_status,from_published,to_published,reason,created_at FROM voice_audit_log WHERE voice_id=? ORDER BY id DESC').bind(history[1]).all());
    const edit=path.match(/^\/api\/voice\/admin\/messages\/([a-f0-9-]+)$/);
    if(edit&&method==='POST')return await review(request,env,edit[1],actor);
    throw fail(404,'接口不存在。');
  }catch(e){return json({error:e.status?e.message:'语音服务暂不可用，请检查建表是否完成或稍后重试。'},e.status||500);}
}
