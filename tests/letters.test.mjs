import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createD1 } from '../scripts/local-storage.mjs';
import { handleRequest } from '../server/letters.mjs';
import { ensureLetterSchema } from '../server/schema.mjs';
import { verifyAccess } from '../server/auth.mjs';
import { isPublicPath } from '../scripts/public-files.mjs';

const schema = await readFile(new URL('../migrations/0001_letters.sql',import.meta.url),'utf8');
const categoryMigration = await readFile(new URL('../migrations/0002_letter_categories.sql',import.meta.url),'utf8');
const privacyMigration = await readFile(new URL('../migrations/0003_letter_privacy.sql',import.meta.url),'utf8');
const origin = 'https://aircans.test';
const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64'));
function fixture(t) {
  const db = createD1(':memory:',schema,[{name:'0002_letter_categories',sql:categoryMigration},{name:'0003_letter_privacy',sql:privacyMigration}]), images = new Map();
  t.after(() => db.close());
  return { images, env:{ DB:db, OWNER_EMAIL:'owner@example.com', RATE_LIMIT_SALT:'test-salt', PHOTOS:{ async put(key,value) {images.set(key,value);},async get(key) {return images.has(key) ? {body:images.get(key)} : null;},async delete(key) {images.delete(key);} } } };
}
function post(overrides = {}, image = png, key = crypto.randomUUID()) {
  const form = new FormData();
  for (const [name,value] of Object.entries({visibility:'public',nameMode:'nickname',nickname:'测试昵称',message:'这是一条仅用于测试的寄语。',category:'music',requestKey:key,...overrides})) form.append(name,value);
  if (image) form.append('image',new Blob([image],{type:'image/png'}),'photo.png');
  return new Request(`${origin}/api/letters`,{method:'POST',headers:{Origin:origin},body:form});
}
const get = (path,headers={}) => new Request(`${origin}${path}`,{headers});
const mutation = (path,body,method='PATCH',headers={}) => new Request(`${origin}${path}`,{method,headers:{Origin:origin,'Content-Type':'application/json','X-Air-Admin':'1',...headers},body:JSON.stringify(body)});
const owner = {email:'owner@example.com'};
async function body(response, expected=200) { const data = await response.json(); assert.equal(response.status,expected,JSON.stringify(data)); return data; }

test('pending text/photo remain private; approval publishes; hiding removes both; history is atomic',async t => {
  const {env,images} = fixture(t);
  const receipt = await body(await handleRequest(post(),env,owner),201);
  assert.equal(images.size,1);
  assert.equal((await body(await handleRequest(get('/api/letters'),env))).total,0);
  assert.equal((await handleRequest(get(`/api/images/${receipt.id}`),env)).status,404);
  assert.equal((await handleRequest(get(`/api/admin/images/${receipt.id}`),env,owner)).status,200);
  const pending = await body(await handleRequest(get('/api/admin/letters'),env,owner));
  assert.equal(pending.letters[0].status,'pending');
  await body(await handleRequest(mutation(`/api/admin/letters/${receipt.id}`,{status:'approved',published:true,version:1}),env,owner));
  const publicList = await body(await handleRequest(get('/api/letters?status=pending'),env));
  assert.equal(publicList.total,1);
  for (const key of ['reviewed_by','reason','request_key','image_key','fingerprint','version']) assert.equal(key in publicList.letters[0],false);
  const photo = await handleRequest(get(`/api/images/${receipt.id}`),env);
  assert.equal(photo.status,200); assert.match(photo.headers.get('Cache-Control'),/private, no-cache/); assert.deepEqual(new Uint8Array(await photo.arrayBuffer()),png);
  await body(await handleRequest(mutation(`/api/admin/letters/${receipt.id}`,{status:'hidden',version:2,reason:'测试下架'}),env,owner));
  assert.equal((await handleRequest(get(`/api/images/${receipt.id}`),env)).status,404);
  assert.equal((await body(await handleRequest(get('/api/letters'),env))).total,0);
  const history = await body(await handleRequest(get(`/api/admin/letters/${receipt.id}/history`),env,owner));
  assert.equal(history.results.length,2); assert.equal(history.results[0].actor,owner.email); assert.equal(history.results[0].to_status,'hidden');
});
test('repeat request is idempotent and changed payload cannot overwrite a received letter',async t => {
  const {env,images} = fixture(t), key=crypto.randomUUID();
  const a = await body(await handleRequest(post({},png,key),env,owner),201);
  const b = await body(await handleRequest(post({},png,key),env,owner));
  assert.equal(a.id,b.id); assert.equal(images.size,1);
  await body(await handleRequest(post({message:'不同内容'},png,key),env,owner),409);
  assert.equal((await env.DB.prepare('SELECT count(*) n FROM letters').first()).n,1);
});
test('concurrent identical submissions produce one row and one owned photo',async t => {
  const {env,images}=fixture(t),key=crypto.randomUUID();
  const responses=await Promise.all([handleRequest(post({},png,key),env,owner),handleRequest(post({},png,key),env,owner)]);
  const values=await Promise.all(responses.map(r=>r.json()));
  assert.equal(values[0].id,values[1].id); assert.equal(images.size,1);
  const row=await env.DB.prepare('SELECT image_key FROM letters').first(); assert.ok(images.has(row.image_key));
});
test('server independently enforces Unicode length, request identity, one photo, image type and size',async t => {
  const {env}=fixture(t);
  await body(await handleRequest(post({message:'字'.repeat(1001)},null),env,owner),400);
  await body(await handleRequest(post({nickname:'名'.repeat(31)},null),env,owner),400);
  await body(await handleRequest(post({requestKey:'invalid'},null),env,owner),400);
  await body(await handleRequest(post({},new TextEncoder().encode('<svg>not a photo</svg>')),env,owner),400);
  await body(await handleRequest(post({},new Uint8Array(1024*1024+1)),env,owner),400);
  const form=new FormData(); for(const [k,v] of Object.entries({visibility:'public',nameMode:'nickname',nickname:'测试',message:'测试',category:'music',requestKey:crypto.randomUUID()})) form.append(k,v);
  form.append('image',new Blob([png],{type:'image/png'}),'a.png'); form.append('image',new Blob([png],{type:'image/png'}),'b.png');
  await body(await handleRequest(new Request(`${origin}/api/letters`,{method:'POST',headers:{Origin:origin},body:form}),env,owner),400);
  await body(await handleRequest(post({message:'😀'.repeat(1000)},null),env,owner),201);
});
test('cross-site submission and moderation fail; missing production configuration fails closed',async t => {
  const {env}=fixture(t);
  const request=post(); request.headers.set('Origin','https://evil.test');
  await body(await handleRequest(request,env,owner),403);
  await body(await handleRequest(post(),{...env,RATE_LIMIT_SALT:''}),503);
  const cfg=await body(await handleRequest(get('/api/config'),{...env,RATE_LIMIT_SALT:''})); assert.equal(cfg.available,false);
  await body(await handleRequest(get('/api/admin/letters'),env),503);
  await body(await handleRequest(mutation('/api/admin/letters/123',{status:'approved',published:true,version:1},'PATCH',{Origin:'https://evil.test'}),env,owner),403);
  await body(await handleRequest(mutation('/api/admin/letters/123',{},'PATCH',{'X-Air-Admin':'0'}),env,owner),403);
});
test('two moderators cannot overwrite one another and rejected/hidden rows require re-review',async t => {
  const {env}=fixture(t); const {id}=await body(await handleRequest(post({},null),env,owner),201);
  const results=await Promise.all([
    handleRequest(mutation(`/api/admin/letters/${id}`,{status:'approved',published:true,version:1}),env,owner),
    handleRequest(mutation(`/api/admin/letters/${id}`,{status:'rejected',version:1}),env,owner)
  ]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal((await env.DB.prepare('SELECT count(*) n FROM audit_log').first()).n,1);
  await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'approved',published:true,version:1}),env,owner),409);
});
test('owner grants/revokes reviewer; reviewers can export but cannot manage membership',async t => {
  const {env}=fixture(t),friend={email:'friend@example.com'};
  await body(await handleRequest(get('/api/admin/session'),env,friend),403);
  await body(await handleRequest(mutation('/api/admin/reviewers',{email:friend.email,active:1},'POST'),env,owner));
  assert.equal((await body(await handleRequest(get('/api/admin/session'),env,friend))).role,'reviewer');
  await body(await handleRequest(get('/api/admin/export'),env,friend));
  await body(await handleRequest(mutation('/api/admin/reviewers',{email:'other@example.com',active:1},'POST'),env,friend),403);
  const {id}=await body(await handleRequest(post({},null),env,owner),201);
  await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'rejected',version:1}),env,friend));
  await body(await handleRequest(mutation('/api/admin/reviewers',{email:friend.email,active:0},'POST'),env,owner));
  await body(await handleRequest(get('/api/admin/letters'),env,friend),403);
  await body(await handleRequest(get('/api/admin/export'),env,friend),403);
  assert.equal((await env.DB.prepare('SELECT count(*) n FROM reviewer_audit').first()).n,2);
});
test('database caps all submissions at 1000 and cleans the rejected upload',async t => {
  const {env,images}=fixture(t);
  for(let i=0;i<1000;i++) await env.DB.prepare('INSERT INTO letters(id,request_key,fingerprint,nickname,message,category,created_at) VALUES (?,?,?,?,?,?,?)').bind(String(i),String(i),'f','测试','测试','music','2026-11-07').run();
  await body(await handleRequest(post(),env,owner),409); assert.equal(images.size,0);
});
test('rate limits use an expiring anonymous key and fail beyond ten attempts',async t => {
  const {env}=fixture(t);
  for(let i=0;i<10;i++) await body(await handleRequest(post({message:''},null),env,owner),400);
  await body(await handleRequest(post({},null),env,owner),429);
  const row=await env.DB.prepare('SELECT * FROM rate_limits').first(); assert.match(row.key,/^[a-f0-9]{64}$/); assert.ok(row.expires_at>Date.now()/1000);
});
test('public pagination/category filtering and literal unsafe-looking text do not expose moderation fields',async t => {
  const {env}=fixture(t);
  for(let i=0;i<15;i++) await env.DB.prepare('INSERT INTO letters(id,request_key,fingerprint,nickname,message,category,status,created_at) VALUES (?,?,?,?,?,?,?,?)').bind(String(i),String(i),'f','<script>','<img onerror=alert(1)>','music','approved',new Date(10000+i).toISOString()).run();
  const first=await body(await handleRequest(get('/api/letters?category=music'),env));
  assert.equal(first.letters.length,12); assert.equal(first.nextOffset,12); assert.equal(first.total,15);
  const second=await body(await handleRequest(get('/api/letters?category=music&offset=12'),env)); assert.equal(second.letters.length,3); assert.equal(second.nextOffset,null);
  assert.equal(new Set([...first.letters,...second.letters].map(r=>r.id)).size,15);
  await body(await handleRequest(get('/api/letters?offset=-1'),env),400);
});
test('Access JWT requires trusted issuer, audience, signature and expiry; forged email headers do not work',async t => {
  const oldFetch=globalThis.fetch; t.after(()=>globalThis.fetch=oldFetch);
  const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const jwk=await crypto.subtle.exportKey('jwk',pair.publicKey); jwk.kid='letters-test';
  globalThis.fetch=async url=>{ assert.equal(url,'https://aircans-test.cloudflareaccess.com/cdn-cgi/access/certs'); return Response.json({keys:[jwk]}); };
  const env={ACCESS_TEAM_DOMAIN:'aircans-test.cloudflareaccess.com',ACCESS_AUD:'test-aud',OWNER_EMAIL:owner.email};
  const base={email:owner.email,iss:'https://aircans-test.cloudflareaccess.com',aud:['test-aud'],iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+300};
  async function jwt(payload) { const head=Buffer.from(JSON.stringify({alg:'RS256',kid:jwk.kid})).toString('base64url'),body=Buffer.from(JSON.stringify(payload)).toString('base64url'); const signature=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,new TextEncoder().encode(`${head}.${body}`)); return `${head}.${body}.${Buffer.from(signature).toString('base64url')}`; }
  const token=await jwt(base); assert.equal(await verifyAccess(get('/api/admin/session',{'Cf-Access-Jwt-Assertion':token}),env),owner.email);
  for(const change of [{exp:1},{aud:['wrong']},{iss:'https://evil.test'},{iat:Date.now()/1000+600}]) await assert.rejects(verifyAccess(get('/api/admin/session',{'Cf-Access-Jwt-Assertion':await jwt({...base,...change})}),env),e=>e.status===401);
  const parts=token.split('.'); parts[1]=Buffer.from(JSON.stringify({...base,email:'fake@example.com'})).toString('base64url');
  await assert.rejects(verifyAccess(get('/api/admin/session',{'Cf-Access-Jwt-Assertion':parts.join('.')}),env),e=>e.status===401);
  await assert.rejects(verifyAccess(get('/api/admin/session',{'Cf-Access-Authenticated-User-Email':owner.email}),env),e=>e.status===401);
});
test('production Turnstile is verified server-side against hostname and action',async t => {
  const {env}=fixture(t); env.TURNSTILE_SITE_KEY='site'; env.TURNSTILE_SECRET_KEY='secret';
  const oldFetch=globalThis.fetch; t.after(()=>globalThis.fetch=oldFetch);
  let value={success:true,hostname:'evil.test',action:'letter'},calls=0;
  globalThis.fetch=async(url,options)=>{calls++;assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify');assert.equal(options.body.get('secret'),'secret');return Response.json(value);};
  const config=await body(await handleRequest(get('/api/config'),env));
  assert.equal(config.turnstileRequired,true); assert.equal(config.siteKey,'site'); assert.equal('secretKey' in config,false);
  await body(await handleRequest(post({turnstileRequired:'false'},null),env),400);
  assert.equal(calls,0);
  await body(await handleRequest(post({turnstile:'token'},null),env),400);
  value={success:true,hostname:'aircans.test',action:'wrong'}; await body(await handleRequest(post({turnstile:'token'},null),env),400);
  value={success:true,hostname:'aircans.test',action:'letter'}; await body(await handleRequest(post({turnstile:'token'},null),env),201); assert.equal(calls,3);
});
test('production accepts submissions without Turnstile while preserving privacy, rate limits and admin authentication',async t => {
  const {env}=fixture(t), oldFetch=globalThis.fetch;
  t.after(()=>globalThis.fetch=oldFetch);
  globalThis.fetch=async()=>{throw Error('Turnstile must not be called when unconfigured');};
  const config=await body(await handleRequest(get('/api/config'),env));
  assert.equal(config.local,false); assert.equal(config.available,true); assert.equal(config.turnstileRequired,false); assert.equal(config.siteKey,null);
  const {id}=await body(await handleRequest(post({visibility:'private',nameMode:'anonymous'}),env),201);
  assert.equal((await env.DB.prepare('SELECT status FROM letters WHERE id=?').bind(id).first()).status,'pending');
  assert.equal((await body(await handleRequest(get('/api/letters'),env))).total,0);
  assert.equal((await handleRequest(get(`/api/images/${id}`),env)).status,404);
  await body(await handleRequest(get('/api/admin/session'),env),503);
  await body(await handleRequest(post({website:'spam'},null),env),400);
  for(let i=0;i<8;i++) await body(await handleRequest(post({},null),env),201);
  await body(await handleRequest(post({},null),env),429);
});
test('a partially configured Turnstile cannot silently disable verification',async t => {
  const {env}=fixture(t);
  for(const settings of [{TURNSTILE_SITE_KEY:'site'},{TURNSTILE_SECRET_KEY:'secret'}]) {
    await body(await handleRequest(get('/api/config'),{...env,...settings}),503);
    await body(await handleRequest(post({},null),{...env,...settings}),503);
  }
  assert.equal((await env.DB.prepare('SELECT count(*) n FROM letters').first()).n,0);
});
test('static server whitelist excludes database, secret files, server source and traversal',()=>{
  for(const path of ['.letters-local/letters.sqlite','.dev.vars','server/letters.mjs','migrations/0001_letters.sql','assets/../../.env','scripts/serve-letters.mjs']) assert.equal(isPublicPath(path),false,path);
  assert.equal(isPublicPath('index.html'),true); assert.equal(isPublicPath('admin/index.html'),true); assert.equal(isPublicPath('assets/air-banner.webp'),true);
});
test('new free/tour chapters support submission, moderation and public filtering',async t => {
  const {env}=fixture(t);
  for (const category of ['free','tour']) {
    const {id}=await body(await handleRequest(post({category},null),env,owner),201);
    assert.equal((await body(await handleRequest(get(`/api/letters?category=${category}`),env))).total,0);
    await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'approved',published:true,version:1}),env,owner));
    const result=await body(await handleRequest(get(`/api/letters?category=${category}`),env));
    assert.equal(result.total,1); assert.equal(result.letters[0].category,category==='tour'?'moments':category);
  }
});
test('category migration preserves previous letters, photos, audit history and triggers',async t => {
  const db=createD1(':memory:',schema); t.after(()=>db.close());
  await db.prepare('INSERT INTO letters(id,request_key,fingerprint,nickname,message,category,image_key,created_at) VALUES (?,?,?,?,?,?,?,?)').bind('old','old-key','fingerprint','保留昵称','保留寄语','music','letters/old-photo','2026-11-07').run();
  await db.prepare("UPDATE letters SET status='approved',reviewed_by='owner@example.com',reviewed_at='2026-11-07',version=2 WHERE id='old'").run();
  db.exec('BEGIN'); db.exec(categoryMigration); db.exec('COMMIT');
  const row=await db.prepare("SELECT * FROM letters WHERE id='old'").first();
  assert.equal(row.message,'保留寄语'); assert.equal(row.status,'approved'); assert.equal(row.image_key,'letters/old-photo'); assert.equal(row.version,2);
  assert.equal((await db.prepare("SELECT count(*) n FROM audit_log WHERE letter_id='old'").first()).n,1);
  await db.prepare("UPDATE letters SET status='hidden',reviewed_by='friend@example.com',reviewed_at='2026-11-08',version=3 WHERE id='old'").run();
  assert.equal((await db.prepare("SELECT count(*) n FROM audit_log WHERE letter_id='old'").first()).n,2);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});
test('private text and image stay private after approval, including spoofed public filters and admin payload',async t => {
  const {env}=fixture(t);
  const {id}=await body(await handleRequest(post({visibility:'private'}),env,owner),201);
  await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'approved',published:false,version:1,visibility:'public'}),env,owner));
  const list=await body(await handleRequest(get('/api/letters?visibility=private&status=approved'),env));
  assert.equal(list.total,0); assert.equal(list.nextOffset,null); assert.deepEqual(list.letters,[]);
  for(const method of ['GET','HEAD']) assert.equal((await handleRequest(new Request(`${origin}/api/images/${id}`,{method}),env)).status,404);
  assert.equal((await handleRequest(get(`/api/admin/images/${id}`),env,owner)).status,200);
  const approved=await body(await handleRequest(get('/api/admin/letters?status=approved'),env,owner));
  assert.equal(approved.letters[0].visibility,'private');
});
test('nicknames are required and visible to moderators, but anonymous public output is masked',async t => {
  const {env}=fixture(t);
  for (const nickname of ['', '   ', '名'.repeat(31)]) {
    await body(await handleRequest(post({nameMode:'anonymous',nickname},null),env,owner),400);
  }
  const key=crypto.randomUUID();
  const {id}=await body(await handleRequest(post({nameMode:'anonymous',nickname:'仅管理员看到的名字',anonymousDescriptor:'忽略描述'},null,key),env,owner),201);
  const stored=await env.DB.prepare('SELECT * FROM letters WHERE id=?').bind(id).first();
  assert.equal(stored.nickname,'仅管理员看到的名字'); assert.equal(stored.name_mode,'anonymous');
  assert.equal(stored.anonymous_descriptor,''); assert.equal(stored.consent_version,'2026-11-08-submit-v6');
  const pending=await body(await handleRequest(get('/api/admin/letters'),env,owner));
  assert.equal(pending.letters[0].nickname,'仅管理员看到的名字');
  await body(await handleRequest(post({nameMode:'anonymous',nickname:'不同昵称'},null,key),env,owner),409);
  await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'approved',published:true,version:1}),env,owner));
  const publicList=await body(await handleRequest(get('/api/letters'),env));
  assert.equal(publicList.letters[0].nickname,'热气球');
  assert.equal(JSON.stringify(publicList).includes('仅管理员看到的名字'),false);
  await env.DB.prepare("UPDATE letters SET nickname='热气球' WHERE id=?").bind(id).run();
  assert.equal((await body(await handleRequest(get('/api/letters'),env))).letters[0].nickname,'热气球');
});
test('privacy/name preferences must be explicit and cannot silently change through idempotent retry',async t => {
  const {env}=fixture(t), key=crypto.randomUUID();
  for(const settings of [{visibility:''},{visibility:'everyone'},{nameMode:''},{nameMode:'real-name'}]) await body(await handleRequest(post(settings,null),env,owner),400);
  await body(await handleRequest(post({visibility:'private'},null,key),env,owner),201);
  await body(await handleRequest(post({visibility:'public'},null,key),env,owner),409);
  assert.equal((await env.DB.prepare('SELECT visibility FROM letters WHERE request_key=?').bind(key).first()).visibility,'private');
});
test('privacy migration preserves previously consented public letters and moderation history',async t => {
  const db=createD1(':memory:',schema,[{name:'0002',sql:categoryMigration}]);t.after(()=>db.close());
  await db.prepare('INSERT INTO letters(id,request_key,fingerprint,nickname,message,category,created_at) VALUES (?,?,?,?,?,?,?)').bind('legacy','legacy','f','旧昵称','旧留言','free','2026-11-07').run();
  await db.prepare("UPDATE letters SET status='approved',reviewed_by='owner@example.com',reviewed_at='2026-11-07' WHERE id='legacy'").run();
  db.exec('BEGIN');db.exec(privacyMigration);db.exec('COMMIT');
  const old=await db.prepare("SELECT * FROM letters WHERE id='legacy'").first();
  assert.equal(old.nickname,'旧昵称');assert.equal(old.visibility,'public');assert.equal(old.name_mode,'nickname');
  assert.equal((await db.prepare('SELECT count(*) n FROM audit_log').first()).n,1);
});

test('dashboard bootstrap matches migrated columns and supports private anonymous submission with audit',async t => {
  const sql=await readFile(new URL('../setup/cloudflare-new-database.sql',import.meta.url),'utf8');
  const fresh=createD1(':memory:',sql);t.after(()=>fresh.close());
  const {env}=fixture(t);
  await ensureLetterSchema(env.DB);
  for(const table of ['letters','audit_log','reviewers','reviewer_audit','rate_limits']) {
    const shape=async db => (await db.prepare(`PRAGMA table_info(${table})`).all()).results.map(({name,type,notnull,dflt_value,pk})=>({name,type,notnull,dflt_value,pk}));
    assert.deepEqual(await shape(fresh),await shape(env.DB));
  }
  assert.deepEqual((await fresh.prepare('SELECT name FROM d1_migrations ORDER BY id').all()).results.map(r=>r.name),['0001_letters.sql','0002_letter_categories.sql','0003_letter_privacy.sql']);
  env.DB=fresh;
  const {id}=await body(await handleRequest(post({visibility:'private',nameMode:'anonymous',category:'tour',nickname:'私有昵称'},null),env,owner),201);
  await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'approved',published:false,version:1}),env,owner));
  assert.equal((await body(await handleRequest(get('/api/letters'),env))).total,0);
  assert.equal((await fresh.prepare('SELECT nickname FROM letters WHERE id=?').bind(id).first()).nickname,'私有昵称');
  assert.equal((await fresh.prepare('SELECT count(*) n FROM audit_log WHERE letter_id=?').bind(id).first()).n,1);
});

test('malformed Turnstile bindings return a useful configuration error without accepting submissions',async t => {
  const {env}=fixture(t);
  for (const setting of [{TURNSTILE_SITE_KEY:{},TURNSTILE_SECRET_KEY:'secret'}, {TURNSTILE_SITE_KEY:'site',TURNSTILE_SECRET_KEY:{}}]) {
    const result=await body(await handleRequest(get('/api/config'),{...env,...setting}),503);
    assert.match(result.error,/配置格式无效/);
    await body(await handleRequest(post({},null),{...env,...setting}),503);
  }
});


test('1000-character multiline submission keeps optional region, stable server timestamp, and publication privacy',async t=>{
  const {env}=fixture(t),key=crypto.randomUUID();
  const message='字\n'.repeat(499)+'音乐';
  assert.equal(Array.from(message).length,1000);
  const receipt=await body(await handleRequest(post({message,region:'CN-SH',created_at:'1900-01-01'},null,key),env,owner),201);
  assert.ok(Date.now()-Date.parse(receipt.created_at)<5000);
  const retry=await body(await handleRequest(post({message,region:'CN-SH'},null,key),env,owner));
  assert.equal(retry.id,receipt.id);assert.equal(retry.created_at,receipt.created_at);
  await body(await handleRequest(post({message,region:'JP'},null,key),env,owner),409);
  const pending=(await body(await handleRequest(get('/api/admin/letters'),env,owner))).letters[0];
  assert.equal(pending.message,message);assert.equal(pending.region,'CN-SH');assert.equal(pending.region_label,'上海');
  assert.equal((await body(await handleRequest(get('/api/letters'),env))).total,0);
  await body(await handleRequest(mutation(`/api/admin/letters/${receipt.id}`,{status:'approved',published:true,version:1}),env,owner));
  const published=(await body(await handleRequest(get('/api/letters'),env))).letters[0];
  assert.equal(published.region_label,'上海');assert.equal(published.created_at,receipt.created_at);
  const exported=(await body(await handleRequest(get('/api/admin/export'),env,owner))).letters[0];assert.equal(exported.region_label,'上海');
  await body(await handleRequest(post({region:'<script>invalid</script>'},null),env,owner),400);
  await body(await handleRequest(post({region:'US',visibility:'private'},null),env,owner),201);
  assert.equal((await body(await handleRequest(get('/api/letters'),env))).total,1);
});

test('additive region upgrade retains legacy data and handles concurrent initialization',async t=>{
  const {env}=fixture(t);
  await env.DB.prepare('INSERT INTO letters(id,request_key,fingerprint,nickname,message,category,image_key,created_at) VALUES (?,?,?,?,?,?,?,?)').bind('legacy-region','legacy-region','f','旧昵称','旧寄语','music','letters/old-photo','2026-11-07T00:00:00Z').run();
  const secondBinding={prepare:(...args)=>env.DB.prepare(...args)};
  await Promise.all([ensureLetterSchema(env.DB),ensureLetterSchema(env.DB),ensureLetterSchema(secondBinding)]);
  await ensureLetterSchema(env.DB);
  const row=await env.DB.prepare("SELECT * FROM letters WHERE id='legacy-region'").first();
  assert.equal(row.message,'旧寄语');assert.equal(row.image_key,'letters/old-photo');assert.equal(row.region,'');assert.equal(row.created_at,'2026-11-07T00:00:00Z');
  const config=await body(await handleRequest(get('/api/config'),env,owner));
  assert.equal(config.maxMessageLength,1000);assert.ok(config.regions.some(r=>r.value==='CN-BJ'));assert.ok(config.regions.some(r=>r.value==='JP'));
  assert.equal(new Set(config.regions.map(r=>r.value)).size,config.regions.length);
});


test('artwork requires ID and one valid image, permits empty caption, and remains private after approval',async t=>{
  const {env,images}=fixture(t),fields={category:'artwork',message:'',nickname:'artist_id',visibility:'private',region:'CN-SH'};
  await body(await handleRequest(post(fields,null),env,owner),400);
  await body(await handleRequest(post({...fields,nickname:''}),env,owner),400);
  await body(await handleRequest(post({...fields,message:'字'.repeat(1001)}),env,owner),400);
  await body(await handleRequest(post(fields,new TextEncoder().encode('invalid-image')),env,owner),400);
  const receipt=await body(await handleRequest(post(fields),env,owner),201);
  assert.equal(images.size,1);
  const pending=(await body(await handleRequest(get('/api/admin/letters?category=artwork'),env,owner))).letters[0];
  assert.equal(pending.category,'artwork');assert.equal(pending.submission_type,'artwork');assert.equal(pending.message,'');assert.equal(pending.nickname,'artist_id');assert.equal(pending.region,'');
  await body(await handleRequest(mutation(`/api/admin/letters/${receipt.id}`,{status:'approved',published:false,version:1}),env,owner));
  assert.equal((await body(await handleRequest(get('/api/letters?category=artwork'),env))).total,0);
  assert.equal((await handleRequest(get(`/api/images/${receipt.id}`),env)).status,404);
  assert.equal((await handleRequest(get(`/api/admin/images/${receipt.id}`),env,owner)).status,200);
  const exported=(await body(await handleRequest(get('/api/admin/export'),env,owner))).letters[0];
  assert.equal(exported.category,'artwork');assert.equal(exported.image_key,`letters/${receipt.id}`);assert.equal(exported.message,'');
});

test('public artwork obeys anonymous moderation and cannot appear in the free-text chapter',async t=>{
  const {env}=fixture(t),key=crypto.randomUUID(),fields={category:'artwork',message:'送给你的画',nameMode:'anonymous',nickname:'后台专用ID'};
  const {id}=await body(await handleRequest(post(fields,png,key),env,owner),201);
  assert.equal((await body(await handleRequest(post(fields,png,key),env,owner))).id,id);
  assert.equal((await body(await handleRequest(get('/api/letters?category=artwork'),env))).total,0);
  await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'approved',published:true,version:1}),env,owner));
  const result=await body(await handleRequest(get('/api/letters?category=artwork'),env));
  assert.equal(result.total,1);assert.equal(result.letters[0].nickname,'热气球');assert.equal(result.letters[0].message,'送给你的画');assert.equal(result.letters[0].category,'artwork');
  assert.equal((await body(await handleRequest(get('/api/letters?category=free'),env))).total,0);
  assert.equal((await handleRequest(get(`/api/images/${id}`),env)).status,200);
  await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'hidden',version:2}),env,owner));
  assert.equal((await handleRequest(get(`/api/images/${id}`),env)).status,404);
});

test('legacy moments and tour merge in display/filtering while retaining original stored records',async t=>{
  const {env}=fixture(t);
  for(const category of ['moments','tour','free']){
    const {id}=await body(await handleRequest(post({category},null),env,owner),201);
    await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'approved',published:true,version:1}),env,owner));
  }
  const merged=await body(await handleRequest(get('/api/letters?category=moments'),env));
  assert.equal(merged.total,2);assert.ok(merged.letters.every(row=>row.category==='moments'));
  assert.equal((await env.DB.prepare("SELECT count(*) n FROM letters WHERE category='tour'").first()).n,1);
  assert.equal((await env.DB.prepare('SELECT count(*) n FROM audit_log').first()).n,3);
  assert.equal((await body(await handleRequest(get('/api/letters?category=free'),env))).total,1);
});

test('collection is independent of publication, private consent cannot be overridden, and exports include all collected submissions',async t=>{
  const {env}=fixture(t);
  const a=await body(await handleRequest(post({bookletConsent:'yes'}),env,owner),201);
  const b=await body(await handleRequest(post({bookletConsent:'yes',visibility:'private'}),env,owner),201);
  const old=await body(await handleRequest(post({visibility:'private'}),env,owner),201);
  await body(await handleRequest(mutation(`/api/admin/letters/${a.id}`,{status:'approved',published:false,version:1}),env,owner));
  await body(await handleRequest(mutation(`/api/admin/letters/${b.id}`,{status:'approved',published:true,version:1}),env,owner),400);
  await body(await handleRequest(mutation(`/api/admin/letters/${b.id}`,{status:'approved',published:false,version:1}),env,owner));
  await body(await handleRequest(mutation(`/api/admin/letters/${old.id}`,{status:'approved',published:false,version:1}),env,owner));
  assert.equal((await body(await handleRequest(get('/api/letters'),env))).total,0);
  const collected=await body(await handleRequest(get('/api/admin/export?scope=collected'),env,owner));
  assert.deepEqual(new Set(collected.letters.map(r=>r.id)),new Set([a.id,b.id,old.id]));
  assert.equal((await body(await handleRequest(get('/api/admin/export?scope=public'),env,owner))).letters.length,0);
  await body(await handleRequest(mutation(`/api/admin/letters/${a.id}`,{status:'approved',published:true,version:2}),env,owner));
  assert.equal((await body(await handleRequest(get('/api/letters'),env))).total,1);
  await body(await handleRequest(mutation(`/api/admin/letters/${a.id}`,{status:'approved',published:false,version:3}),env,owner));
  assert.equal((await body(await handleRequest(get('/api/letters'),env))).total,0);
  for(const suffix of ['', '?size=preview']) assert.equal((await handleRequest(get(`/api/images/${a.id}${suffix}`),env)).status,404);
  assert.equal((await body(await handleRequest(get('/api/admin/export?scope=collected'),env,owner))).letters.length,3);
  const history=(await body(await handleRequest(get(`/api/admin/letters/${a.id}/history`),env,owner))).results;
  assert.equal(history.length,3);assert.match(history[0].reason,/1 → 0/);assert.match(history[0].reason,/不公开，保留收录/);
  await body(await handleRequest(mutation(`/api/admin/letters/${old.id}`,{status:'approved',published:false,confirmBookletConsent:true,version:2}),env,owner));
  assert.equal((await body(await handleRequest(get('/api/admin/export?scope=collected'),env,owner))).letters.length,3);
  await body(await handleRequest(mutation(`/api/admin/letters/${a.id}`,{status:'rejected',version:4}),env,owner));
  assert.equal((await body(await handleRequest(get('/api/admin/export?scope=collected'),env,owner))).letters.length,2);
  assert.equal((await handleRequest(get(`/api/admin/images/${a.id}?scope=collected`),env,owner)).status,409);
  assert.equal((await body(await handleRequest(get('/api/admin/export'),env,owner))).letters.length,3);
});
async function dualPhotoPost(fields={},high=png,preview=png,key=crypto.randomUUID()) {
  const request=post({bookletConsent:'yes',...fields},high,key),form=await request.formData();
  if(preview)form.append('preview',new Blob([preview],{type:'image/png'}),'preview.png');
  return new Request(`${origin}/api/letters`,{method:'POST',headers:{Origin:origin},body:form});
}
test('high quality and preview bytes are stored separately, idempotent, served by size, and both protected by moderation',async t=>{
  const {env,images}=fixture(t),high=new Uint8Array(2*1024*1024);high.set(png);const key=crypto.randomUUID();
  const {id}=await body(await handleRequest(await dualPhotoPost({category:'artwork'},high,png,key),env,owner),201);
  const again=await body(await handleRequest(await dualPhotoPost({category:'artwork'},high,png,key),env,owner));assert.equal(again.id,id);assert.equal(images.size,2);
  await body(await handleRequest(await dualPhotoPost({category:'artwork'},high,new Uint8Array([...png,1]),key),env,owner),409);
  for(const size of ['', '?size=preview']) assert.equal((await handleRequest(get(`/api/images/${id}${size}`),env)).status,404);
  const adminImage=await handleRequest(get(`/api/admin/images/${id}`),env,owner);assert.equal((await adminImage.arrayBuffer()).byteLength,high.length);
  await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'approved',published:true,version:1}),env,owner));
  const list=await body(await handleRequest(get('/api/letters'),env));assert.match(list.letters[0].imageUrl,/size=preview/);assert.equal(list.letters[0].fullImageUrl,`/api/images/${id}`);
  assert.deepEqual(new Uint8Array(await (await handleRequest(get(list.letters[0].imageUrl),env)).arrayBuffer()),png);
  assert.equal((await (await handleRequest(get(list.letters[0].fullImageUrl),env)).arrayBuffer()).byteLength,high.length);
  await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'rejected',version:2}),env,owner));
  for(const size of ['', '?size=preview']) assert.equal((await handleRequest(get(`/api/images/${id}${size}`),env)).status,404);
});
test('preview validation and a failed second upload leave no orphan original',async t=>{
  const {env,images}=fixture(t);
  await body(await handleRequest(await dualPhotoPost({},png,new Uint8Array(256*1024+1)),env,owner),400);
  await body(await handleRequest(await dualPhotoPost({},png,new TextEncoder().encode('bad preview')),env,owner),400);
  await body(await handleRequest(await dualPhotoPost({},null,png),env,owner),400);
  const put=env.PHOTOS.put;env.PHOTOS.put=async(key,value)=>{if(key.endsWith('-preview'))throw Error('simulated storage failure');await put(key,value);};
  await body(await handleRequest(await dualPhotoPost(),env,owner),500);assert.equal(images.size,0);
  assert.equal((await env.DB.prepare('SELECT count(*) n FROM letters').first()).n,0);
});
test('upgrading existing approved public and private rows preserves visibility without assuming booklet permission',async t=>{
  const {env}=fixture(t);
  for(const visibility of ['public','private'])await env.DB.prepare("INSERT INTO letters(id,request_key,fingerprint,nickname,message,category,created_at,status,visibility) VALUES (?,?,?,'旧投稿','保留原文','music','2026-11-07','approved',?)").bind(visibility,visibility,visibility,visibility).run();
  const visible=await body(await handleRequest(get('/api/letters'),env));assert.equal(visible.total,1);assert.equal(visible.letters[0].id,'public');
  assert.equal((await body(await handleRequest(get('/api/admin/export?scope=collected'),env,owner))).letters.length,2);
  assert.equal((await env.DB.prepare('SELECT count(*) n FROM audit_log').first()).n,0);
});

test('collected publication filters follow publish, withdrawal and republish without removing collection',async t=>{
  const {env}=fixture(t);
  const {id}=await body(await handleRequest(post(),env,owner),201);
  const privateRow=await body(await handleRequest(post({visibility:'private'}),env,owner),201);
  for(const key of [id,privateRow.id])await body(await handleRequest(mutation(`/api/admin/letters/${key}`,{status:'approved',published:false,version:1}),env,owner));
  const list=async filter=>body(await handleRequest(get(`/api/admin/letters?status=approved&publication=${filter}`),env,owner));
  const ready=await list('ready');assert.deepEqual(ready.letters.map(r=>r.id),[id]);assert.equal(ready.counts.approved,2);assert.equal(ready.counts.private,1);
  assert.equal((await handleRequest(get(`/api/admin/images/${id}?scope=collected`),env,owner)).status,200);
  await body(await handleRequest(mutation(`/api/admin/letters/${privateRow.id}`,{status:'approved',published:true,version:2}),env,owner),400);
  await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'approved',published:true,version:2}),env,owner));
  assert.equal((await list('published')).letters[0].ever_published,1);assert.equal((await list('ready')).total,0);
  await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'approved',published:false,version:3}),env,owner));
  assert.equal((await list('withdrawn')).total,1);assert.equal((await list('published')).total,0);assert.equal((await list('all')).total,2);
  assert.equal((await handleRequest(get(`/api/images/${id}`),env)).status,404);
  assert.equal((await body(await handleRequest(get('/api/admin/export?scope=collected'),env,owner))).letters.length,2);
  await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'approved',published:true,version:4}),env,owner));
  assert.equal((await list('withdrawn')).total,0);assert.equal((await list('published')).total,1);
  assert.equal((await handleRequest(get(`/api/images/${id}`),env)).status,200);
  const history=await body(await handleRequest(get(`/api/admin/letters/${id}/history`),env,owner));assert.equal(history.results.length,4);assert.match(history.results[0].reason,/重新公开/);
  await body(await handleRequest(get('/api/admin/letters?status=approved&publication=bad'),env,owner),400);
});

test('publication history upgrade distinguishes previously withdrawn rows without changing review state or audit',async t=>{
  const {env}=fixture(t),db=env.DB;
  await db.prepare('ALTER TABLE letters ADD COLUMN published INTEGER').run();
  for(const [id,published] of [['past',0],['ready',0],['live',1]])await db.prepare("INSERT INTO letters(id,request_key,fingerprint,nickname,message,category,status,created_at,published) VALUES (?,?,?,'历史昵称','原文','music','approved','2026-11-07',?)").bind(id,id,id,published).run();
  await db.prepare("INSERT INTO audit_log(letter_id,actor,from_status,to_status,reason,created_at) VALUES ('past','owner@example.com','approved','approved','公开：1 → 0；入册用途确认：0 → 0。仅收录，不公开','2026-11-07')").run();
  await ensureLetterSchema(db);await ensureLetterSchema(db);
  assert.deepEqual((await db.prepare('SELECT id,status,published,ever_published FROM letters ORDER BY id').all()).results.map(row=>({...row})),[{id:'live',status:'approved',published:1,ever_published:1},{id:'past',status:'approved',published:0,ever_published:1},{id:'ready',status:'approved',published:0,ever_published:0}]);
  assert.equal((await db.prepare('SELECT count(*) n FROM audit_log').first()).n,1);
});


test('signature limit is enforced at 0.5 MB for all text chapters while artwork retains larger uploads',async t=>{
  const exact=new Uint8Array(512*1024);exact.set(png);
  const over=new Uint8Array(512*1024+1);over.set(png);
  for(const category of ['music','moments','wishes','free']){
    const {env,images}=fixture(t);
    await body(await handleRequest(post({category},exact),env,owner),201);
    const rejected=await body(await handleRequest(post({category},over),env,owner),400);
    assert.match(rejected.error,/0.5 MB/);assert.equal(images.size,1);
  }
  const {env}=fixture(t);
  await body(await handleRequest(post({category:'artwork'},over),env,owner),201);
});


test('conditional images skip R2 transfers only after checking current publication and admin permission',async t=>{
 const {env}=fixture(t);let reads=0;const getObject=env.PHOTOS.get;env.PHOTOS.get=async key=>{reads++;return getObject(key);};
 const {id}=await body(await handleRequest(await dualPhotoPost(),env,owner),201);
 await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'approved',published:true,version:1}),env,owner));
 const url=`/api/images/${id}?size=preview`;
 const first=await handleRequest(get(url),env);assert.equal(first.status,200);
 const tag=first.headers.get('ETag');assert.ok(tag);assert.match(first.headers.get('Cache-Control'),/private, no-cache.*must-revalidate/);
 const before=reads;
 const same=await handleRequest(get(url,{'If-None-Match':tag}),env);assert.equal(same.status,304);assert.equal((await same.arrayBuffer()).byteLength,0);assert.equal(reads,before);
 assert.equal((await handleRequest(get(url,{'If-None-Match':`"other", W/${tag}`}),env)).status,304);
 const full=await handleRequest(get(`/api/images/${id}`,{'If-None-Match':tag}),env);assert.equal(full.status,200);assert.notEqual(full.headers.get('ETag'),tag);
 const adminPath=`/api/admin/images/${id}?size=preview`;
 assert.equal((await handleRequest(get(adminPath,{'If-None-Match':tag}),env,owner)).status,304);
 const stranger=await handleRequest(get(adminPath,{'If-None-Match':tag}),env,{email:'stranger@example.com'});assert.equal(stranger.status,403);
 assert.match(stranger.headers.get('Cache-Control'),/no-store/);
 await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'approved',published:false,version:2}),env,owner));
 const hidden=await handleRequest(get(url,{'If-None-Match':tag}),env);assert.equal(hidden.status,404);assert.match(hidden.headers.get('Cache-Control'),/no-store/);
 assert.equal((await handleRequest(get(`/api/admin/images/${id}?scope=public`,{'If-None-Match':full.headers.get('ETag')}),env,owner)).status,409);
});


test('reviewers export every scope and retrieve matching private images without gaining account permissions',async t=>{
 const {env}=fixture(t),reviewer={email:'reviewer-export@example.com'};
 await body(await handleRequest(mutation('/api/admin/reviewers',{email:reviewer.email,active:1},'POST'),env,owner));
 const {id}=await body(await handleRequest(post({visibility:'private'}),env,owner),201);
 await body(await handleRequest(mutation(`/api/admin/letters/${id}`,{status:'approved',published:false,version:1}),env,reviewer));
 for(const scope of ['collected','all']){
  const data=await body(await handleRequest(get(`/api/admin/export?scope=${scope}`),env,reviewer));assert.equal(data.letters[0].id,id);
  assert.equal((await handleRequest(get(`/api/admin/images/${id}?scope=${scope}`),env,reviewer)).status,200);
 }
 const publicData=await body(await handleRequest(get('/api/admin/export?scope=public'),env,reviewer));assert.equal(publicData.letters.length,0);
 await body(await handleRequest(get('/api/admin/accounts'),env,reviewer),403);
 await body(await handleRequest(get('/api/admin/reviewers'),env,reviewer),403);
 assert.equal((await handleRequest(get('/api/admin/export'),env)).ok,false);
});
