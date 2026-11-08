import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createD1} from '../scripts/local-storage.mjs';
import {handleRequest} from '../server/letters.mjs';
const sql=await readFile(new URL('../setup/cloudflare-new-database.sql',import.meta.url),'utf8');
const origin='https://aircans.test',owner={email:'owner@example.com'},email='friend@example.com';
const password='初始密码仅用于本地测试-'+crypto.randomUUID(),nextPassword='新的密码仅用于测试-'+crypto.randomUUID();
function fixture(t){const DB=createD1(':memory:',sql);t.after(()=>DB.close());return {DB,PHOTOS:{get:async()=>null},OWNER_EMAIL:owner.email,RATE_LIMIT_SALT:'local-test-random-pepper'};}
const req=(path,data,cookie,method='POST',extra={})=>new Request(origin+path,{method,headers:{Origin:origin,'Content-Type':'application/json','X-Air-Admin':'1',...(cookie?{Cookie:cookie}:{}),...extra},...(data===undefined?{}:{body:JSON.stringify(data)})});
async function call(env,path,data,{cookie,local,code=200,method,extra}={}){const response=await handleRequest(req(path,data,cookie,method,extra),env,local);const result=await response.json();assert.equal(response.status,code,JSON.stringify(result));return {data:result,cookie:response.headers.get('set-cookie')?.split(';')[0],headers:response.headers};}
async function create(env,target=email){if(target!==owner.email)await call(env,'/api/admin/reviewers',{email:target,active:1},{local:owner});return call(env,'/api/admin/accounts',{action:'save',email:target,username:target,password},{local:owner});}
async function login(env,username=email,pass=password){return call(env,'/api/auth/login',{username,password:pass});}
async function change(env,cookie){return call(env,'/api/auth/password',{currentPassword:password,password:nextPassword},{cookie});}

test('independent accounts require owner membership grant, store only salted hashes, and hide hashes in listing',async t=>{
 const env=fixture(t);
 await call(env,'/api/admin/accounts',{action:'save',email,username:email,password},{local:owner,code:400});
 await create(env);await create(env,owner.email);
 const rows=(await env.DB.prepare('SELECT * FROM admin_accounts').all()).results;
 assert.equal(rows.length,2);assert.notEqual(rows[0].password_salt,rows[1].password_salt);assert.notEqual(rows[0].password_hash,rows[1].password_hash);assert.ok(!JSON.stringify(rows).includes(password));
 const list=await call(env,'/api/admin/accounts',undefined,{local:owner,method:'GET'});assert.equal(list.data.accounts.length,2);assert.ok(!JSON.stringify(list.data).includes('password_hash'));
 await call(env,'/api/admin/accounts',{action:'save',email,username:email,password:'too short'},{local:owner,code:400});
 await call(env,'/api/admin/accounts',{action:'save',email,username:owner.email,password},{local:owner,code:409});
});
test('temporary password cannot review or export until changed, and a real password cookie replaces Access login',async t=>{
 const env=fixture(t);await create(env);const initial=await login(env);assert.equal(initial.data.mustChange,true);
 assert.match(initial.headers.get('set-cookie'),/__Host-air_admin=.*; Path=\/; HttpOnly; SameSite=Strict; Max-Age=43200; Secure/);
 const session=await call(env,'/api/admin/session',undefined,{method:'GET',cookie:initial.cookie});assert.equal(session.data.email,email);assert.equal(session.data.mustChange,true);
 await call(env,'/api/admin/letters',undefined,{method:'GET',cookie:initial.cookie,code:403});
 await call(env,'/api/admin/export',undefined,{method:'GET',cookie:initial.cookie,code:403});
 await call(env,'/api/auth/password',{currentPassword:'wrong',password:nextPassword},{cookie:initial.cookie,code:401});
 await change(env,initial.cookie);
 await call(env,'/api/admin/session',undefined,{method:'GET',cookie:initial.cookie,code:401});
 await call(env,'/api/auth/login',{username:email,password},{code:401});
 const signed=await login(env,email,nextPassword);assert.equal(signed.data.mustChange,false);
 const s=await call(env,'/api/admin/session',undefined,{method:'GET',cookie:signed.cookie});assert.equal(s.data.method,'password');assert.equal(s.data.role,'reviewer');
 await call(env,'/api/admin/letters',undefined,{method:'GET',cookie:signed.cookie});
 for(const scope of ['all','collected','public'])await call(env,`/api/admin/export?scope=${scope}`,undefined,{method:'GET',cookie:signed.cookie});
 await call(env,'/api/admin/accounts',undefined,{method:'GET',cookie:signed.cookie,code:403});
});
test('multiple sessions, logout, expiry and password reset invalidate the correct sessions',async t=>{
 const env=fixture(t);await create(env,owner.email);const a=await login(env,owner.email),b=await login(env,owner.email);
 assert.notEqual(a.cookie,b.cookie);assert.equal(a.data.mustChange,false);
 await call(env,'/api/auth/logout',{}, {cookie:a.cookie});
 await call(env,'/api/admin/session',undefined,{method:'GET',cookie:a.cookie,code:401});
 await call(env,'/api/admin/session',undefined,{method:'GET',cookie:b.cookie});
 await env.DB.prepare('UPDATE admin_sessions SET expires_at=0').run();
 await call(env,'/api/admin/session',undefined,{method:'GET',cookie:b.cookie,code:401});
 const c=await login(env,owner.email);await create(env,owner.email);
 await call(env,'/api/admin/session',undefined,{method:'GET',cookie:c.cookie,code:401});
 await call(env,'/api/admin/accounts',{action:'disable',email:owner.email},{local:owner,code:400});
});
test('disabling account and revoking reviewer invalidate existing sessions without resurrection',async t=>{
 const env=fixture(t);await create(env);let a=await login(env);
 await call(env,'/api/admin/accounts',{action:'disable',email},{local:owner});
 await call(env,'/api/admin/session',undefined,{method:'GET',cookie:a.cookie,code:401});await call(env,'/api/auth/login',{username:email,password},{code:401});
 await create(env);a=await login(env);await call(env,'/api/admin/reviewers',{email,active:0},{local:owner});
 await call(env,'/api/admin/reviewers',{email,active:1},{local:owner});
 await call(env,'/api/admin/session',undefined,{method:'GET',cookie:a.cookie,code:401});
});
test('login has generic failures, rate limiting, same-origin checks and bounded JSON',async t=>{
 const env=fixture(t);
 await call(env,'/api/auth/login',{username:'nobody',password},{extra:{Origin:'https://evil.test'},code:403});
 await call(env,'/api/auth/login',{username:'nobody',password},{extra:{'X-Air-Admin':'0'},code:403});
 await call(env,'/api/auth/login',null,{code:400});
 for(let i=0;i<8;i++)await call(env,'/api/auth/login',{username:'nobody',password},{code:401});
 await call(env,'/api/auth/login',{username:'nobody',password},{code:429});
 const rows=(await env.DB.prepare('SELECT key FROM rate_limits').all()).results;assert.ok(!JSON.stringify(rows).includes('nobody'));
 await call(env,'/api/auth/login',{username:'other',password:'x'.repeat(9000)},{code:413});
});
test('password reviewer actions retain individual identity and cannot bypass origin check',async t=>{
 const env=fixture(t);await create(env);const initial=await login(env);await change(env,initial.cookie);const session=await login(env,email,nextPassword);
 const id=crypto.randomUUID();await env.DB.prepare("INSERT INTO letters(id,request_key,fingerprint,nickname,message,category,status,created_at,published) VALUES (?,?,?,'测试','文字','music','pending','2026-11-08',0)").bind(id,id,id).run();
 await call(env,`/api/admin/letters/${id}`,{status:'approved',published:false,version:1},{method:'PATCH',cookie:session.cookie,extra:{Origin:'https://evil.test'},code:403});
 await call(env,`/api/admin/letters/${id}`,{status:'approved',published:false,version:1},{method:'PATCH',cookie:session.cookie});
 assert.equal((await env.DB.prepare('SELECT reviewed_by FROM letters WHERE id=?').bind(id).first()).reviewed_by,email);
 const audits=(await env.DB.prepare('SELECT * FROM admin_account_audit').all()).results;assert.ok(audits.some(r=>r.action==='password_changed'));assert.ok(!JSON.stringify(audits).includes(password));
});

test('email bridge issues a separate revocable session without a password account and still rejects unverified identities',async t=>{
 const env=fixture(t);
 const forbidden=await handleRequest(req('/api/auth/access',undefined,undefined,'GET',{'Cf-Access-Authenticated-User-Email':owner.email}),env);assert.equal(forbidden.status,503);
 const result=await handleRequest(req('/api/auth/access',undefined,undefined,'GET'),env,owner);assert.equal(result.status,303);assert.equal(result.headers.get('Location'),'/admin/');
 // Local trusted-identity fixture uses a dev cookie name; transport the same token as a production cookie.
 const cookie=result.headers.get('Set-Cookie').split(';')[0].replace('air_admin_local=','__Host-air_admin=');
 const session=await call(env,'/api/admin/session',undefined,{method:'GET',cookie});assert.equal(session.data.method,'access');assert.equal(session.data.role,'owner');
 await call(env,'/api/auth/password',{currentPassword:password,password:nextPassword},{cookie,code:401});
 await call(env,'/api/auth/logout',{}, {cookie});await call(env,'/api/admin/session',undefined,{method:'GET',cookie,code:401});
 assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM admin_accounts').first()).n,0);
});


test('initial dashboard bundles paginated letters with identity and batches counts without caching authorization',async t=>{
 const env=fixture(t);await create(env);const initial=await login(env);
 const locked=await call(env,'/api/admin/session?include=letters',undefined,{method:'GET',cookie:initial.cookie});
 assert.equal(locked.data.mustChange,true);assert.equal(locked.data.initialLetters,undefined);
 await change(env,initial.cookie);const signed=await login(env,email,nextPassword);
 for(let i=0;i<14;i++){
  const id=crypto.randomUUID();await env.DB.prepare("INSERT INTO letters(id,request_key,fingerprint,nickname,message,category,status,created_at,published) VALUES (?,?,?,'测试','文字','music','pending','2026-11-08',0)").bind(id,id,id).run();
 }
 const prepared=[],batches=[];const prepare=env.DB.prepare,batch=env.DB.batch;
 env.DB.prepare=sql=>{prepared.push(sql);return prepare(sql);};
 env.DB.batch=statements=>{batches.push(statements.length);return batch(statements);};
 const result=await call(env,'/api/admin/session?include=letters',undefined,{method:'GET',cookie:signed.cookie});
 assert.equal(result.data.role,'reviewer');assert.equal(result.data.initialLetters.total,14);
 assert.equal(result.data.initialLetters.letters.length,12);assert.equal(result.data.initialLetters.nextOffset,12);
 assert.equal(result.data.initialLetters.counts.pending,14);assert.equal(result.headers.get('cache-control'),'no-store');
 assert.equal(prepared.length,4);assert.deepEqual(batches,[3]); // One live identity read plus one batch.
 env.DB.prepare=prepare;env.DB.batch=batch;
 const list=await call(env,'/api/admin/letters',undefined,{method:'GET',cookie:signed.cookie});
 assert.deepEqual(result.data.initialLetters,list.data);
 // Revocation is observed on the very next bootstrap; no protected data is returned.
 await env.DB.prepare('UPDATE reviewers SET active=0 WHERE email=?').bind(email).run();
 const revoked=await call(env,'/api/admin/session?include=letters',undefined,{method:'GET',cookie:signed.cookie,code:403});
 assert.equal(revoked.data.initialLetters,undefined);
});

test('Access bridge identity and reviewer membership use one live lookup and respect revocation',async t=>{
 const env=fixture(t);await call(env,'/api/admin/reviewers',{email,active:1},{local:owner});
 const bridge=await handleRequest(req('/api/auth/access',undefined,undefined,'GET'),env,{email});
 const cookie=bridge.headers.get('Set-Cookie').split(';')[0].replace('air_admin_local=','__Host-air_admin=');
 const prepare=env.DB.prepare;let queries=0;
 env.DB.prepare=sql=>{queries++;return prepare(sql);};
 const session=await call(env,'/api/admin/session',undefined,{method:'GET',cookie});
 assert.equal(session.data.method,'access');assert.equal(session.data.role,'reviewer');assert.equal(queries,1);
 env.DB.prepare=prepare;await env.DB.prepare('UPDATE reviewers SET active=0 WHERE email=?').bind(email).run();
 await call(env,'/api/admin/session?include=letters',undefined,{method:'GET',cookie,code:403});
});
