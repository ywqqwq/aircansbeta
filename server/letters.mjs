import { ensurePasswordSchema, sessionIdentity, accessLogin, authRequest, manageAccounts } from './password-auth.mjs';
import { verifyAccess } from './auth.mjs';
import { regions, validRegion, regionLabel } from './regions.mjs';
import { ensureLetterSchema } from './schema.mjs';

const CATEGORIES = ['music', 'moments', 'wishes', 'free', 'tour', 'artwork'];
const STATUSES = ['pending', 'approved', 'rejected', 'hidden'];
const MAX_IMAGE = 8 * 1024 * 1024;
const MAX_PREVIEW = 256 * 1024;
const MAX_BODY = MAX_IMAGE + MAX_PREVIEW + 16000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const encode = new TextEncoder();
export const error = (status, message) => Object.assign(new Error(message), { status });
export function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
async function digest(value) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', typeof value === 'string' ? encode.encode(value) : value)), b => b.toString(16).padStart(2, '0')).join('');
}
export async function boundedBody(request, max = MAX_BODY) {
  if (Number(request.headers.get('content-length')) > max) throw error(413, '上传内容过大，请压缩照片后重试。');
  const reader = request.body?.getReader();
  if (!reader) throw error(400, '提交内容为空。');
  let size = 0; const chunks = [];
  while (true) {
    const { done, value } = await reader.read(); if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel(); throw error(413, '上传内容过大，请压缩照片后重试。'); }
    chunks.push(value);
  }
  const result = new Uint8Array(size); let pos = 0;
  for (const chunk of chunks) { result.set(chunk, pos); pos += chunk.byteLength; }
  return result;
}
async function readJSON(request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw error(415, '请求格式不正确。');
  try { const data=JSON.parse(new TextDecoder().decode(await boundedBody(request,8000)));if(!data||typeof data!=='object'||Array.isArray(data))throw error(400,'请求内容无效。');return data; }
  catch (e) { if (e.status) throw e; throw error(400, '请求内容无效。'); }
}
function sameOrigin(request) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) throw error(403, '请从本站提交。');
}
export function imageType(bytes) {
  if (bytes.length < 12) return null;
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if ([137,80,78,71,13,10,26,10].every((n, i) => bytes[i] === n)) return 'image/png';
  if (new TextDecoder().decode(bytes.slice(0, 4)) === 'RIFF' && new TextDecoder().decode(bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}
async function admin(request, env, local) {
  // Local identity is injected by the loopback-only dev server; never read from env or headers.
  const password=await sessionIdentity(request,env,local);
  if(password){if(password.mustChange&&new URL(request.url).pathname!=='/api/admin/session')throw error(403,'请先修改初始密码。');return password;}
  const email = local?.email || await verifyAccess(request, env);
  if (email === env.OWNER_EMAIL?.toLowerCase().trim()) return { email, role: 'owner',method:local?'local':'access' };
  const row = await env.DB.prepare('SELECT active FROM reviewers WHERE email = ?').bind(email).first();
  if (!row?.active) throw error(403, '此邮箱没有管理权限，或权限已被撤销。');
  return { email, role: 'reviewer',method:local?'local':'access' };
}
async function limit(request, env) {
  if (!env.RATE_LIMIT_SALT) throw error(503, '投稿服务尚未配置完成。');
  const hour = Math.floor(Date.now() / 3600000);
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const secret = await crypto.subtle.importKey('raw', encode.encode(env.RATE_LIMIT_SALT), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const hash = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', secret, encode.encode(`${ip}:${hour}`))), b => b.toString(16).padStart(2,'0')).join('');
  const row = await env.DB.prepare('INSERT INTO rate_limits(key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count = count + 1 RETURNING count').bind(hash, (hour + 2) * 3600).first();
  if (row.count > 10) throw error(429, '提交太频繁，请稍后再试。');
  await env.DB.prepare('DELETE FROM rate_limits WHERE expires_at < ?').bind(Math.floor(Date.now() / 1000)).run();
}
function turnstileConfig(env, local) {
  if (local) return { required: false, siteKey: null };
  for (const key of ['TURNSTILE_SITE_KEY','TURNSTILE_SECRET_KEY']) {
    if (env[key] != null && typeof env[key] !== 'string') throw error(503, '投稿验证配置格式无效，请填写文本密钥或同时移除两项 Turnstile 配置。');
  }
  const siteKey = env.TURNSTILE_SITE_KEY?.trim() || null;
  const secretKey = env.TURNSTILE_SECRET_KEY?.trim() || null;
  if (!!siteKey !== !!secretKey) throw error(503, '投稿验证配置不完整，请同时配置或移除两项 Turnstile 密钥。');
  return { required: !!siteKey, siteKey, secretKey };
}
async function submit(request, env, local) {
  sameOrigin(request);
  const challenge = turnstileConfig(env, local);
  await limit(request, env);
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.startsWith('multipart/form-data')) throw error(415, '请使用投稿表单提交。');
  let form;
  try { form = await new Response(await boundedBody(request), { headers: { 'Content-Type': contentType } }).formData(); }
  catch(e) { if(e.status) throw e; throw error(400, '无法读取表单。'); }
  const str = name => typeof form.get(name) === 'string' ? form.get(name).trim() : '';
  const message = str('message').replace(/\r\n?/g, '\n'), category = str('category'), requestKey = str('requestKey');
  const artwork = category === 'artwork', storageCategory = artwork ? 'free' : category;
  const visibility = str('visibility'), nameMode = str('nameMode');
  if (!['public','private'].includes(visibility)) throw error(400, '请选择是否公开展示寄语。');
  if (!['nickname','anonymous'].includes(nameMode)) throw error(400, '请选择昵称或匿名署名。');
  const bookletConsent = str('bookletConsent') === 'yes' ? 1 : 0;
  const descriptor = '', region = artwork ? '' : str('region');
  if (!validRegion(region)) throw error(400, '请从列表中选择所在地，或保持不填写。');
  // Keep the submitted nickname for moderators; mask it only in public responses.
  const nickname = str('nickname');
  if (!nickname || Array.from(nickname).length > 30) throw error(400, artwork ? 'ID 请填写 1～30 字。' : '昵称请填写 1～30 字。');
  if ((!artwork && !message) || Array.from(message).length > 1000) throw error(400, artwork ? '附言最多填写 1000 字。' : '寄语请填写 1～1000 字。');
  if (!CATEGORIES.includes(category)) throw error(400, '请选择寄语章节。');
  if (!UUID.test(requestKey)) throw error(400, '投稿标识无效，请刷新页面后重试。');
  if (str('website')) throw error(400, '提交未通过验证。');
  const images = form.getAll('image');
  if (artwork && images.length !== 1) throw error(400, '手写信与手绘需要上传一张作品图片。');
  if (images.length > 1) throw error(400, '每条寄语只能添加一张照片。');
  let bytes = null, type = null;
  if (images.length) {
    const file = images[0];
    if (typeof file === 'string' || !file.size || file.size > (artwork?MAX_IMAGE:512*1024)) throw error(400, artwork?'高清图片须为 8 MB 以内的 JPG、PNG 或 WebP。':'手写签名须为 0.5 MB 以内的 JPG、PNG 或 WebP，请裁剪后上传。');
    bytes = new Uint8Array(await file.arrayBuffer()); type = imageType(bytes);
    if (!type || file.type !== type) throw error(400, '照片格式无效，请使用 JPG、PNG 或 WebP。');
  }
  const previews = form.getAll('preview');
  if (previews.length > 1 || (previews.length && !bytes)) throw error(400, '预览图必须对应一张作品图片。');
  let previewBytes=null, previewType=null;
  if(previews.length) {
    const file=previews[0];
    if(typeof file==='string'||!file.size||file.size>MAX_PREVIEW) throw error(400, '预览图不能超过 256 KB。');
    previewBytes=new Uint8Array(await file.arrayBuffer());previewType=imageType(previewBytes);
    if(!previewType||file.type!==previewType) throw error(400, '预览图格式无效。');
  }
  if(bytes?.length>1024*1024&&!previewBytes) throw error(400,'高清图需要配套预览图，请刷新页面后重新上传。');
  const fingerprintParts = [nickname, message, category, visibility, nameMode, descriptor, bytes ? await digest(bytes) : null];
  if (region) fingerprintParts.push(region);
  if (previewBytes) fingerprintParts.push(await digest(previewBytes));
  if (bookletConsent) fingerprintParts.push("booklet-v1");
  const fingerprint = await digest(JSON.stringify(fingerprintParts));
  const previous = await env.DB.prepare('SELECT id,fingerprint,created_at FROM letters WHERE request_key = ?').bind(requestKey).first();
  if (previous) {
    if (previous.fingerprint !== fingerprint) throw error(409, '投稿内容已变化，请刷新页面后重新提交。');
    return json({ id: previous.id, created_at: previous.created_at, received: true });
  }
  if (challenge.required) {
    const token = str('turnstile');
    if (!token || token.length > 2048) throw error(400, '请先完成人机验证。');
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: new URLSearchParams({ secret: challenge.secretKey, response: token, remoteip: request.headers.get('CF-Connecting-IP') || '' }), signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw error(503, '验证服务暂时不可用，请稍后重试。');
    const result = await response.json();
    if (!result.success || result.hostname !== new URL(request.url).hostname || result.action !== 'letter') throw error(400, '验证已过期，请重新验证后提交。');
  }
  const createdAt = new Date().toISOString();
  const id = crypto.randomUUID(), key = bytes ? `letters/${id}` : null;
  const previewKey=previewBytes?`letters/${id}-preview`:null;
  try {
    if (bytes) await env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: type } });
    if (previewBytes) await env.PHOTOS.put(previewKey, previewBytes, { httpMetadata: { contentType: previewType } });
    await env.DB.prepare('INSERT INTO letters(id,request_key,fingerprint,nickname,message,category,image_key,image_type,created_at,visibility,name_mode,anonymous_descriptor,consent_version,region,submission_type,published,booklet_consent,preview_key,preview_type) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,requestKey,fingerprint,nickname,message,storageCategory,key,type,createdAt,visibility,nameMode,descriptor,bookletConsent?'2026-11-08-booklet-v1':'2026-11-08-submit-v6',region,artwork ? 'artwork' : 'letter',0,bookletConsent,previewKey,previewType).run();
  } catch(e) {
    // A DB acknowledgement can be lost after commit. Do not remove an image that has an owning row.
    const existing = await env.DB.prepare('SELECT id,fingerprint,created_at FROM letters WHERE request_key = ?').bind(requestKey).first();
    if (existing?.id !== id) { if(key) await env.PHOTOS.delete(key); if(previewKey) await env.PHOTOS.delete(previewKey); }
    if (existing?.fingerprint === fingerprint) return json({ id: existing.id, created_at: existing.created_at, received: true });
    if (String(e).includes('LETTER_CAPACITY')) throw error(409, '本轮寄语已收满，暂时停止接收。');
    throw e;
  }
  return json({ id, created_at: createdAt, received: true }, 201);
}
async function listData(url, env, isAdmin) {
  const status = isAdmin ? url.searchParams.get('status') || 'pending' : 'approved';
  if (!STATUSES.includes(status)) throw error(400, '状态无效。');
  const category = url.searchParams.get('category');
  if (category && !CATEGORIES.includes(category)) throw error(400, '章节无效。');
  const offset = Number(url.searchParams.get('offset') || 0);
  if (!Number.isInteger(offset) || offset < 0 || offset > 1000) throw error(400, '页码无效。');
  let where = `status = ?${isAdmin ? '' : " AND visibility = 'public' AND COALESCE(published,1) = 1"}`;
  const args=[status];
  const publication=url.searchParams.get('publication')||'all';
  const publicationWhere={all:'',ready:" AND visibility='public' AND COALESCE(published,1)=0 AND ever_published=0",published:" AND visibility='public' AND COALESCE(published,1)=1",withdrawn:" AND visibility='public' AND COALESCE(published,1)=0 AND ever_published=1",private:" AND visibility='private'"};
  if(isAdmin) {
    if(!Object.hasOwn(publicationWhere,publication))throw error(400,'公开状态无效。');
    if(status==='approved')where+=publicationWhere[publication];
  }
  if(category==='artwork') where+=" AND submission_type = 'artwork'";
  else if(category) {
    where+=" AND submission_type = 'letter'";
    if(category==='moments')where+=" AND category IN ('moments','tour')";
    else {where+=' AND category = ?';args.push(category);}
  }
  const fields = 'id,' + (isAdmin ? 'nickname' : "CASE WHEN name_mode = 'anonymous' THEN '热气球' ELSE nickname END AS nickname") + ',message,category,created_at,image_key,region,submission_type' + (isAdmin ? ',status,reviewed_at,reviewed_by,reason,version,visibility,name_mode,anonymous_descriptor,COALESCE(published,1) AS published,booklet_consent,ever_published' : '');
  const queries = [
    env.DB.prepare(`SELECT ${fields} FROM letters WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT 12 OFFSET ?`).bind(...args, offset),
    env.DB.prepare(`SELECT count(*) AS total FROM letters WHERE ${where}`).bind(...args)
  ];
  if(isAdmin)queries.push(env.DB.prepare(`SELECT
    COALESCE(SUM(status='pending'),0) AS pending, COALESCE(SUM(status='approved'),0) AS approved,
    COALESCE(SUM(status='rejected'),0) AS rejected, COALESCE(SUM(status='hidden'),0) AS hidden,
    COALESCE(SUM(status='approved' AND visibility='public' AND COALESCE(published,1)=0 AND ever_published=0),0) AS ready,
    COALESCE(SUM(status='approved' AND visibility='public' AND COALESCE(published,1)=1),0) AS published,
    COALESCE(SUM(status='approved' AND visibility='public' AND COALESCE(published,1)=0 AND ever_published=1),0) AS withdrawn,
    COALESCE(SUM(status='approved' AND visibility='private'),0) AS private FROM letters`));
  const [page, totals, summary] = await env.DB.batch(queries);
  const results=page.results, total=totals.results[0].total, counts=summary?.results[0];
  return { ...(isAdmin?{counts}:{}), letters: results.map(({ image_key, ...row }) => ({ ...row, category: row.submission_type === 'artwork' ? 'artwork' : row.category === 'tour' ? 'moments' : row.category, region_label: regionLabel(row.region), imageUrl: image_key ? `/api/${isAdmin ? 'admin/' : ''}images/${row.id}?size=preview` : null, fullImageUrl: image_key ? `/api/${isAdmin ? 'admin/' : ''}images/${row.id}` : null })), total, nextOffset: offset + results.length < total ? offset + results.length : null };
}
export async function handleRequest(request, env, local = null) {
  try {
    const url = new URL(request.url), path = url.pathname, method = request.method;
    if (!env.DB || !env.PHOTOS) throw error(503, '寄语服务暂未配置，请稍后再来。');
    await ensureLetterSchema(env.DB);
    if (path === '/api/config' && method === 'GET') {
      const challenge = turnstileConfig(env, local);
      return json({ local: !!local, siteKey: challenge.siteKey, turnstileRequired: challenge.required, available: !!env.RATE_LIMIT_SALT, maxLetters: 1000, maxMessageLength: 1000, imageVariants: true, moderationVersion: 4, chapters: ['music','moments','wishes','free','artwork'], regions });
    }
    if (path === '/api/letters' && method === 'GET') return json(await listData(url, env, false));
    if (path === '/api/letters' && method === 'POST') return await submit(request, env, local);
    const isAdmin = path.startsWith('/api/admin/');
    if(isAdmin||path.startsWith('/api/auth/'))await ensurePasswordSchema(env.DB);
    if(path==='/api/auth/access'&&method==='GET')return await accessLogin(request,env,local);
    if(path.startsWith('/api/auth/')) {
      if(method!=='POST')throw error(405,'请求方式无效。');
      sameOrigin(request);if(request.headers.get('X-Air-Admin')!=='1')throw error(403,'登录请求无效。');
      return await authRequest(request,env,local,await readJSON(request));
    }
    const actor = isAdmin ? await admin(request, env, local) : null;
    if (isAdmin && !['GET','HEAD'].includes(method)) {
      sameOrigin(request);
      if (request.headers.get('X-Air-Admin') !== '1') throw error(403, '管理请求无效。');
    }
    if(path==='/api/admin/accounts')return await manageAccounts(request,env,actor,method==='GET'?null:await readJSON(request));
    if (path === '/api/admin/session' && method === 'GET') return json({ ...actor, local: !!local, ...(url.searchParams.get('include')==='letters'&&!actor.mustChange?{initialLetters:await listData(url,env,true)}:{}) });
    if (path === '/api/admin/letters' && method === 'GET') return json(await listData(url, env, true));
    const image = path.match(/^\/api\/(?:admin\/)?images\/([a-f0-9-]+)$/);
    if (image && ['GET','HEAD'].includes(method)) {
      const row = await env.DB.prepare('SELECT image_key,image_type,preview_key,preview_type,status,visibility,published,booklet_consent FROM letters WHERE id = ?').bind(image[1]).first();
      if (!row?.image_key || (!isAdmin && (row.status !== 'approved' || row.visibility !== 'public' || row.published === 0))) throw error(404, '图片不存在。');
      const exportScope=url.searchParams.get('scope');
      if(isAdmin&&['collected','public'].includes(exportScope)&&(row.status!=='approved'||exportScope==='public'&&(row.visibility!=='public'||row.published===0)))throw error(409,'投稿收录或公开状态已改变，请重新导出。');
      const usePreview=url.searchParams.get('size')==='preview'&&row.preview_key;
      const key=usePreview?row.preview_key:row.image_key;
      // Object keys are immutable. Always check current permissions above before revalidation.
      const etag=`"${await digest(key)}"`;
      const headers={'Content-Type':usePreview?row.preview_type:row.image_type,'Cache-Control':'private, no-cache, max-age=0, must-revalidate','ETag':etag,'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",...(isAdmin?{'Vary':'Cookie, Cf-Access-Jwt-Assertion'}:{})};
      const matches=(request.headers.get('If-None-Match')||'').split(',').some(value=>value.trim().replace(/^W\//,'')===etag);
      if(matches)return new Response(null,{status:304,headers});
      const object = await env.PHOTOS.get(key);
      if (!object) throw error(404, '图片不存在。');
      return new Response(method === 'HEAD' ? null : object.body, {headers});
    }
    const moderation = path.match(/^\/api\/admin\/letters\/([a-f0-9-]+)$/);
    if (moderation && method === 'PATCH') {
      const data = await readJSON(request);
      const row = await env.DB.prepare('SELECT status,version,visibility,published,booklet_consent,ever_published FROM letters WHERE id = ?').bind(moderation[1]).first();
      if (!row) throw error(404, '寄语不存在。');
      if (row.version !== data.version) throw error(409, '这条寄语已被其他管理员处理，请刷新列表。');
      const transitions = { pending: ['approved','rejected'], approved: ['approved','hidden','rejected'], rejected: ['pending'], hidden: ['pending'] };
      if (!transitions[row.status].includes(data.status)) throw error(400, '不支持此审核操作。');
      if(data.status==='approved'&&typeof data.published!=='boolean') throw error(400,'请选择是否公开。请刷新后台后重试。');
      if(data.status==='approved'&&data.published&&row.visibility!=='public') throw error(400,'投稿人选择了不公开，不能公开此投稿。');
      if(data.confirmBookletConsent!=null&&typeof data.confirmBookletConsent!=='boolean') throw error(400,'入册用途确认无效。');
      const published=data.status==='approved'&&data.published?1:0;
      const bookletConsent=row.booklet_consent||data.confirmBookletConsent===true?1:0;
      const reason = typeof data.reason === 'string' ? data.reason.trim() : '';
      if (Array.from(reason).length > 200) throw error(400, '处理原因最多 200 字。');
      const decision=data.status==='approved'?(row.status!=='approved'?(published?'收录并公开':'收录'):published?(row.ever_published?'重新公开':'公开展示'):'不公开，保留收录'):data.status==='rejected'?'不收录':data.status==='pending'?'重新审核':'下架';
      const auditReason=`${decision}${data.confirmBookletConsent===true?'；已向投稿人确认入册用途':''}${reason?'。'+reason:''}`;
      const result = await env.DB.prepare('UPDATE letters SET status=?,published=?,booklet_consent=?,ever_published=MAX(ever_published,?),reviewed_at=?,reviewed_by=?,reason=?,version=version+1 WHERE id=? AND version=?').bind(data.status,published,bookletConsent,published,new Date().toISOString(),actor.email,auditReason,moderation[1],data.version).run();
      if (!result.meta.changes) throw error(409, '这条寄语已被其他管理员处理，请刷新列表。');
      return json({ ok: true });
    }
    const audit = path.match(/^\/api\/admin\/letters\/([a-f0-9-]+)\/history$/);
    if (audit && method === 'GET') return json(await env.DB.prepare('SELECT actor,from_status,to_status,reason,created_at FROM audit_log WHERE letter_id=? ORDER BY id DESC LIMIT 100').bind(audit[1]).all());
    if (path === '/api/admin/reviewers') {
      if (actor.role !== 'owner') throw error(403, '仅主管理员可以管理审核员。');
      if (method === 'GET') return json(await env.DB.prepare('SELECT email,active,updated_at FROM reviewers ORDER BY email').all());
      if (method === 'POST') {
        const data = await readJSON(request), email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || ![0,1].includes(data.active)) throw error(400, '邮箱或状态无效。');
        if (email === env.OWNER_EMAIL.toLowerCase().trim()) throw error(400, '主管理员无需添加，也不能在此撤销。');
        await env.DB.prepare('INSERT INTO reviewers(email,active,updated_by,updated_at) VALUES (?,?,?,?) ON CONFLICT(email) DO UPDATE SET active=excluded.active,updated_by=excluded.updated_by,updated_at=excluded.updated_at').bind(email,data.active,actor.email,new Date().toISOString()).run();
        if(!data.active){await env.DB.prepare('DELETE FROM admin_sessions WHERE email=?').bind(email).run();await env.DB.prepare('DELETE FROM admin_access_sessions WHERE email=?').bind(email).run();}
        return json({ ok: true });
      }
    }
    if (path === '/api/admin/export' && method === 'GET') {
      // Both authenticated roles can export; account management remains owner-only.
      if (!['owner','reviewer'].includes(actor.role)) throw error(403, '此账号没有导出权限。');
      const scope=url.searchParams.get('scope')||'all';
      if(!['all','collected','public'].includes(scope))throw error(400,'导出范围无效。');
      const where=scope==='all'?'':` WHERE status='approved'${scope==='public'?" AND visibility='public' AND COALESCE(published,1)=1":""}`;
      const rows = await env.DB.prepare(`SELECT id,nickname,message,category,status,created_at,reviewed_at,reviewed_by,reason,image_key,visibility,name_mode,anonymous_descriptor,region,submission_type,COALESCE(published,1) AS published,booklet_consent FROM letters${where} ORDER BY category,created_at,id`).all();
      return json({ scope, exportedAt: new Date().toISOString(), letters: rows.results.map(row=>({...row,category:row.submission_type==='artwork'?'artwork':row.category==='tour'?'moments':row.category,region_label:regionLabel(row.region)})) });
    }
    throw error(404, '接口不存在。');
  } catch(e) {
    if (!e.status) console.error('Letters API failure:', e.name);
    return json({ error: e.status ? e.message : '服务暂时不可用，请稍后重试。' }, e.status || 500);
  }
}
