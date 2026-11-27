import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createD1} from '../scripts/local-storage.mjs';
import {handleRequest} from '../server/letters.mjs';
import {handleVoice,byteRange} from '../server/voice.mjs';
const schema=await readFile(new URL('../setup/cloudflare-voice-database.sql',import.meta.url),'utf8');
const authSchema=await readFile(new URL('../setup/cloudflare-new-database.sql',import.meta.url),'utf8');
const origin='https://voice-test.example.com';
function fixture(){const db=createD1(':memory:',schema),authDB=createD1(':memory:',authSchema),objects=new Map();const closeVoice=db.close;db.close=()=>{closeVoice();authDB.close();};const env={DB:authDB,PHOTOS:{get:async()=>null},VOICE_DB:db,RATE_LIMIT_SALT:'test',OWNER_EMAIL:'owner@example.com',VOICE_FILES:{async put(k,b){objects.set(k,b);},async delete(k){objects.delete(k);},async get(k,o){const bytes=objects.get(k);return bytes?{body:o?.range?bytes.slice(o.range.offset,o.range.offset+o.range.length):bytes}:null;}}};return {env,db,objects};}
function call(env,path,options={},owner=false){const headers=new Headers(options.headers);if(options.method==='POST'){headers.set('Origin',origin);headers.set('X-Air-Voice','1');}return handleVoice(new Request(origin+'/api/voice/'+path,{...options,headers}),env,owner?{email:env.OWNER_EMAIL}:null);}
function form(visibility='public',key=crypto.randomUUID()){const f=new FormData();for(const [k,v]of Object.entries({nickname:'<b>测试</b>',message:'附言',durationMs:'1000',requestKey:key,visibility,nameMode:'anonymous'}))f.set(k,v);const bytes=new Uint8Array(44);bytes.set(new TextEncoder().encode('RIFF'),0);bytes.set(new TextEncoder().encode('WAVE'),8);f.set('audio',new Blob([bytes],{type:'audio/wav'}),'test.wav');return f;}
async function review(env,id,action,version){return call(env,'admin/messages/'+id,{method:'POST',body:JSON.stringify({action,version})},true);}
test('config reports missing bindings and schema',async()=>{const r=await call({},'config');const d=await r.json();assert.equal(d.available,false);assert.deepEqual(d.missing,['VOICE_DB','VOICE_FILES','RATE_LIMIT_SALT']);});
test('moderation, anonymity, ranges, revocation and idempotency',async()=>{const {env,db,objects}=fixture();try{const key=crypto.randomUUID();const response=await call(env,'messages',{method:'POST',body:form('public',key)});assert.equal(response.status,201);const {id}=await response.json();assert.equal((await call(env,'audio/'+id)).status,404);assert.equal((await (await call(env,'messages')).json()).rows.length,0);assert.equal((await call(env,'messages',{method:'POST',body:form('public',key)})).status,200);assert.equal(objects.size,1);assert.equal((await review(env,id,'publish',1)).status,400);assert.equal((await review(env,id,'approve',1)).status,200);assert.equal((await review(env,id,'publish',1)).status,409);assert.equal((await review(env,id,'publish',2)).status,200);const rows=(await (await call(env,'messages')).json()).rows;assert.equal(rows[0].nickname,'热气球');assert.equal(rows[0].audio_key,undefined);const audio=await call(env,'audio/'+id,{headers:{Range:'bytes=4-9'}});assert.equal(audio.status,206);assert.equal((await audio.arrayBuffer()).byteLength,6);assert.equal(audio.headers.get('content-range'),'bytes 4-9/44');assert.equal((await call(env,'audio/'+id,{headers:{Range:'bytes=90-100'}})).status,416);assert.equal((await call(env,'audio/'+id,{method:'HEAD'})).headers.get('content-length'),'44');assert.equal((await review(env,id,'hide',3)).status,200);assert.equal((await call(env,'audio/'+id)).status,404);assert.equal((await db.prepare('SELECT count(*) AS n FROM voice_audit_log').first()).n,3);}finally{db.close();}});
test('private cannot publish; admin endpoints need identity; cross-origin blocked',async()=>{const {env,db}=fixture();try{const {id}=await (await call(env,'messages',{method:'POST',body:form('private')})).json();await review(env,id,'approve',1);assert.equal((await review(env,id,'publish',2)).status,400);assert.notEqual((await call(env,'admin/messages')).status,200);assert.notEqual((await call(env,'admin/audio/'+id)).status,200);const result=await handleVoice(new Request(origin+'/api/voice/messages',{method:'POST',headers:{Origin:'https://evil.example','X-Air-Voice':'1'},body:form()}),env);assert.equal(result.status,403);const badOwner=await handleVoice(new Request(origin+'/api/voice/admin/messages'),env,{email:'intruder@example.com'});assert.equal(badOwner.status,403);}finally{db.close();}});
test('size, media and duration validation; rate limiting',async()=>{const {env,db,objects}=fixture();try{let f=form();f.set('durationMs','20001');assert.equal((await call(env,'messages',{method:'POST',body:f})).status,400);f=form();f.set('audio',new Blob(['<html>not audio here</html>']),'evil.html');assert.equal((await call(env,'messages',{method:'POST',body:f})).status,415);f=form();f.set('audio',new Blob([new Uint8Array(5*1024*1024+1)]),'big.wav');assert.equal((await call(env,'messages',{method:'POST',body:f})).status,400);assert.equal(objects.size,0);for(let i=0;i<7;i++)await call(env,'messages',{method:'POST',body:form()});assert.equal((await call(env,'messages',{method:'POST',body:form()})).status,429);}finally{db.close();}});
test('database failure cleans uploaded object',async()=>{const {env,db,objects}=fixture();try{db.exec("CREATE TRIGGER fail_insert BEFORE INSERT ON voice_messages BEGIN SELECT RAISE(ABORT,'fail'); END;");assert.equal((await call(env,'messages',{method:'POST',body:form()})).status,500);assert.equal(objects.size,0);}finally{db.close();}});
test('suffix range and malformed range',()=>{assert.deepEqual(byteRange('bytes=-10',44),{offset:34,length:10});assert.throws(()=>byteRange('bytes=1-2,4-5',44));assert.throws(()=>byteRange('bytes=-0',44));});

async function accountCall(env,path,data,cookie,local){
  return handleRequest(new Request(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Air-Admin':'1',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(data)}),env,local);
}
test('voice uses existing password login, first-password restriction, reviewer revocation and audit identity',async()=>{
  const {env,db}=fixture();
  try{
    const owner={email:env.OWNER_EMAIL},email='reviewer@example.com';
    const oldPassword='initial-test-password-12345',password='changed-test-password-67890';
    assert.equal((await accountCall(env,'/api/admin/reviewers',{email,active:1},null,owner)).status,200);
    assert.equal((await accountCall(env,'/api/admin/accounts',{action:'save',email,username:'voice-reviewer',password:oldPassword},null,owner)).status,200);
    let login=await accountCall(env,'/api/auth/login',{username:'voice-reviewer',password:oldPassword});
    let cookie=login.headers.get('set-cookie').split(';')[0];
    assert.equal((await call(env,'admin/messages',{headers:{Cookie:cookie}})).status,403);
    assert.equal((await accountCall(env,'/api/auth/password',{currentPassword:oldPassword,password},cookie)).status,200);
    login=await accountCall(env,'/api/auth/login',{username:'voice-reviewer',password});
    cookie=login.headers.get('set-cookie').split(';')[0];
    assert.equal((await call(env,'admin/messages',{headers:{Cookie:cookie}})).status,200);
    const {id}=await (await call(env,'messages',{method:'POST',body:form()})).json();
    assert.equal((await call(env,'admin/audio/'+id,{headers:{Cookie:cookie}})).status,200);
    assert.equal((await call(env,'admin/messages/'+id,{method:'POST',headers:{Cookie:cookie},body:JSON.stringify({action:'approve',version:1})})).status,200);
    assert.equal((await call(env,'admin/messages/'+id,{method:'POST',headers:{Cookie:cookie},body:JSON.stringify({action:'publish',version:2})})).status,200);
    const history=await (await call(env,'admin/messages/'+id+'/history',{headers:{Cookie:cookie}})).json();
    assert.equal(history.results[0].actor,email);assert.equal(history.results[0].action,'publish');
    await accountCall(env,'/api/admin/reviewers',{email,active:0},null,owner);
    for(const path of ['admin/messages','admin/audio/'+id,'admin/messages/'+id+'/history'])assert.equal((await call(env,path,{headers:{Cookie:cookie}})).status,401);
    assert.equal((await call(env,'admin/messages/'+id,{method:'POST',headers:{Cookie:cookie},body:JSON.stringify({action:'hide',version:3})})).status,401);
  }finally{db.close();}
});
test('voice approval filters, history and reopening do not write to letters database',async()=>{
 const {env,db}=fixture();try{
  const {id}=await (await call(env,'messages',{method:'POST',body:form()})).json();
  await review(env,id,'approve',1);
  let data=await (await call(env,'admin/messages?status=approved&publication=ready',{},true)).json();assert.equal(data.total,1);assert.equal(data.counts.approved,1);
  await review(env,id,'publish',2);await review(env,id,'hide',3);
  data=await (await call(env,'admin/messages?status=approved&publication=withdrawn',{},true)).json();assert.equal(data.rows[0].ever_published,1);
  data=await (await call(env,'admin/messages?status=approved&publication=ready',{},true)).json();assert.equal(data.total,0);
  await review(env,id,'reject',4);await review(env,id,'pending',5);
  data=await (await call(env,'admin/messages?status=pending',{},true)).json();assert.equal(data.total,1);assert.equal(data.rows[0].published,0);
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM letters').first()).n,0);
  assert.equal((await call(env,'admin/messages?publication=invalid',{},true)).status,400);
  assert.equal((await call(env,'admin/messages/'+id,{method:'POST',body:'null'},true)).status,400);
 }finally{db.close();}
});
test('existing Access bridge session works for voice and logout invalidates playback',async()=>{
 const {env,db}=fixture();try{
  const response=await handleRequest(new Request(origin+'/api/auth/access'),env,{email:env.OWNER_EMAIL});
  const cookie=response.headers.get('set-cookie').split(';')[0].replace('air_admin_local=','__Host-air_admin=');
  assert.equal((await call(env,'admin/messages',{headers:{Cookie:cookie}})).status,200);
  await accountCall(env,'/api/auth/logout',{},cookie);
  assert.equal((await call(env,'admin/messages',{headers:{Cookie:cookie}})).status,401);
 }finally{db.close();}
});
function withSignature(visibility='public',key=crypto.randomUUID()){
 const f=form(visibility,key),bytes=new Uint8Array(20);bytes.set([137,80,78,71,13,10,26,10]);f.set('signature',new Blob([bytes],{type:'image/png'}),'signature.png');return f;
}
test('signature follows voice publication and cannot leak through direct URLs',async()=>{
 const {env,db,objects}=fixture();try{
  const key=crypto.randomUUID();const response=await call(env,'messages',{method:'POST',body:withSignature('public',key)});assert.equal(response.status,201);const {id}=await response.json();assert.equal(objects.size,2);
  assert.equal((await call(env,'signatures/'+id)).status,404);
  const image=await call(env,'admin/signatures/'+id,{},true);assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/png');assert.equal((await image.arrayBuffer()).byteLength,20);
  assert.match(image.headers.get('cache-control'),/no-store/);
  const listing=await (await call(env,'admin/messages',{},true)).json();assert.equal(listing.rows[0].signatureUrl,'/api/voice/admin/signatures/'+id);assert.equal(listing.rows[0].object_key,undefined);
  await call(env,'messages',{method:'POST',body:withSignature('public',key)});assert.equal(objects.size,2);
  await review(env,id,'approve',1);assert.equal((await call(env,'signatures/'+id)).status,404);
  await review(env,id,'publish',2);assert.equal((await call(env,'signatures/'+id)).status,200);
  assert.equal((await call(env,'signatures/'+id,{method:'HEAD'})).headers.get('content-length'),'20');
  assert.equal((await (await call(env,'messages')).json()).rows[0].signatureUrl,'/api/voice/signatures/'+id);
  await review(env,id,'hide',3);assert.equal((await call(env,'signatures/'+id)).status,404);
  const privateID=(await (await call(env,'messages',{method:'POST',body:withSignature('private')})).json()).id;await review(env,privateID,'approve',1);assert.equal((await review(env,privateID,'publish',2)).status,400);assert.equal((await call(env,'signatures/'+privateID)).status,404);
 }finally{db.close();}
});
test('invalid, duplicate and oversized signatures reject before storing any objects',async()=>{
 const {env,db,objects}=fixture();try{
  let f=form();f.set('signature',new Blob(['<svg onload="x">anything</svg>'],{type:'image/png'}));assert.equal((await call(env,'messages',{method:'POST',body:f})).status,415);
  f=withSignature();f.append('signature',new Blob(['extra']));assert.equal((await call(env,'messages',{method:'POST',body:f})).status,400);
  f=form();f.set('signature',new Blob([new Uint8Array(524289)]));assert.equal((await call(env,'messages',{method:'POST',body:f})).status,400);
  assert.equal(objects.size,0);
 }finally{db.close();}
});
test('signature upload and database failures roll back the whole submission',async()=>{
 const {env,db,objects}=fixture();try{
  const put=env.VOICE_FILES.put;env.VOICE_FILES.put=async(k,b)=>{if(k.endsWith('-signature'))throw Error('storage failure');return put(k,b);};
  assert.equal((await call(env,'messages',{method:'POST',body:withSignature()})).status,500);assert.equal(objects.size,0);
  env.VOICE_FILES.put=put;db.exec("CREATE TRIGGER fail_signature BEFORE INSERT ON voice_signatures BEGIN SELECT RAISE(ABORT,'failure'); END;");
  assert.equal((await call(env,'messages',{method:'POST',body:withSignature()})).status,500);
  assert.equal(objects.size,0);assert.equal((await db.prepare('SELECT count(*) AS n FROM voice_messages').first()).n,0);
 }finally{db.close();}
});
test('older voice databases gain signatures without changing previous records',async()=>{
 const {env,db}=fixture();const old=createD1(':memory:',schema.split('-- Optional signature')[0]);env.VOICE_DB=old;
 try{
  const id=crypto.randomUUID();await old.prepare("INSERT INTO voice_messages(id,request_key,nickname,audio_key,audio_type,audio_bytes,duration_ms,consent_version) VALUES (?,?,?,'voice/old','audio/wav',44,1000,'v1')").bind(id,id,'保留原录音').run();
  const config=await (await call(env,'config')).json();assert.equal(config.available,true);
  assert.equal((await old.prepare('SELECT nickname FROM voice_messages WHERE id=?').bind(id).first()).nickname,'保留原录音');
  const listing=await (await call(env,'admin/messages',{},true)).json();assert.equal(listing.rows[0].signatureUrl,null);
  assert.equal((await old.prepare('SELECT count(*) AS n FROM voice_signatures').first()).n,0);
 }finally{old.close();db.close();}
});

test('20-second submission boundary and config; old longer recordings remain readable',async()=>{
 const {env,db}=fixture();try{
  assert.equal((await (await call(env,'config')).json()).maxDurationMs,20000);
  const f=form();f.set('durationMs','20000');const r=await call(env,'messages',{method:'POST',body:f});assert.equal(r.status,201);const {id}=await r.json();
  await db.prepare('UPDATE voice_messages SET duration_ms=60000 WHERE id=?').bind(id).run();
  await review(env,id,'approve',1);await review(env,id,'publish',2);
  assert.equal((await (await call(env,'messages')).json()).rows[0].duration_ms,60000);
  assert.equal((await call(env,'audio/'+id)).status,200);
 }finally{db.close();}
});
