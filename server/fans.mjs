import { events } from './fan-events.mjs';

const encoder = new TextEncoder();
const day = 86400;
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const digest = async text => hex(await crypto.subtle.digest('SHA-256',encoder.encode(text)));
const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };

async function keyed(secret, text) {
  const key = await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hex(await crypto.subtle.sign('HMAC',key,encoder.encode(text)));
}

// The private ID is the only factor. A stable, secret-keyed lookup is required
// because there is no public username to look up a per-account salt.
async function credential(secret, input) {
  const id = typeof input === 'string' ? input.trim().normalize('NFC') : '';
  if ([...id].length < 12 || [...id].length > 64 || /[\s\p{C}]/u.test(id) || new Set(id).size < 5)
    fail(400,'请用 12～64 个字符，不含空格，避免简单重复。');
  const material = await keyed(secret, 'aircans/fan/v1/' + id);
  const key = await crypto.subtle.importKey('raw',encoder.encode(material),'PBKDF2',false,['deriveBits']);
  return hex(await crypto.subtle.deriveBits({
    name:'PBKDF2', salt:encoder.encode('aircans-private-id-v1'), iterations:100000, hash:'SHA-256'
  },key,256));
}

async function bodyOf(request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) fail(415,'请求格式错误');
  if (!request.body || Number(request.headers.get('content-length')) > 2048) fail(400,'请求内容无效');
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = '', size = 0;
  while (true) {
    const {value,done} = await reader.read();
    if (done) break;
    if ((size += value.length) > 2048) { await reader.cancel(); fail(400,'请求过长'); }
    text += decoder.decode(value,{stream:true});
  }
  try {
    const body = JSON.parse(text + decoder.decode());
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {}
  fail(400,'请求内容无效');
}

async function limit(db, secret, ip, action, now) {
  const window = Math.floor(now / 600);
  const bucket = await keyed(secret,['limit',action,window,ip].join('/'));
  const hits = await db.prepare(`INSERT INTO fan_limits VALUES (?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 RETURNING hits`)
    .bind(bucket,(window+1)*600).first('hits');
  if (hits > (action === 'scan' ? 360 : 60)) fail(429,'操作太频繁，请稍后再试。');
  if (hits === 1) {
    await db.batch([
      db.prepare('DELETE FROM fan_limits WHERE expires_at<=?').bind(now),
      db.prepare('DELETE FROM fan_sessions WHERE expires_at<=?').bind(now),
      db.prepare(`DELETE FROM fan_profiles WHERE credential IS NULL AND created_at<?
        AND NOT EXISTS (SELECT 1 FROM fan_sessions WHERE owner=fan_profiles.id)`).bind(now-30*day)
    ]);
  }
}

// D1 batch serializes the check-in and allocation together. A guest gets a
// permanent position only on claiming the collection. Repeated scans are inert.
function finish(db, owner, event) {
  return db.prepare(`INSERT INTO fan_finishes (owner,event,position,completed)
    SELECT ?,?,COALESCE((SELECT MAX(position) FROM fan_finishes WHERE event=?),0)+1,
           MAX(arrived) FROM fan_checkins
    WHERE owner=? AND event=? AND spot IN (${event.spots.map(()=>'?').join(',')})
    HAVING COUNT(*)=? ON CONFLICT(owner,event) DO NOTHING`)
    .bind(owner,event.id,event.id,owner,event.id,...event.spots,event.spots.length);
}

async function snapshot(db, profile) {
  const [marks, finishes] = profile ? await db.batch([
    db.prepare('SELECT event,spot,arrived FROM fan_checkins WHERE owner=?').bind(profile.id),
    db.prepare('SELECT event,position,completed FROM fan_finishes WHERE owner=?').bind(profile.id)
  ]) : [{results:[]},{results:[]}];
  return {
    member: !!profile?.member,
    events: events.map(({id,title,city,path,open,spots}) => {
      const result = finishes.results.find(f=>f.event===id);
      const stars = Object.fromEntries(marks.results.filter(r=>r.event===id && spots.includes(r.spot))
        .map(r=>[r.spot,{t:r.arrived}]));
      return {id,title,city,path,open,stars,total:spots.length,rank:result?.position ?? null,completed:result?.completed ?? null};
    })
  };
}

export async function handleFan(request, env, {local=false}={}) {
  const {DB:db,FAN_ID_SECRET:secret} = env;
  const url = new URL(request.url);
  const action = url.pathname.slice('/api/fan/'.length);
  const now = Date.now(), seconds = Math.floor(now/1000);
  const name = local ? 'air_fan_local' : '__Host-air_fan';
  const headers = new Headers({'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'});
  const reply = (data,status=200) => Response.json(data,{status,headers});
  const cookie = (token,age) => headers.set('Set-Cookie',name+'='+token+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+age+(local?'':'; Secure'));
  try {
    if (!db || typeof secret!=='string' || secret.length<32) fail(503,'足迹服务尚未配置，请稍后再试。');
    if (!['me','scan','login','register','logout'].includes(action)) fail(404,'地址无效');
    if (request.method !== (action==='me'?'GET':'POST')) fail(405,'请求方法无效');
    if (action!=='me' && (request.headers.get('origin')!==url.origin || request.headers.get('X-Air-Fan')!=='1'))
      fail(403,'请从本站重新打开。');
    const raw = (request.headers.get('cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1);
    const hash = raw && /^[a-f0-9]{64}$/.test(raw) ? await digest(raw) : null;
    const current = hash ? await db.prepare(`SELECT p.id,p.credential IS NOT NULL AS member FROM fan_sessions s
      JOIN fan_profiles p ON p.id=s.owner WHERE s.digest=? AND s.expires_at>?`).bind(hash,seconds).first() : null;
    if (action==='me') return reply(await snapshot(db,current));
    if (action==='logout') {
      if (hash) await db.prepare('DELETE FROM fan_sessions WHERE digest=?').bind(hash).run();
      cookie('',0);
      return reply({ok:true});
    }
    const body = await bodyOf(request);
    await limit(db,secret,request.headers.get('CF-Connecting-IP')||'local',action==='scan'?'scan':'auth',seconds);
    const ops = [];
    const issue = async (id,age) => {
      const token = random();
      ops.push(db.prepare('INSERT INTO fan_sessions VALUES (?,?,?)').bind(await digest(token),id,seconds+age));
      return () => cookie(token,age);
    };
    if (action==='scan') {
      const event = events.find(e=>e.id===body.event);
      if (!event || !event.open) fail(400,'这场活动未开放打卡。');
      const codes = (env[event.keys]||'').split(',').map(x=>x.trim());
      if (codes.length!==event.spots.length || codes.some(k=>!k)) fail(503,'点位还没有配置。');
      const index = event.spots.indexOf(body.spot);
      if (index<0 || codes[index]!==body.key) fail(400,'链接无效，请在现场重新扫码。');
      const profile = current || {id:crypto.randomUUID(),member:false};
      if (!current) ops.push(db.prepare('INSERT INTO fan_profiles VALUES (?,NULL,?)').bind(profile.id,seconds));
      const setCookie = current ? null : await issue(profile.id,30*day);
      ops.push(db.prepare(`INSERT INTO fan_checkins VALUES (?,?,?,?) ON CONFLICT DO NOTHING RETURNING spot`)
        .bind(profile.id,event.id,body.spot,now));
      const i = ops.length-1;
      if (profile.member) ops.push(finish(db,profile.id,event));
      const result = await db.batch(ops);
      setCookie?.();
      return reply({...await snapshot(db,profile),added:!!result[i].results.length});
    }

    if (current?.member) fail(409,'已经登录，请先退出当前账户。');
    if (current && body.merge!==true) fail(409,'本机有新的打卡记录，请刷新后确认合并。');
    const key = await credential(secret,body.id);
    let target = await db.prepare('SELECT id FROM fan_profiles WHERE credential=?').bind(key).first();
    if (action==='register') {
      if (target) fail(409,'ID 不可用，请换一个或选择登录。');
      target = {id:crypto.randomUUID()};
      ops.push(db.prepare('INSERT INTO fan_profiles VALUES (?,?,?)').bind(target.id,key,seconds));
    } else if (!target) fail(401,'登录 ID 不正确，请检查大小写或先创建 ID。');
    if (current) {
      ops.push(db.prepare(`INSERT INTO fan_checkins SELECT ?,event,spot,arrived FROM fan_checkins
        WHERE owner=? ON CONFLICT(owner,event,spot) DO UPDATE SET arrived=MIN(arrived,excluded.arrived)`).bind(target.id,current.id));
      for (const e of events) ops.push(finish(db,target.id,e));
      ops.push(db.prepare('DELETE FROM fan_profiles WHERE id=? AND credential IS NULL').bind(current.id));
    }
    const setCookie = await issue(target.id,90*day);
    await db.batch(ops);
    setCookie();
    return reply(await snapshot(db,{id:target.id,member:true}));
  } catch (err) {
    if (err.status) return reply({error:err.message},err.status);
    if (/UNIQUE constraint failed: fan_profiles.credential/.test(err.message)) return reply({error:'ID 不可用，请换一个或选择登录。'},409);
    return reply({error:'足迹暂时无法同步，请稍后重试。'},503);
  }
}
