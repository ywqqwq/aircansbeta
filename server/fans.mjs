import { events } from './fan-events.mjs';

const encoder = new TextEncoder();
const day = 86400;
const minIdLength = 8;
const maxIdLength = 64;
const duplicateId = 'ID已重复';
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
async function credential(secret, input, creating=false) {
  const id = typeof input === 'string' ? input.trim().normalize('NFC') : '';
  const length = [...id].length;
  if (length < minIdLength || length > maxIdLength || /[\s\p{C}]/u.test(id))
    fail(400,`请用 ${minIdLength}～${maxIdLength} 个字符，不含空格。`);
  if (new Set(id).size < 5) fail(400,'请避免简单重复，至少使用 5 种不同的字符。');
  const simple = id.toLowerCase().replace(/^(aircans|air|password|qwerty|abcdef)/,'');
  if (creating && (/^(.{1,8})\1+$/iu.test(id) ||
      ['12345678901234567890','098765432109876543210','abcdefghijklmnopqrstuvwxyz','qwertyuiopasdfghjklzxcvbnm']
        .some(sequence=>sequence.includes(simple))))
    fail(400,'这个 ID 太容易猜到，请换一个或随机生成。');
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

const compact = value => value.normalize('NFKC').toLowerCase().replace(/[\p{Z}\p{P}\p{S}\p{C}\p{M}\s]/gu,'');

function containsId(name,id) {
  const normalized = compact(id);
  return name.includes(id) || (normalized && compact(name).includes(normalized));
}

async function displayName(db, input, {id, secret, existingKey, poster=false}) {
  const label = poster ? '昵称' : '用户名';
  const max = poster ? 16 : 24;
  if (input!=null && typeof input!=='string') fail(400,'请输入用户名。');
  const name = input?.trim().normalize('NFC') ||
    '热气球' + String(crypto.getRandomValues(new Uint32Array(1))[0]%10000).padStart(4,'0');
  const plain = compact(name);
  const length = [...name].length;
  if (!plain || length>max || /\p{C}|[\p{Zl}\p{Zp}]/u.test(name))
    fail(400,`${label}最多 ${max} 个字符，请包含文字或数字。`);
  // The ID is private. On rename we only have its derived key to compare.
  if ((id && containsId(name,id)) ||
      (existingKey && length>=minIdLength && !/\s/u.test(name) && new Set(name).size>=5 &&
       await credential(secret,name)===existingKey))
    fail(400,`请不要把私密 ID 作为${label}。`);
  const {results} = await db.prepare('SELECT term,match_mode FROM fan_name_rules WHERE enabled=1').all();
  if (results.some(rule=>{
    const term = compact(rule.term);
    return term && (rule.match_mode==='exact' ? plain===term : plain.includes(term));
  })) fail(400,`这个${label}不可用，请换一个。`);
  return name;
}

// Allocate once, in the same D1 batch as the scan or guest merge.
function finish(db, userId, event) {
  return db.prepare(`UPDATE fan_checkins
    SET rank=(SELECT COALESCE(MAX(rank),0)+1 FROM fan_checkins WHERE event_id=?),
        completed_at=(SELECT MAX(value) FROM json_each(fan_checkins.spots) WHERE key IN (${event.spots.map(()=>'?').join(',')}))
    WHERE user_id=? AND event_id=? AND rank IS NULL AND
      (SELECT COUNT(*) FROM json_each(fan_checkins.spots) WHERE key IN (${event.spots.map(()=>'?').join(',')}))=?`)
    .bind(event.id,...event.spots,userId,event.id,...event.spots,event.spots.length);
}

async function snapshot(db, profile) {
  const {results} = await db.prepare(
    'SELECT event_id,spots,rank,completed_at FROM fan_checkins WHERE user_id=?'
  ).bind(profile?.id ?? null).all();
  return {
    member: !!profile?.credential,
    displayName: profile?.display_name ?? null,
    events: events.map(({id,title,city,path,open,spots}) => {
      const row = results.find(r=>r.event_id===id);
      const times = JSON.parse(row?.spots ?? '{}');
      const stars = Object.fromEntries(spots.filter(s=>Object.hasOwn(times,s)).map(s=>[s,{t:times[s]}]));
      return {id,title,city,path,open,stars,total:spots.length,posterName:times._posterName ?? null,rank:row?.rank ?? null,completed:row?.completed_at ?? null};
    })
  };
}

export async function handleFan(request, env, {local=false,localCodes=[]}={}) {
  const {FAN_DB:db,FAN_ID_SECRET:secret} = env;
  const url = new URL(request.url);
  const action = url.pathname.slice('/api/fan/'.length);
  const now = Date.now(), seconds = Math.floor(now/1000);
  const name = local ? 'air_fan_local' : '__Host-air_fan';
  const headers = new Headers({'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'});
  const reply = (data,status=200) => Response.json(data,{status,headers});
  const cookie = (token,age) => headers.set('Set-Cookie',name+'='+token+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+age+(local?'':'; Secure'));
  try {
    if (!db || typeof secret!=='string' || secret.length<32) fail(503,'足迹服务尚未配置，请稍后再试。');
    if (!['me','scan','login','register','logout','name','poster'].includes(action)) fail(404,'地址无效');
    if (request.method !== (action==='me'?'GET':'POST')) fail(405,'请求方法无效');
    if (action!=='me' && (request.headers.get('origin')!==url.origin || request.headers.get('X-Air-Fan')!=='1'))
      fail(403,'请从本站重新打开。');
    const raw = (request.headers.get('cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1);
    const hash = raw && /^[a-f0-9]{64}$/.test(raw) ? await digest(raw) : null;
    const current = hash ? await db.prepare(`SELECT p.id,p.credential,p.display_name FROM fan_sessions s
      JOIN fan_profiles p ON p.id=s.user_id WHERE s.digest=? AND s.expires_at>?`).bind(hash,seconds).first() : null;
    if (action==='me') return reply(await snapshot(db,current));
    if (action==='logout') {
      if (hash) await db.prepare('DELETE FROM fan_sessions WHERE digest=?').bind(hash).run();
      cookie('',0);
      return reply({ok:true});
    }
    const body = await bodyOf(request);
    if (action==='name') {
      if (!current?.credential) fail(401,'请先登录。');
      if (typeof body.displayName!=='string' || !body.displayName.trim()) fail(400,'请输入用户名。');
      const value = await displayName(db,body.displayName,{secret,existingKey:current.credential});
      await db.prepare('UPDATE fan_profiles SET display_name=? WHERE id=?').bind(value,current.id).run();
      return reply(await snapshot(db,{...current,display_name:value}));
    }

    // Poster signatures belong to one edition. An empty string is an explicit
    // anonymous choice, while a missing _posterName means we have not asked yet.
    if (action==='poster') {
      if (!current) fail(409,'登录状态已改变，请刷新星图。');
      const event = events.find(e=>e.id===body.event);
      if (!event || typeof body.nickname!=='string') fail(400,'请检查场次和昵称。');
      const name = body.nickname.trim().replace(/^[@＠]+/u,'').trim();
      if (!name && body.nickname!=='') fail(400,'请输入昵称，或选择匿名生成。');
      const posterName = name ? await displayName(db,name,{poster:true,secret,existingKey:current.credential}) : '';
      const saved = await db.prepare(`UPDATE fan_checkins
        SET spots=json_set(spots,'$._posterName',?)
        WHERE user_id=? AND event_id=? AND
          (SELECT COUNT(*) FROM json_each(fan_checkins.spots) WHERE key IN (${event.spots.map(()=>'?').join(',')}))=?
        RETURNING event_id`).bind(posterName,current.id,event.id,...event.spots,event.spots.length).first();
      if (!saved) fail(409,'请先集齐这一站的星星。');
      return reply({posterName});
    }

    const ops = [];
    const issue = async (id,age) => {
      const token = random();
      // Guests have a single session. Remove expired guests before their sessions.
      ops.push(db.prepare(`DELETE FROM fan_profiles WHERE credential IS NULL AND id IN
        (SELECT user_id FROM fan_sessions WHERE expires_at<=?)`).bind(seconds));
      ops.push(db.prepare('DELETE FROM fan_sessions WHERE expires_at<=?').bind(seconds));
      ops.push(db.prepare('INSERT INTO fan_sessions(digest,user_id,expires_at) VALUES (?,?,?)').bind(await digest(token),id,seconds+age));
      return () => cookie(token,age);
    };
    if (action==='scan') {
      const event = events.find(e=>e.id===body.event);
      if (!event || !event.open) fail(400,'这场活动未开放打卡。');
      // Only the server maps a code to a spot. Never accept a client-selected spot.
      if (typeof body.code!=='string' || !/^[A-Za-z0-9]{16}$/.test(body.code))
        fail(400,'链接无效，请在现场重新扫码。');
      let index = event.hashes.indexOf(await digest(body.code));
      if (index<0 && local && event.id==='hangzhou-01') index = localCodes.indexOf(body.code);
      const spot = event.spots[index];
      if (!spot) fail(400,'链接无效，请在现场重新扫码。');
      const profile = current || {id:crypto.randomUUID()};
      if (!current) ops.push(db.prepare('INSERT INTO fan_profiles(id,created_at) VALUES (?,?)').bind(profile.id,seconds));
      const setCookie = current ? null : await issue(profile.id,30*day);
      ops.push(db.prepare(`INSERT INTO fan_checkins(user_id,event_id,spots) VALUES(?,?,json_object(?,?))
        ON CONFLICT(user_id,event_id) DO UPDATE SET spots=json_patch(fan_checkins.spots,excluded.spots)
        WHERE NOT EXISTS(SELECT 1 FROM json_each(fan_checkins.spots) WHERE key=?) RETURNING user_id`)
        .bind(profile.id,event.id,spot,now,spot));
      const i = ops.length-1;
      if (profile.credential) ops.push(finish(db,profile.id,event));
      const result = await db.batch(ops);
      setCookie?.();
      return reply({...await snapshot(db,profile),spot,added:!!result[i].results.length});
    }

    if (current?.credential) fail(409,'已经登录，请先退出当前账户。');
    if (!current && body.merge===true) fail(409,'未找到本机的游客进度，请刷新页面再试。');
    if (current && body.merge!==true) fail(409,'本机有新的打卡记录，请刷新后确认合并。');
    const key = await credential(secret,body.id,action==='register');
    let target = await db.prepare('SELECT id,credential,display_name FROM fan_profiles WHERE credential=?').bind(key).first();
    if (action==='register') {
      if (target) fail(409,duplicateId);
      const value = await displayName(db,body.displayName,{id:body.id.trim().normalize('NFC')});
      target = {id:crypto.randomUUID(),credential:key,display_name:value};
      ops.push(db.prepare('INSERT INTO fan_profiles(id,credential,display_name,created_at) VALUES (?,?,?,?)').bind(target.id,key,value,seconds));
    } else if (!target) fail(401,'登录 ID 不正确，请检查大小写或先创建 ID。');
    if (current) {
      const {results} = await db.prepare(`SELECT json_extract(spots,'$._posterName') AS nickname
        FROM fan_checkins WHERE user_id=? AND json_type(spots,'$._posterName')='text'`).bind(current.id).all();
      const privateId = body.id.trim().normalize('NFC');
      if (results.some(row=>row.nickname && containsId(row.nickname,privateId)))
        fail(400,'海报昵称不能包含私密 ID，请先修改昵称或匿名生成。');
      // Keep the earliest timestamps and the latest guest signature, including anonymous.
      // A previously claimed rank and completion time never change.
      ops.push(db.prepare(`INSERT INTO fan_checkins(user_id,event_id,spots)
        SELECT ?,event_id,spots FROM fan_checkins WHERE user_id=?
        ON CONFLICT(user_id,event_id) DO UPDATE SET spots=(
          SELECT json_group_object(key,t) FROM (
            SELECT key,CASE WHEN key='_posterName' THEN
                COALESCE(json_extract(excluded.spots,'$._posterName'),MIN(value))
              ELSE MIN(value) END AS t FROM (
              SELECT key,value FROM json_each(excluded.spots)
              UNION ALL SELECT key,value FROM json_each(fan_checkins.spots)
            ) GROUP BY key
          )
        )`).bind(target.id,current.id));
      for (const e of events) ops.push(finish(db,target.id,e));
      ops.push(db.prepare('DELETE FROM fan_profiles WHERE id=? AND credential IS NULL').bind(current.id));
    }
    const setCookie = await issue(target.id,90*day);
    await db.batch(ops);
    setCookie();
    return reply(await snapshot(db,target));
  } catch (err) {
    if (err.status) return reply({error:err.message},err.status);
    if (/UNIQUE constraint failed: fan_profiles.credential/.test(err.message)) return reply({error:duplicateId},409);
    return reply({error:'足迹暂时无法同步，请稍后重试。'},503);
  }
}
