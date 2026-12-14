import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createD1 } from '../scripts/local-storage.mjs';
import { handleFan } from '../server/fans.mjs';
import { events } from '../server/fan-events.mjs';

const migration=readFileSync(new URL('../migrations/0004_fan_footprints.sql',import.meta.url),'utf8');
const id='cloudy-waters-4567';
const origin='https://aircans.test';
function setup(t) {
  const DB=createD1(':memory:',migration);
  DB.exec(migration);
  t.after(()=>DB.close());
  const env={DB,FAN_ID_SECRET:'private-test-pepper'.repeat(3),FAN_HANGZHOU_KEYS:'aaa,bbb,ccc'};
  async function request(path,body,cookie='',extra={}) {
    const req=new Request(origin+'/api/fan/'+path,{
      method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
      headers:{'content-type':'application/json',origin,cookie,'X-Air-Fan':'1',...extra}
    });
    const r=await handleFan(req,env);
    const setCookie=r.headers.get('set-cookie');
    assert.match(r.headers.get('cache-control'),/no-store/);
    return {status:r.status,json:await r.json(),cookie:setCookie?.split(';')[0]||cookie,setCookie};
  }
  const scan=(n,cookie)=>request('scan',{event:'hangzhou-01',spot:String(n),key:['aaa','bbb','ccc'][n-1]},cookie);
  return {DB,env,request,scan};
}

test('private ID never returned, sessions isolate fans, logout revokes only one browser',async t=>{
  const {DB,request,scan}=setup(t);
  const a=await request('register',{id});
  assert.equal(a.status,200);
  assert.match(a.setCookie,/^__Host-air_fan=.*HttpOnly.*SameSite=Lax.*Secure/);
  assert.ok(!JSON.stringify(a).includes(id));
  assert.notEqual(await DB.prepare('SELECT credential FROM fan_profiles').first('credential'),id);
  assert.equal((await request('register',{id})).status,409);
  assert.equal((await request('login',{id:id.toUpperCase()})).status,401);
  const b=await request('login',{id});
  const c=await request('register',{id:id+'X'});
  await scan(3,a.cookie);
  assert.deepEqual(Object.keys((await request('me',null,b.cookie)).json.events[0].stars),['3']);
  assert.deepEqual((await request('me',null,c.cookie)).json.events[0].stars,{});
  await request('logout',{},a.cookie);
  assert.equal((await request('me',null,a.cookie)).json.member,false);
  assert.equal((await request('me',null,b.cookie)).json.member,true);
  DB.exec('UPDATE fan_sessions SET expires_at=0');
  assert.equal((await request('me',null,b.cookie)).json.member,false);
});

test('scan before joining, explicit merge and repeated out-of-order scans preserve one finish',async t=>{
  const {request,scan,DB}=setup(t);
  const guest=await scan(2);
  assert.equal(guest.json.member,false);
  assert.equal((await request('register',{id},guest.cookie)).status,409);
  const a=await request('register',{id,merge:true},guest.cookie);
  assert.notEqual(a.cookie,guest.cookie);
  assert.deepEqual((await request('me',null,guest.cookie)).json.events[0].stars,{});
  assert.equal((await scan(2,a.cookie)).json.added,false);
  assert.equal((await scan(3,a.cookie)).json.events[0].rank,null);
  const guest2=await scan(1);
  await scan(2,guest2.cookie);
  const b=await request('login',{id,merge:true},guest2.cookie);
  assert.equal(b.json.events[0].rank,1);
  assert.equal(Object.keys(b.json.events[0].stars).length,3);
  const other=await request('register',{id:id+'other'});
  await scan(2,other.cookie);
  await scan(1,other.cookie);
  const results=await Promise.all([scan(3,other.cookie),scan(3,other.cookie),scan(1,a.cookie)]);
  assert.deepEqual(results.map(r=>r.json.events[0].rank),[2,2,1]);
  assert.equal(await DB.prepare('SELECT COUNT(*) AS n FROM fan_finishes').first('n'),2);
  assert.equal(await DB.prepare('SELECT COUNT(*) AS n FROM fan_checkins').first('n'),6);
});

test('a second event, even in the same city, has independent points and ranking',async t=>{
  const {env,request,scan}=setup(t);
  events.push({...events[0],id:'second',spots:['x'],keys:'TEST_POINTS'});
  t.after(()=>events.pop());
  env.TEST_POINTS='second-key';
  const member=await request('register',{id});
  await scan(2,member.cookie);
  const r=await request('scan',{event:'second',spot:'x',key:'second-key'},member.cookie);
  assert.equal(r.json.events[0].rank,null);
  assert.equal(r.json.events[1].rank,1);
  events[1].open=false;
  assert.equal((await request('scan',{event:'second',spot:'x',key:'second-key'},member.cookie)).status,400);
  assert.equal((await request('me',null,member.cookie)).json.events[1].rank,1);
});

test('missing settings, malformed scans, short IDs, cross-origin writes and retries',async t=>{
  const {env,request,DB}=setup(t);
  assert.equal((await request('scan',{event:'hangzhou-01',spot:'1',key:'wrong'})).status,400);
  assert.equal((await request('scan',{event:'hangzhou-01',spot:'4'})).status,400);
  assert.equal((await request('register',{id},'',{origin:'https://elsewhere.test'})).status,403);
  assert.equal((await request('login',{id:'short'})).status,400);
  assert.equal((await request('register',{id:'aaaaaaaaaaaaaaaaa'})).status,400);
  assert.equal(await DB.prepare('SELECT COUNT(*) AS n FROM fan_profiles').first('n'),0);
  DB.exec('UPDATE fan_limits SET hits=60');
  assert.equal((await request('login',{id})).status,429);
  delete env.FAN_ID_SECRET;
  assert.equal((await request('me')).status,503);
});
