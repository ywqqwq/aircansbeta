import { verifyAccess } from './auth.mjs';
const encoder=new TextEncoder();
const fail=(status,message)=>Object.assign(new Error(message),{status});
const now=()=>Math.floor(Date.now()/1000);
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const unhex=value=>Uint8Array.from(value.match(/../g)||[],x=>parseInt(x,16));
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const digest=async value=>hex(await crypto.subtle.digest('SHA-256',encoder.encode(value)));
const SESSION_SECONDS=12*3600;
const ready=new WeakMap();
export async function ensurePasswordSchema(db) {
  if(!ready.has(db))ready.set(db,(async()=>{
    await db.batch([
      `CREATE TABLE IF NOT EXISTS admin_accounts(email TEXT PRIMARY KEY,username TEXT NOT NULL UNIQUE,password_salt TEXT NOT NULL,password_hash TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)),must_change INTEGER NOT NULL DEFAULT 1 CHECK(must_change IN(0,1)),version INTEGER NOT NULL DEFAULT 1,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS admin_sessions(token_hash TEXT PRIMARY KEY,email TEXT NOT NULL REFERENCES admin_accounts(email),account_version INTEGER NOT NULL,expires_at INTEGER NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS admin_access_sessions(token_hash TEXT PRIMARY KEY,email TEXT NOT NULL,expires_at INTEGER NOT NULL)`,
      `CREATE INDEX IF NOT EXISTS admin_sessions_email ON admin_sessions(email)`,
      `CREATE TABLE IF NOT EXISTS admin_account_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,email TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,created_at TEXT NOT NULL)`
    ].map(sql=>db.prepare(sql)));
  })());
  try{await ready.get(db);}catch(e){ready.delete(db);throw e;}
}
function pepper(env){const value=env.AUTH_PASSWORD_PEPPER||env.RATE_LIMIT_SALT;if(typeof value!=='string'||!value)throw fail(503,'账号登录尚未配置。');return value;}
export async function passwordHash(password,salt,env) {
  // Workers caps a single PBKDF2 call at 100,000 iterations. A secret HMAC pepper
  // outside D1 additionally protects hashes if the database alone is exposed.
  const key=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:unhex(salt),iterations:100000},key,256);
  const secret=await crypto.subtle.importKey('raw',encoder.encode(pepper(env)),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hex(await crypto.subtle.sign('HMAC',secret,new Uint8Array([...encoder.encode('aircans-password-v1:'),...new Uint8Array(bits)])));
}
function equal(a,b){if(a.length!==b.length)return false;let value=0;for(let i=0;i<a.length;i++)value|=a.charCodeAt(i)^b.charCodeAt(i);return value===0;}
function validatePassword(value){if(typeof value!=='string'||Array.from(value).length<15||Array.from(value).length>128)throw fail(400,'密码请使用 15～128 个字符，可使用一句容易记住的长句。');}
function cookieName(local){return local?'air_admin_local':'__Host-air_admin';}
function cookieToken(request,local){const pair=(request.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName(local)+'='));const token=pair?.slice(pair.indexOf('=')+1);return token&&/^[a-f0-9]{64}$/.test(token)?token:null;}
function cookie(token,local,maxAge=SESSION_SECONDS){return `${cookieName(local)}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${local?'':'; Secure'}`;}
function response(data,setCookie,status=200){return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(setCookie?{'Set-Cookie':setCookie}:{})}});}
async function roleFor(email,env){if(email===env.OWNER_EMAIL?.trim().toLowerCase())return 'owner';const row=await env.DB.prepare('SELECT active FROM reviewers WHERE email=?').bind(email).first();return row?.active?'reviewer':null;}
export async function sessionIdentity(request,env,local=null) {
  const token=cookieToken(request,local);if(!token)return null;
  // Read the session and current membership together; never cache authorization.
  const row=await env.DB.prepare(`SELECT a.email,a.username,a.active,a.must_change,a.version,s.account_version,s.expires_at,r.active AS reviewer_active,'password' AS method
    FROM admin_sessions s JOIN admin_accounts a ON a.email=s.email LEFT JOIN reviewers r ON r.email=a.email WHERE s.token_hash=?1
    UNION ALL
    SELECT s.email,NULL,1,0,0,0,s.expires_at,r.active,'access'
    FROM admin_access_sessions s LEFT JOIN reviewers r ON r.email=s.email WHERE s.token_hash=?1 LIMIT 1`).bind(await digest(token)).first();
  if(!row||!row.active||row.version!==row.account_version||row.expires_at<=now())throw fail(401,'登录已过期，请重新登录。');
  const role=row.email===env.OWNER_EMAIL?.trim().toLowerCase()?'owner':row.reviewer_active?'reviewer':null;
  if(!role)throw fail(403,'管理权限已被撤销。');
  return {email:row.email,...(row.method==='password'?{username:row.username}:{}),role,method:row.method,mustChange:!!row.must_change};
}
async function limited(request,env,username='') {
  const window=Math.floor(now()/900),secret=pepper(env),ip=request.headers.get('CF-Connecting-IP')||'local';
  for(const [kind,value,cap] of [['ip',ip,30],['account',username,8]]) {
    const key='auth:'+await digest(`${secret}:${kind}:${value}:${window}`);
    const row=await env.DB.prepare('INSERT INTO rate_limits(key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count').bind(key,(window+2)*900).first();
    if(row.count>cap)throw fail(429,'尝试次数过多，请 15 分钟后再试。');
  }
  await env.DB.prepare('DELETE FROM rate_limits WHERE expires_at<?').bind(now()).run();
}
async function audit(env,email,actor,action){await env.DB.prepare('INSERT INTO admin_account_audit(email,actor,action,created_at) VALUES (?,?,?,?)').bind(email,actor,action,new Date().toISOString()).run();}
export async function authRequest(request,env,local,data) {
  const url=new URL(request.url),path=url.pathname;
  if(!local&&url.protocol!=='https:')throw fail(403,'请通过 HTTPS 登录。');
  if(path==='/api/auth/logout') {
    const token=cookieToken(request,local);if(token){const hash=await digest(token);await env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash=?').bind(hash).run();await env.DB.prepare('DELETE FROM admin_access_sessions WHERE token_hash=?').bind(hash).run();}
    return response({ok:true},cookie('',local,0));
  }
  if(path==='/api/auth/login') {
    const username=typeof data.username==='string'?data.username.trim().toLowerCase():'';
    if(!username||username.length>254||typeof data.password!=='string'||data.password.length>512)throw fail(400,'请填写账号和密码。');
    await limited(request,env,username);
    const row=await env.DB.prepare('SELECT * FROM admin_accounts WHERE username=?').bind(username).first();
    const hash=await passwordHash(data.password,row?.password_salt||'00'.repeat(32),env);
    if(!equal(hash,row?.password_hash||'00'.repeat(32))||!row?.active||!await roleFor(row.email,env))throw fail(401,'账号或密码不正确，或账号已停用。');
    const token=random();
    await env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at<=?').bind(now()).run();
    await env.DB.prepare('INSERT INTO admin_sessions(token_hash,email,account_version,expires_at) VALUES (?,?,?,?)').bind(await digest(token),row.email,row.version,now()+SESSION_SECONDS).run();
    await audit(env,row.email,row.email,'password_login');
    return response({ok:true,mustChange:!!row.must_change,expiresIn:SESSION_SECONDS},cookie(token,local));
  }
  if(path==='/api/auth/password') {
    const identity=await sessionIdentity(request,env,local);if(!identity||identity.method!=='password')throw fail(401,'请先使用账号密码登录。');
    await limited(request,env,identity.username);validatePassword(data.password);
    const row=await env.DB.prepare('SELECT * FROM admin_accounts WHERE email=?').bind(identity.email).first();
    if(typeof data.currentPassword!=='string'||data.currentPassword.length>512||!equal(await passwordHash(data.currentPassword,row.password_salt,env),row.password_hash))throw fail(401,'当前密码不正确。');
    if(data.password===data.currentPassword)throw fail(400,'新密码不能与当前密码相同。');
    const salt=random(),hash=await passwordHash(data.password,salt,env);
    const changed=await env.DB.prepare('UPDATE admin_accounts SET password_salt=?,password_hash=?,must_change=0,version=version+1,updated_by=?,updated_at=? WHERE email=? AND version=?').bind(salt,hash,identity.email,new Date().toISOString(),identity.email,row.version).run();
    if(!changed.meta.changes)throw fail(409,'账号已被更新，请重新登录。');
    await env.DB.prepare('DELETE FROM admin_sessions WHERE email=?').bind(identity.email).run();
    await audit(env,identity.email,identity.email,'password_changed');
    return response({ok:true,loginRequired:true},cookie('',local,0));
  }
  throw fail(404,'接口不存在。');
}
export async function manageAccounts(request,env,actor,data) {
  if(actor.role!=='owner')throw fail(403,'仅主管理员可以管理账号。');
  if(request.method==='GET') {
    const rows=await env.DB.prepare('SELECT email,username,active,must_change,updated_at FROM admin_accounts ORDER BY email').all();
    return response({accounts:rows.results});
  }
  if(request.method!=='POST')throw fail(405,'请求方式无效。');
  const email=typeof data.email==='string'?data.email.trim().toLowerCase():'';
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)throw fail(400,'请填写有效邮箱。');
  if(data.action==='disable') {
    if(email===env.OWNER_EMAIL?.trim().toLowerCase())throw fail(400,'不能停用主管理员账号。');
    const row=await env.DB.prepare('UPDATE admin_accounts SET active=0,version=version+1,updated_by=?,updated_at=? WHERE email=?').bind(actor.email,new Date().toISOString(),email).run();
    if(!row.meta.changes)throw fail(404,'账号不存在。');
    await env.DB.prepare('DELETE FROM admin_sessions WHERE email=?').bind(email).run();
    await audit(env,email,actor.email,'password_account_disabled');return response({ok:true});
  }
  if(data.action!=='save')throw fail(400,'账号操作无效。');
  const username=typeof data.username==='string'?data.username.trim().toLowerCase():'';
  if(!/^[a-z0-9][a-z0-9_.@+-]{2,79}$/.test(username))throw fail(400,'账号请使用 3～80 位字母、数字或 . _ @ + -。');
  validatePassword(data.password);
  // Membership is explicit: creating a password cannot silently re-enable a revoked reviewer.
  if(!await roleFor(email,env))throw fail(400,'请先在审核员名单中添加或启用此邮箱，再创建登录账号。');
  const salt=random(),hash=await passwordHash(data.password,salt,env);
  try{await env.DB.prepare(`INSERT INTO admin_accounts(email,username,password_salt,password_hash,must_change,updated_by,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET username=excluded.username,password_salt=excluded.password_salt,password_hash=excluded.password_hash,active=1,must_change=excluded.must_change,version=version+1,updated_by=excluded.updated_by,updated_at=excluded.updated_at`).bind(email,username,salt,hash,email===actor.email?0:1,actor.email,new Date().toISOString()).run();}
  catch(e){if(String(e).includes('UNIQUE'))throw fail(409,'此账号名已被使用。');throw e;}
  await env.DB.prepare('DELETE FROM admin_sessions WHERE email=?').bind(email).run();
  await audit(env,email,actor.email,'password_account_saved');
  return response({ok:true,loginRequired:actor.method==='password'&&actor.email===email});
}

// A dedicated Access-protected route keeps email login available after /admin is opened to password sessions.
export async function accessLogin(request,env,local) {
  const email=local?.email||await verifyAccess(request,env);
  if(!await roleFor(email,env))throw fail(403,'此邮箱没有管理权限。');
  const token=random();
  await env.DB.prepare('DELETE FROM admin_access_sessions WHERE expires_at<=?').bind(now()).run();
  await env.DB.prepare('INSERT INTO admin_access_sessions(token_hash,email,expires_at) VALUES (?,?,?)').bind(await digest(token),email,now()+3600).run();
  await audit(env,email,email,'access_login');
  return new Response(null,{status:303,headers:{Location:'/admin/','Set-Cookie':cookie(token,local,3600),'Cache-Control':'no-store'}});
}
