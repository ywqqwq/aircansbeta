import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createD1 } from '../scripts/local-storage.mjs';
import { handleFan } from '../server/fans.mjs';
import { events } from '../server/fan-events.mjs';

const migration=readFileSync(new URL('../setup/fan-database.sql',import.meta.url),'utf8');
const upgrade=readFileSync(new URL('../setup/fan-nickname.sql',import.meta.url),'utf8');
const event='hangzhou-01';
const origin='https://aircans.test';
const codes=['fanTestPoint0001','fanTestPoint0002','fanTestPoint0003'];
const digest=code=>createHash('sha256').update(code).digest('hex');
function setup(t) {
  const DB=createD1(':memory:',migration+upgrade);
  const original=events[0].hashes;
  events[0].hashes=codes.map(digest);
  t.after(()=>{events[0].hashes=original;});
  t.after(()=>DB.close());
  const env={FAN_DB:DB};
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
  const claim=(nickname,cookie)=>request('claim',{event,nickname},cookie);
  async function collect() {
    const {cookie}=await scan(3);
    await scan(1,cookie);
    await scan(2,cookie);
    return cookie;
  }
  return {DB,env,request,scan,claim,collect};
}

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

test('upgrade preserves legacy profiles without publishing old names',async t=>{
  const {DB,request}=setup(t);
  DB.exec("INSERT INTO fan_profiles(id,credential,display_name,created_at) VALUES('old','legacy','旧用户',1)");
  DB.exec("INSERT INTO fan_checkins VALUES('old','hangzhou-01','{}',1,1)");
  assert.equal((await request('history',{nickname:'旧用户'})).status,404);
  assert.equal((await request('me',null,'__Host-air_fan='+'a'.repeat(64))).json.nickname,null);
  assert.throws(()=>DB.exec("INSERT INTO fan_profiles(id,nickname,created_at) VALUES('a','Cloud',1),('b','cloud',1)"),/UNIQUE/);
});

test('only verified completion can bind a nickname, retired writers cannot alter it',async t=>{
  const {DB,request,scan,claim}=setup(t);
  assert.equal((await claim('晴天')).status,409);
  const {cookie,setCookie}=await scan(2);
  assert.match(setCookie,/^__Host-air_stars=.*HttpOnly.*SameSite=Lax.*Secure/);
  assert.equal((await claim('晴天',cookie)).status,409);
  await scan(1,cookie);
  const done=await scan(3,cookie);
  assert.equal(done.json.events[0].rank,null);
  const saved=await claim('＠晴天',cookie);
  assert.equal(saved.status,200);
  assert.equal(saved.json.nickname,'晴天');
  const [record]=saved.json.events;
  assert.equal(record.rank,1);
  assert.equal(record.posterName,'晴天');
  assert.equal(record.completed,record.stars['3'].t);
  assert.deepEqual(record.stars,done.json.events[0].stars);
  for (const action of ['name','register','login','poster'])
    assert.equal((await request(action,{event,nickname:'雨天'},cookie)).status,404);
  assert.equal((await claim('雨天',cookie)).status,409);
  assert.deepEqual((await claim('晴天',cookie)).json,saved.json);
  assert.equal((await scan(1,cookie)).json.added,false);
  assert.deepEqual((await request('me',null,cookie)).json,saved.json);
  assert.equal(await DB.prepare('SELECT COUNT(*) n FROM fan_profiles').first('n'),1);
});

test('nickname rules preserve progress through invalid submissions',async t=>{
  const {claim,collect,DB}=setup(t);
  const cookie=await collect();
  for(const name of ['','a','星'.repeat(17),'a b','ＡＩＲ','艾热官方粉','\0星星','云@朵',null,{}])
    assert.equal((await claim(name,cookie)).status,400);
  DB.exec("UPDATE fan_name_rules SET enabled=0 WHERE term='air'");
  const saved=await claim('  ＠ＡｉＲ  ',cookie);
  assert.equal(saved.json.nickname,'AiR');
  assert.equal(saved.json.events[0].rank,1);
});

test('public history is read only and does not expose raw timestamps or join a session',async t=>{
  const {request,scan,claim,collect}=setup(t);
  const owner=await collect();
  await claim('Cloud99',owner);
  const {cookie}=await scan(2);
  const before=await request('me',null,cookie);
  const result=await request('history',{nickname:'cloud99'},cookie);
  assert.equal(result.setCookie,null);
  assert.equal(result.json.nickname,'Cloud99');
  assert.deepEqual(result.json.events[0].stars,{'1':true,'2':true,'3':true});
  assert.deepEqual((await request('me',null,cookie)).json,before.json);
  assert.equal((await request('history',{nickname:'未知'})).status,404);
  assert.equal((await request('logout',{},owner)).status,200);
  assert.equal((await request('me',null,owner)).json.nickname,null);
  assert.equal((await request('history',{nickname:'Cloud99'})).status,200);
});

test('cross-city nickname association only returns this edition to the event',async t=>{
  const {request,claim,collect}=setup(t);
  const first=await collect();
  await claim('Cloud天空',first);
  events.push({...events[0],id:'cd',city:'成都',spots:['x','y'],hashes:['secondTestKey001','secondTestKey002'].map(digest)});
  t.after(()=>events.pop());
  const cd=(n,cookie)=>request('scan',{event:'cd',code:'secondTestKey00'+n},cookie);
  assert.equal((await request('scan',{event:'cd',code:codes[0]},first)).status,400);
  const one=await cd(1,first);
  assert.equal(one.json.events.length,1);
  const guest=await cd(2);
  await cd(1,guest.cookie);
  const saved=await request('claim',{event:'cd',nickname:'CLOUD天空'},guest.cookie);
  assert.equal(saved.status,200);
  assert.deepEqual(saved.json.events.map(e=>e.id),['cd']);
  assert.equal(saved.json.events[0].rank,1);
  assert.equal(saved.json.events[0].stars.x.t,one.json.events[0].stars.x.t);
  assert.equal(saved.json.events[0].posterName,'Cloud天空');
  const history=await request('history',{nickname:'cloud天空'});
  assert.deepEqual(history.json.events.map(e=>[e.city,e.rank]),[['杭州',1],['成都',1]]);
  const current=await request('progress',{event},guest.cookie);
  assert.deepEqual(current.json.events.map(e=>e.city),['杭州']);
  events[1].open=false;
  assert.equal((await cd(1,first)).status,400);
  const closed=await request('history',{nickname:'cloud天空'});
  assert.deepEqual(closed.json.events[1],{...history.json.events[1],open:false});
});

const taken='该昵称已在杭州站生成过纪念海报，请换一个昵称。';

test('concurrent case-varied claims keep the losing browser independent and able to rename',async t=>{
  const {claim,collect,DB,request}=setup(t);
  const a=await collect(),b=await collect();
  const saved=await Promise.all([claim('Hello88',a),claim('hello88',b)]);
  assert.deepEqual(saved.map(x=>x.status).sort(),[200,409]);
  const winner=saved.findIndex(r=>r.status===200);
  const other=[b,a][winner];
  assert.equal(saved[winner].json.events[0].rank,1);
  assert.deepEqual(saved[1-winner].json,{error:taken});
  const retry=await claim('＠ＨＥＬＬＯ８８',other);
  assert.equal(retry.status,409);
  assert.deepEqual(retry.json,{error:taken});
  const progress=(await request('progress',{event},other)).json;
  assert.equal(progress.nickname,null);
  assert.equal(progress.events[0].rank,null);
  assert.equal(Object.keys(progress.events[0].stars).length,3);
  const next=await claim('另一人',other);
  assert.equal(next.json.events[0].rank,2);
  assert.deepEqual((await request('progress',{event},[a,b][winner])).json,saved[winner].json);
  assert.equal(await DB.prepare('SELECT COUNT(*) n FROM fan_checkins').first('n'),2);
});

test('two guests targeting an existing nickname can only claim this edition once, loser can stay anonymous',async t=>{
  const {DB,claim,collect,request}=setup(t);
  DB.exec("INSERT INTO fan_profiles(id,nickname,created_at) VALUES('existing','星光',1)");
  const guests=await Promise.all([collect(),collect()]);
  const results=await Promise.all(guests.map(cookie=>claim('星光',cookie)));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const loser=results.findIndex(r=>r.status===409);
  assert.deepEqual(results[loser].json,{error:taken});
  const anon=await request('claim',{event,anonymous:true},guests[loser]);
  assert.equal(anon.json.events[0].rank,2);
  assert.equal(anon.json.events[0].posterName,'');
  assert.equal((await request('history',{nickname:'星光'})).json.events[0].rank,1);
});

test('mixed concurrent claims share unique ranks and the schema rejects duplicate ranks',async t=>{
  const {DB,claim,collect,request}=setup(t);
  const guests=await Promise.all(Array.from({length:50},()=>collect()));
  const results=await Promise.all(guests.map((cookie,i)=>i%2
    ? claim('星光'+i,cookie)
    : request('claim',{event,anonymous:true},cookie)));
  assert.ok(results.every(r=>r.status===200));
  assert.deepEqual(results.map(r=>r.json.events[0].rank).sort((a,b)=>a-b),guests.map((_,i)=>i+1));
  assert.throws(()=>DB.exec("UPDATE fan_checkins SET rank=1 WHERE rank=2"),
    /UNIQUE constraint failed: fan_checkins.event_id, fan_checkins.rank/);
});

test('racing claims on one visitor cannot re-use scans for a second nickname',async t=>{
  const {collect,claim,DB}=setup(t);
  const cookie=await collect();
  const results=await Promise.all([claim('昵称甲',cookie),claim('昵称乙',cookie)]);
  assert.deepEqual(results.map(x=>x.status).sort(),[200,409]);
  assert.equal(await DB.prepare('SELECT COUNT(*) n FROM fan_profiles').first('n'),1);
});

test('session cleanup discards expired guests but never named records',async t=>{
  const {request,claim,collect,scan,DB}=setup(t);
  const cookie=await collect();
  await claim('云海99',cookie);
  await scan(1);
  DB.exec('UPDATE fan_sessions SET expires_at=0');
  await scan(2);
  assert.equal(await DB.prepare('SELECT COUNT(*) n FROM fan_profiles').first('n'),2);
  assert.equal((await request('history',{nickname:'云海99'})).json.events[0].rank,1);
});

test('reject cross-origin requests, malformed writes and missing database',async t=>{
  const {request,env}=setup(t);
  assert.equal((await request('scan',{event,code:codes[0]},'',{origin:'https://elsewhere.test'})).status,403);
  assert.equal((await request('claim',{})).status,400);
  assert.equal((await request('history')).status,405);
  assert.equal((await request('scan',{event,code:'localDemoPoint01'})).status,400);
  delete env.FAN_DB;
  assert.equal((await request('me')).status,503);
});

test('clearing test rows in a disposable database resets ranks, not rules or uniqueness',async t=>{
  const {DB,request,claim,collect}=setup(t);
  const ruleCount=()=>DB.prepare('SELECT COUNT(*) AS n FROM fan_name_rules').first('n');
  const rules=await ruleCount();
  const old=await collect();
  await claim('旧昵称',old);
  assert.equal((await claim('旧昵称乙',await collect())).json.events[0].rank,2);
  // setup() always uses :memory:. No remote database is involved.
  DB.exec('DELETE FROM fan_checkins; DELETE FROM fan_sessions; DELETE FROM fan_profiles;');
  assert.equal((await request('me',null,old)).json.nickname,null);
  assert.equal((await request('history',{nickname:'旧昵称'})).status,404);
  assert.equal(await ruleCount(),rules);
  const fresh=await collect();
  assert.equal((await claim('管理员',fresh)).status,400);
  assert.equal((await claim('新昵称',fresh)).json.events[0].rank,1);
  assert.throws(()=>DB.exec("INSERT INTO fan_profiles(id,nickname,created_at) VALUES('another','新昵称',1)"),/UNIQUE/);
});

test('anonymous completion requires all scans, is stable, and uses the shared numbering sequence',async t=>{
  const {request,claim,collect,scan,DB}=setup(t);
  const anon=cookie=>request('claim',{event,anonymous:true},cookie);
  assert.equal((await anon()).status,409);
  const {cookie}=await scan(2);
  assert.equal((await anon(cookie)).status,409);
  await scan(1,cookie);
  await scan(3,cookie);
  assert.equal((await request('claim',{event,anonymous:true,nickname:'同名'},cookie)).status,400);
  const [one,two]=await Promise.all([anon(cookie),anon(cookie)]);
  assert.equal(one.status,200);
  assert.deepEqual(two.json,one.json);
  assert.equal(one.json.nickname,null);
  const [poster]=one.json.events;
  assert.equal(poster.posterName,'');
  assert.equal(poster.rank,1);
  assert.equal(poster.completed,poster.stars['3'].t);
  assert.deepEqual((await request('progress',{event},cookie)).json,one.json);
  assert.deepEqual((await request('me',null,cookie)).json.events[0].stars,{});
  const duplicate=await scan(3,cookie);
  assert.equal(duplicate.json.added,false);
  assert.deepEqual(duplicate.json.events,[poster]);
  assert.equal((await request('scan',{event,code:'0000000000000000'},cookie)).status,400);
  assert.equal((await claim('改署名',cookie)).status,409);
  const other=await collect();
  assert.equal((await claim('另一人',other)).json.events[0].rank,2);
  assert.equal((await anon(other)).status,409);
  const third=await anon(await collect());
  assert.equal(third.json.events[0].rank,3);
  DB.exec('UPDATE fan_sessions SET expires_at=0');
  assert.equal((await anon(await collect())).json.events[0].rank,4);
  assert.equal(await DB.prepare('SELECT COUNT(*) n FROM fan_checkins WHERE rank IS NOT NULL').first('n'),4);
});

test('anonymous editions stay out of nickname archives before and after signing in other cities',async t=>{
  const {request,collect}=setup(t);
  const cookie=await collect();
  const anon=(event)=>request('claim',{event,anonymous:true},cookie);
  const first=await anon(event);
  for (const id of ['cd','sz']) {
    events.push({...events[0],id,city:id,spots:['x'],hashes:[digest('secondTestKey001')]});
    t.after(()=>events.pop());
    const scanned=await request('scan',{event:id,code:'secondTestKey001'},cookie);
    assert.equal(scanned.json.events[0].rank,null);
    const res=id==='cd' ? await request('claim',{event:id,nickname:'星光'},cookie) : await anon(id);
    assert.equal(res.status,200);
    assert.equal(res.json.events[0].rank,1);
    assert.equal(res.json.events[0].posterName,id==='cd'?'星光':'');
  }
  const records=await request('history',{nickname:'星光'});
  assert.deepEqual(records.json.events.map(e=>e.id),['cd']);
  assert.deepEqual((await request('progress',{event},cookie)).json,first.json);
  assert.equal((await request('progress',{event:'sz'},cookie)).json.events[0].posterName,'');
});

test('competing named and anonymous choices cannot duplicate a completed poster',async t=>{
  const {request,claim,collect,DB}=setup(t);
  const cookie=await collect();
  const result=await Promise.all([claim('同行',cookie),request('claim',{event,anonymous:true},cookie)]);
  assert.deepEqual(result.map(e=>e.status).sort(),[200,409]);
  assert.equal(await DB.prepare('SELECT COUNT(*) n FROM fan_checkins').first('n'),1);
  assert.deepEqual((await request('progress',{event},cookie)).json,result.find(e=>e.status===200).json);
});
