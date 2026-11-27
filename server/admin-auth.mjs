import { sessionIdentity, ensurePasswordSchema } from './password-auth.mjs';
import { verifyAccess } from './auth.mjs';
const error=(status,message)=>Object.assign(new Error(message),{status});
export async function requireAdmin(request, env, local) {
  if(!env.DB)throw error(503,'管理员登录数据库尚未绑定，请配置预览环境的 DB。');
  await ensurePasswordSchema(env.DB);
  // Local identity is injected by the loopback-only dev server; never read from env or headers.
  const password=await sessionIdentity(request,env,local);
  if(password){if(password.mustChange&&new URL(request.url).pathname!=='/api/admin/session')throw error(403,'请先修改初始密码。');return password;}
  const email = local?.email || await verifyAccess(request, env);
  if (email === env.OWNER_EMAIL?.toLowerCase().trim()) return { email, role: 'owner',method:local?'local':'access' };
  const row = await env.DB.prepare('SELECT active FROM reviewers WHERE email = ?').bind(email).first();
  if (!row?.active) throw error(403, '此邮箱没有管理权限，或权限已被撤销。');
  return { email, role: 'reviewer',method:local?'local':'access' };
}
