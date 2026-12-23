import { events } from './fan-events.mjs';

const encoder = new TextEncoder();
const day = 86400;
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const digest = async text => hex(await crypto.subtle.digest('SHA-256',encoder.encode(text)));
const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };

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

function nicknameOf(input) {
  if (typeof input!=='string') fail(400,'请输入昵称。');
  const name=input.normalize('NFKC').trim().replace(/^@+/,'').trim();
  if (!/^[\p{Script=Han}A-Za-z0-9]{2,16}$/u.test(name))
    fail(400,'昵称请用 2～16 个汉字、英文字母或数字。');
  return name;
}

async function checkRules(db,name) {
  const plain=compact(name);
  const {results} = await db.prepare('SELECT term,match_mode FROM fan_name_rules WHERE enabled=1').all();
  if (results.some(rule=>{
    const term = compact(rule.term);
    return term && (rule.match_mode==='exact' ? plain===term : plain.includes(term));
  })) fail(400,'这个昵称不可用，请换一个。');
}

// Allocate once, atomically with the final choice of signature.
const linked='EXISTS (SELECT 1 FROM fan_sessions WHERE digest=? AND user_id=?)';
function finish(db, userId, event, sessionHash=null) {
  return db.prepare(`UPDATE fan_checkins
    SET rank=(SELECT COALESCE(MAX(rank),0)+1 FROM fan_checkins WHERE event_id=?),
        completed_at=(SELECT MAX(value) FROM json_each(fan_checkins.spots) WHERE key IN (${event.spots.map(()=>'?').join(',')}))
    WHERE user_id=? AND event_id=? AND rank IS NULL AND
      (? IS NULL OR ${linked}) AND
      (SELECT COUNT(*) FROM json_each(fan_checkins.spots) WHERE key IN (${event.spots.map(()=>'?').join(',')}))=?`)
    .bind(event.id,...event.spots,userId,event.id,sessionHash,sessionHash,userId,...event.spots,event.spots.length);
}

// An event response contains only the current edition. Public history omits scan times.
async function snapshot(db, profile, edition=null, publicView=false) {
  const query='SELECT event_id,spots,rank,completed_at FROM fan_checkins WHERE user_id=?';
  const {results}=!profile ? {results:[]} : await (edition
    ? db.prepare(query+' AND event_id=?').bind(profile.id,edition.id)
    : db.prepare(query).bind(profile.id)).all();
  const nickname=profile?.nickname ?? null;
  const records=(edition ? [edition] : events).map(({id,title,city,path,open,spots})=>{
    const row=results.find(r=>r.event_id===id);
    const times=JSON.parse(row?.spots ?? '{}');
    const stars=Object.fromEntries(spots.filter(s=>Object.hasOwn(times,s)).map(s=>[s,publicView ? true : {t:times[s]}]));
    return {id,title,city,path,open,stars,total:spots.length,posterName:row?.rank ? (nickname ?? '') : null,
      rank:row?.rank ?? null,completed:row?.completed_at ?? null};
  });
  return {nickname,events:publicView ? records.filter(e=>Object.keys(e.stars).length) : records};
}

const byName = (db,name)=>db.prepare('SELECT id,nickname FROM fan_profiles WHERE nickname=?').bind(name).first();

// Give each anonymous poster its own profile, outside all nickname histories.
// Only the original live browser session can resolve this edition-specific key.
async function finishAnonymous(db,current,event,id,seconds) {
  if (!current) fail(409,'请先在同一浏览器集齐星星。');
  const placeholders=event.spots.map(()=>'?').join(',');
  const eligible=`user_id=? AND event_id=? AND rank IS NULL AND
    (SELECT COUNT(*) FROM json_each(fan_checkins.spots) WHERE key IN (${placeholders}))=?`;
  const args=[current.id,event.id,...event.spots,event.spots.length];
  await db.batch([
    db.prepare(`INSERT INTO fan_profiles(id,created_at)
      SELECT ?,? WHERE EXISTS (SELECT 1 FROM fan_checkins WHERE ${eligible})
      ON CONFLICT(id) DO NOTHING`).bind(id,seconds,...args),
    db.prepare(`UPDATE fan_checkins SET user_id=? WHERE ${eligible}`).bind(id,...args),
    finish(db,id,event)
  ]);
  const result=await snapshot(db,{id},event);
  if (!result.events[0].rank) fail(409,'请先集齐本场星星。已生成的海报不能改为匿名。');
  return result;
}

// Only a browser with a complete, server-verified set of scans may claim a nickname.
// The whole merge runs in one D1 batch. A consumed guest cannot claim a second name.
async function claim(db,current,event,name,seconds,hash) {
  if (!current) fail(409,'请先在同一浏览器集齐星星。');
  const before=await snapshot(db,current,event);
  if (Object.keys(before.events[0].stars).length!==event.spots.length) fail(409,'请先集齐本场星星。');
  if (current.nickname) {
    if (current.nickname.toLowerCase()!==name.toLowerCase()) fail(409,'昵称已确定，无法修改。');
    if (before.events[0].rank) return before;
    await db.batch([finish(db,current.id,event)]);
    const saved=await snapshot(db,current,event);
    if (!saved.events[0].rank) fail(409,'海报已在其他页面生成，请刷新星图。');
    return saved;
  }
  await checkRules(db,name);
  const target=await byName(db,name);
  const id=target?.id ?? crypto.randomUUID();
  // Recheck eligibility in the write batch in case another tab chose anonymity.
  const pending='EXISTS (SELECT 1 FROM fan_checkins WHERE user_id=? AND event_id=? AND rank IS NULL)';
  const pendingArgs=[current.id,event.id];
  const ops=[];
  // Legacy deployments sharing this D1 delete expired profiles with NULL credential.
  // A non-login marker keeps permanent archives out of that cleanup path.
  if (!target) ops.push(db.prepare(`INSERT INTO fan_profiles(id,nickname,credential,created_at)
    SELECT ?,?,?,? WHERE ${pending}`)
    .bind(id,name,'archive:'+id,seconds,...pendingArgs));
  // Reserve the nickname for this edition inside the same batch as numbering.
  // A conflicting browser must keep its guest session and all its scans.
  const link=ops.length;
  ops.push(db.prepare(`UPDATE fan_sessions SET user_id=?
    WHERE digest=? AND user_id=? AND ${pending}
      AND NOT EXISTS (SELECT 1 FROM fan_checkins WHERE user_id=? AND event_id=? AND rank IS NOT NULL)
    RETURNING user_id`).bind(id,hash,current.id,...pendingArgs,id,event.id));
  ops.push(db.prepare(`INSERT INTO fan_checkins(user_id,event_id,spots)
    SELECT ?,event_id,spots FROM fan_checkins WHERE user_id=? AND rank IS NULL AND ${linked}
      AND NOT EXISTS (SELECT 1 FROM fan_checkins AS archived
        WHERE archived.user_id=? AND archived.event_id=fan_checkins.event_id AND archived.rank IS NOT NULL)
    ON CONFLICT(user_id,event_id) DO UPDATE SET spots=(
      SELECT json_group_object(key,t) FROM (
        SELECT key,MIN(value) AS t FROM (
          SELECT key,value FROM json_each(excluded.spots)
          UNION ALL SELECT key,value FROM json_each(fan_checkins.spots)
        ) GROUP BY key
      )
    ) WHERE fan_checkins.rank IS NULL`).bind(id,current.id,hash,id,id));
  ops.push(finish(db,id,event,hash));
  ops.push(db.prepare(`DELETE FROM fan_profiles WHERE id=? AND nickname IS NULL AND credential IS NULL AND ${linked}`)
    .bind(current.id,hash,id));
  const saved=await db.batch(ops);
  if (!saved[link].results.length) {
    if (await db.prepare('SELECT 1 FROM fan_checkins WHERE user_id=? AND event_id=? AND rank IS NOT NULL')
      .bind(id,event.id).first()) fail(409,`该昵称已在${event.city}站生成过纪念海报，请换一个昵称。`);
    fail(409,'进度已在其他页面保存，请刷新星图。');
  }
  return snapshot(db,{id,nickname:target?.nickname ?? name},event);
}

export async function handleFan(request, env, {local=false,localCodes=[]}={}) {
  const {FAN_DB:db} = env;
  const url = new URL(request.url);
  const action = url.pathname.slice('/api/fan/'.length);
  const now = Date.now(), seconds = Math.floor(now/1000);
  const name = local ? 'air_stars_local' : '__Host-air_stars';
  const headers = new Headers({'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'});
  const reply = (data,status=200) => Response.json(data,{status,headers});
  const cookie = (token,age) => headers.set('Set-Cookie',name+'='+token+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+age+(local?'':'; Secure'));
  try {
    if (!db) fail(503,'足迹服务尚未配置，请稍后再试。');
    if (!['me','progress','scan','claim','history','logout'].includes(action)) fail(404,'地址无效');
    if (request.method !== (action==='me'?'GET':'POST')) fail(405,'请求方法无效');
    if (action!=='me' && (request.headers.get('origin')!==url.origin || request.headers.get('X-Air-Fan')!=='1'))
      fail(403,'请从本站重新打开。');
    const raw = (request.headers.get('cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1);
    const hash = raw && /^[a-f0-9]{64}$/.test(raw) ? await digest(raw) : null;
    const current = hash ? await db.prepare(`SELECT p.id,p.nickname FROM fan_sessions s
      JOIN fan_profiles p ON p.id=s.user_id WHERE s.digest=? AND s.expires_at>?`).bind(hash,seconds).first() : null;
    if (action==='me') return reply(await snapshot(db,current));
    if (action==='logout') {
      if (hash) await db.prepare('DELETE FROM fan_sessions WHERE digest=?').bind(hash).run();
      cookie('',0);
      return reply({ok:true});
    }
    const body = await bodyOf(request);
    if (action==='history') {
      const profile=await byName(db,nicknameOf(body.nickname));
      if (!profile) fail(404,'没有找到这个昵称的足迹。');
      return reply(await snapshot(db,profile,null,true));
    }
    const event=events.find(e=>e.id===body.event);
    if (!event) fail(400,'没有找到这场活动。');
    const anonymousId=current ? await digest('anonymous/'+event.id+'/'+raw) : null;
    const anonymous=anonymousId && await db.prepare('SELECT id FROM fan_profiles WHERE id=?').bind(anonymousId).first();
    if (action==='progress') return reply(await snapshot(db,anonymous || current,event));
    if (action==='claim') {
      if (body.anonymous===true) {
        if (body.nickname!=null) fail(400,'请只选择一种署名方式。');
        if (anonymous) return reply(await snapshot(db,anonymous,event));
        return reply(await finishAnonymous(db,current,event,anonymousId,seconds));
      }
      if (anonymous) fail(409,'已生成匿名海报，不能再添加署名。');
      const nickname=nicknameOf(body.nickname);
      try {
        return reply(await claim(db,current,event,nickname,seconds,hash));
      } catch(err) {
        // Two browsers can submit the same new nickname at the same time.
        if (!/UNIQUE constraint failed: fan_profiles.nickname/.test(err.message)) throw err;
        return reply(await claim(db,current,event,nickname,seconds,hash));
      }
    }

    const ops = [];
    const issue = async (id,age) => {
      const token = random();
      // Guests have a single session. Remove expired guests before their sessions.
      ops.push(db.prepare(`DELETE FROM fan_profiles WHERE nickname IS NULL AND credential IS NULL AND id IN
        (SELECT user_id FROM fan_sessions WHERE expires_at<=?)`).bind(seconds));
      ops.push(db.prepare('DELETE FROM fan_sessions WHERE expires_at<=?').bind(seconds));
      ops.push(db.prepare('INSERT INTO fan_sessions(digest,user_id,expires_at) VALUES (?,?,?)').bind(await digest(token),id,seconds+age));
      return () => cookie(token,age);
    };
    if (action==='scan') {
      if (!event.open) fail(400,'这场活动未开放打卡。');
      // Only the server maps a code to a spot. Never accept a client-selected spot.
      if (typeof body.code!=='string' || !/^[A-Za-z0-9]{16}$/.test(body.code))
        fail(400,'链接无效，请在现场重新扫码。');
      let index = event.hashes.indexOf(await digest(body.code));
      if (index<0 && local && event.id==='hangzhou-01') index = localCodes.indexOf(body.code);
      const spot = event.spots[index];
      if (!spot) fail(400,'链接无效，请在现场重新扫码。');
      if (anonymous) return reply({...await snapshot(db,anonymous,event),spot,added:false});
      const profile = current || {id:crypto.randomUUID()};
      if (!current) ops.push(db.prepare('INSERT INTO fan_profiles(id,created_at) VALUES (?,?)').bind(profile.id,seconds));
      const setCookie = current ? null : await issue(profile.id,30*day);
      ops.push(db.prepare(`INSERT INTO fan_checkins(user_id,event_id,spots)
        SELECT ?,?,json_object(?,?) WHERE NOT EXISTS (SELECT 1 FROM fan_profiles WHERE id=?)
        ON CONFLICT(user_id,event_id) DO UPDATE SET spots=json_patch(fan_checkins.spots,excluded.spots)
        WHERE fan_checkins.rank IS NULL AND NOT EXISTS(SELECT 1 FROM json_each(fan_checkins.spots) WHERE key=?) RETURNING user_id`)
        .bind(profile.id,event.id,spot,now,anonymousId,spot));
      const i = ops.length-1;
      const result = await db.batch(ops);
      setCookie?.();
      const added=!!result[i].results.length;
      const data=await snapshot(db,profile,event);
      if (!added && !data.events[0].stars[spot] && anonymousId)
        return reply({...await snapshot(db,{id:anonymousId},event),spot,added});
      return reply({...data,spot,added});
    }

  } catch (err) {
    if (err.status) return reply({error:err.message},err.status);
    return reply({error:'足迹暂时无法同步，请稍后重试。'},503);
  }
}
