import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createD1 } from '../scripts/local-storage.mjs';
import { handleFan } from '../server/fans.mjs';
import { events } from '../server/fan-events.mjs';

const migration=readFileSync(new URL('../setup/fan-database.sql',import.meta.url),'utf8');
const id='cloudy-waters-4567';
const origin='https://aircans.test';
const codes=['fanTestPoint0001','fanTestPoint0002','fanTestPoint0003'];
const digest=code=>createHash('sha256').update(code).digest('hex');
function setup(t) {
  const DB=createD1(':memory:',migration);
  const original=events[0].hashes;
  events[0].hashes=codes.map(digest);
  t.after(()=>{events[0].hashes=original;});
  t.after(()=>DB.close());
  const env={FAN_DB:DB,FAN_ID_SECRET:'private-test-pepper'.repeat(3)};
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
  const scan=(n,cookie)=>request('scan',{event:'hangzhou-01',code:codes[n-1]},cookie);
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
  assert.equal(await DB.prepare('SELECT COUNT(*) AS n FROM fan_checkins WHERE rank IS NOT NULL').first('n'),2);
  assert.equal(await DB.prepare('SELECT COUNT(*) AS n FROM fan_checkins').first('n'),2);
});

test('a second event, even in the same city, has independent points and ranking',async t=>{
  const {env,request,scan}=setup(t);
  events.push({...events[0],id:'second',spots:['x'],hashes:[digest('secondTestKey001')]});
  t.after(()=>events.pop());
  const member=await request('register',{id});
  await scan(2,member.cookie);
  assert.equal((await request('scan',{event:'second',code:codes[1]},member.cookie)).status,400);
  const r=await request('scan',{event:'second',code:'secondTestKey001'},member.cookie);
  assert.equal(r.json.events[0].rank,null);
  assert.equal(r.json.events[1].rank,1);
  events[1].open=false;
  assert.equal((await request('scan',{event:'second',code:'secondTestKey001'},member.cookie)).status,400);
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
  assert.equal((await request('scan',{event:'hangzhou-01',code:'localDemoPoint01'})).status,400);
  assert.equal((await request('register',{id:'123456789012'})).status,400);
  assert.equal((await request('register',{id:'aircans123456'})).status,400);
  assert.equal((await request('register',{id:'abcdefabcdef'})).status,400);
  env.DB=DB;
  delete env.FAN_DB;
  assert.equal((await request('me')).status,503);
  env.FAN_DB=DB;
  delete env.FAN_ID_SECRET;
  assert.equal((await request('me')).status,503);
});

test('display names are optional, checked on creation and edit, and separate from private IDs',async t=>{
  const {request,DB}=setup(t);
  assert.equal(await DB.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE type='table' AND name GLOB 'fan_*'").first('n'),4);
  assert.equal(await DB.prepare('SELECT COUNT(*) AS n FROM fan_name_rules').first('n'),22);
  for(const displayName of ['Ａ．ＩＲ','艾 热','这是艾热·工 作 室','用户\u202e名','a'.repeat(25),id]){
    assert.equal((await request('register',{id,displayName})).status,400);
  }
  const a=await request('register',{id,displayName:'  今天喜欢艾热  '});
  assert.equal(a.json.displayName,'今天喜欢艾热');
  assert.deepEqual(Object.keys(a.json).sort(),['displayName','events','member']);
  assert.equal((await request('name',{displayName:'杭州星星'})).status,401);
  for(const displayName of [id,'','ＡＩＲ','官方 客服01']){
    assert.equal((await request('name',{displayName},a.cookie)).status,400);
  }
  DB.exec("INSERT INTO fan_name_rules(term,match_mode) VALUES('杭州','contains')");
  assert.equal((await request('name',{displayName:'杭州星星'},a.cookie)).status,400);
  DB.exec("UPDATE fan_name_rules SET enabled=0 WHERE term='杭州'");
  assert.equal((await request('name',{displayName:'杭州星星'},a.cookie)).json.displayName,'杭州星星');
  assert.equal((await request('login',{id})).json.displayName,'杭州星星');
  const b=await request('register',{id:id+'X'});
  assert.match(b.json.displayName,/^热气球\d{4}$/);
});

test('guest completion waits for login, keeps first timestamps and never reassigns a rank',async t=>{
  const {request,scan,DB}=setup(t);
  const guest=await scan(1);
  await scan(2,guest.cookie);
  const done=await scan(3,guest.cookie);
  assert.equal(done.json.events[0].rank,null);
  const a=await request('register',{id,merge:true},guest.cookie);
  assert.equal(a.json.events[0].rank,1);
  assert.equal(a.json.events[0].completed,done.json.events[0].stars['3'].t);
  const g=await scan(2);
  const again=await request('login',{id,merge:true},g.cookie);
  assert.deepEqual(again.json.events,a.json.events);
  const expired=await scan(1);
  DB.exec('UPDATE fan_sessions SET expires_at=0');
  await request('login',{id});
  assert.equal((await request('me',null,expired.cookie)).json.member,false);
  assert.equal(await DB.prepare('SELECT COUNT(*) AS n FROM fan_profiles').first('n'),1);
  assert.equal(await DB.prepare('SELECT COUNT(*) AS n FROM fan_checkins').first('n'),1);
});

test('only the short code selects the spot, invalid or old links create no guest',async t=>{
  const {request,DB}=setup(t);
  const event='hangzhou-01';
  for(const code of [null,{},'',codes[0].toLowerCase(),codes[1]+'0','0000000000000000','a/'.repeat(8)]) {
    const bad=await request('scan',{event,code});
    assert.equal(bad.status,400);
    assert.equal(bad.setCookie,null);
  }
  assert.equal((await request('scan',{event,spot:'1',key:codes[0]})).status,400);
  assert.equal(await DB.prepare('SELECT COUNT(*) AS n FROM fan_profiles').first('n'),0);
  const good=await request('scan',{event,code:codes[2],spot:'1'});
  assert.equal(good.json.spot,'3');
  assert.deepEqual(Object.keys(good.json.events[0].stars),['3']);
  assert.ok(!JSON.stringify(good.json).includes(codes[2]));
  const again=await request('scan',{event,code:codes[2]},good.cookie);
  assert.equal(again.json.added,false);
  assert.equal(again.json.spot,'3');
  assert.deepEqual(again.json.events,good.json.events);
});

test('live event metadata maps each spot to a distinct code digest',()=>{
  for(const e of events) {
    assert.equal(e.hashes.length,e.spots.length);
    assert.equal(new Set(e.hashes).size,e.spots.length);
    assert.ok(e.hashes.every(h=>/^[a-f0-9]{64}$/.test(h)));
  }
});

test('one-field registration saves guest progress, conflicts and typos keep it unclaimed',async t=>{
  const {request,scan,DB}=setup(t);
  const taken=await request('register',{id});
  const guest=await scan(1);
  const before=guest.json.events;
  const conflict=await request('register',{id,merge:true},guest.cookie);
  assert.equal(conflict.status,409);
  assert.equal(conflict.setCookie,null);
  assert.equal((await request('login',{id:id+'typo',merge:true},guest.cookie)).status,401);
  assert.equal((await request('register',{id:id+'missing',merge:true})).status,409);
  assert.deepEqual((await request('me',null,guest.cookie)).json.events,before);
  assert.deepEqual((await request('me',null,taken.cookie)).json.events[0].stars,{});
  const saved=await request('register',{id:id+'unique',merge:true},guest.cookie);
  assert.equal(saved.status,200);
  assert.match(saved.json.displayName,/^热气球\d{4}$/);
  assert.deepEqual(saved.json.events,before);
  assert.equal(await DB.prepare('SELECT COUNT(*) AS n FROM fan_profiles').first('n'),2);
  assert.deepEqual((await request('login',{id:id+'unique'})).json.events,before);
});

test('eight-character IDs work for signup and login, but stay private on rename',async t=>{
  const {request}=setup(t);
  const shortId='星河Loft27';
  const tooShort=await request('register',{id:shortId.slice(0,-1)});
  assert.equal(tooShort.status,400);
  assert.match(tooShort.json.error,/8～64/);
  for (const bad of ['12345678','abcdabcd','abc de87','A'.repeat(60)+'bcdef'])
    assert.equal((await request('register',{id:bad})).status,400);
  const result=await request('register',{id:shortId});
  assert.equal(result.status,200);
  assert.equal((await request('login',{id:shortId})).status,200);
  const duplicate=await request('register',{id:shortId});
  assert.equal(duplicate.status,409);
  assert.equal(duplicate.json.error,'ID已重复');
  assert.equal((await request('name',{displayName:shortId},result.cookie)).status,400);
  assert.equal((await request('register',{id:'A'.repeat(59)+'bcdef'})).status,200);
});

test('guest progress follows the same 30-day session across pages and scans',async t=>{
  const {scan,request,DB}=setup(t);
  const first=await scan(1);
  assert.match(first.setCookie,/Max-Age=2592000;/);
  const second=await scan(2,first.cookie);
  assert.equal(second.setCookie,null);
  const saved=await request('me',null,first.cookie);
  assert.deepEqual(Object.keys(saved.json.events[0].stars),['1','2']);
  assert.equal(await DB.prepare('SELECT COUNT(*) AS n FROM fan_checkins').first('n'),1);
  assert.deepEqual((await request('me')).json.events[0].stars,{});
  DB.exec('UPDATE fan_sessions SET expires_at=0');
  assert.deepEqual((await request('me',null,first.cookie)).json.events[0].stars,{});
});

test('guest poster signature belongs to the completed event and survives registration',async t=>{
  const {request,scan}=setup(t);
  const event='hangzhou-01';
  const guest=await scan(1);
  const sign=nickname=>request('poster',{event,nickname},guest.cookie);
  assert.equal((await sign('未集齐')).status,409);
  await scan(2,guest.cookie);
  const done=await scan(3,guest.cookie);
  assert.equal(done.json.events[0].posterName,null);
  assert.equal((await request('poster',{event,nickname:'错误会话'})).status,409);
  for(const bad of ['  ','＠','哈'.repeat(17),'艾热官方','Ａ.I.R',true]){
    assert.equal((await sign(bad)).status,400);
  }
  assert.equal((await sign(' ＠小云朵 ')).json.posterName,'小云朵');
  const before=(await request('me',null,guest.cookie)).json.events[0];
  assert.equal(before.posterName,'小云朵');
  assert.equal(before.rank,null);
  assert.deepEqual(before.stars,done.json.events[0].stars);
  const saved=await request('register',{id,merge:true},guest.cookie);
  assert.equal(saved.json.events[0].rank,1);
  assert.equal(saved.json.events[0].completed,before.stars['3'].t);
  assert.equal(saved.json.events[0].posterName,'小云朵');
  assert.notEqual(saved.json.displayName,'小云朵');
  assert.equal((await request('poster',{event,nickname:'改名'},saved.cookie)).json.posterName,'改名');
  saved.json.events[0].posterName='改名';
  await request('name',{displayName:'另一座城市'},saved.cookie);
  assert.deepEqual((await request('login',{id})).json.events,saved.json.events);
});

test('guest nickname or explicit anonymity merges into existing ID without overwriting profile or rank',async t=>{
  const {request,scan}=setup(t);
  const event='hangzhou-01';
  const account=await request('register',{id,displayName:'晴空'});
  await scan(2,account.cookie);
  let previous;
  for(const nickname of ['云边','星星','']){
    const guest=await scan(1);
    await scan(2,guest.cookie);
    await scan(3,guest.cookie);
    assert.equal((await request('poster',{event,nickname},guest.cookie)).status,200);
    const merged=await request('login',{id,merge:true},guest.cookie);
    assert.equal(merged.status,200);
    assert.equal(merged.json.displayName,'晴空');
    const record=merged.json.events[0];
    assert.equal(record.posterName,nickname);
    assert.equal(record.rank,1);
    assert.equal(typeof record.completed,'number');
    assert.equal(Object.keys(record.stars).length,3);
    if (previous) assert.equal(record.completed,previous.completed);
    previous=record;
  }
});

test('a guest must change a signature that would expose the private ID before claiming',async t=>{
  const {request,scan}=setup(t);
  const guest=await scan(1);
  await scan(2,guest.cookie);
  await scan(3,guest.cookie);
  const event='hangzhou-01', privateId='HelloSky82';
  const sign=nickname=>request('poster',{event,nickname},guest.cookie);
  await sign(privateId);
  const blocked=await request('register',{id:privateId,merge:true},guest.cookie);
  assert.equal(blocked.status,400);
  assert.match(blocked.json.error,/海报昵称/);
  await sign('');
  const saved=await request('register',{id:privateId,merge:true},guest.cookie);
  assert.equal(saved.json.events[0].posterName,'');
  assert.equal(saved.json.events[0].rank,1);
});

test('members cannot use their private ID for the poster signature',async t=>{
  const {request,scan}=setup(t);
  const id='Summer62';
  const {cookie}=await request('register',{id});
  for (const i of [3,1,2]) await scan(i,cookie);
  const sign=nickname=>request('poster',{event:'hangzhou-01',nickname},cookie);
  assert.equal((await sign('@'+id)).status,400);
  assert.equal((await sign('云朵')).json.posterName,'云朵');
  assert.equal((await sign('')).json.posterName,'');
  const [record]=(await request('me',null,cookie)).json.events;
  assert.equal(record.rank,1);
  assert.equal(record.posterName,'');
});
