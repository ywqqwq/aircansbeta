const cache = new Map();
const decode = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const parse = value => JSON.parse(new TextDecoder().decode(decode(value)));

export async function verifyAccess(request, env) {
  const team = env.ACCESS_TEAM_DOMAIN;
  if (!team || !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || !env.ACCESS_AUD || !env.OWNER_EMAIL) {
    throw Object.assign(new Error('管理员登录尚未配置。'), { status: 503 });
  }
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || token.length > 16000) throw Object.assign(new Error('请先通过管理员邮箱登录。'), { status: 401 });
  try {
    const parts = token.split('.');
    if (parts.length !== 3) throw Error();
    const [head, payload] = parts.map((p, i) => i < 2 ? parse(p) : null);
    const now = Date.now() / 1000;
    if (head.alg !== 'RS256' || typeof head.kid !== 'string' ||
        payload.iss !== `https://${team}` || !Array.isArray(payload.aud) || !payload.aud.includes(env.ACCESS_AUD) ||
        typeof payload.exp !== 'number' || payload.exp <= now ||
        typeof payload.iat !== 'number' || payload.iat > now + 60 ||
        (payload.nbf != null && (typeof payload.nbf !== 'number' || payload.nbf > now + 60)) ||
        typeof payload.email !== 'string') throw Error();
    let entry = cache.get(team);
    if (!entry || entry.until < Date.now()) {
      const response = await fetch(`https://${team}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw Error();
      const jwks = await response.json();
      entry = { keys: jwks.keys, until: Date.now() + 300000 };
      cache.set(team, entry);
    }
    const jwk = entry.keys.find(k => k.kid === head.kid && k.kty === 'RSA');
    if (!jwk) { cache.delete(team); throw Error(); }
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, decode(parts[2]), new TextEncoder().encode(parts.slice(0, 2).join('.')))) throw Error();
    return payload.email.toLowerCase().trim();
  } catch {
    throw Object.assign(new Error('登录已过期或身份无效，请重新登录。'), { status: 401 });
  }
}
