// Sign-in with Potato, the Coditas login: the standard OAuth code flow with PKCE.
// Needs POTATO_CLIENT_ID and POTATO_CLIENT_SECRET. Potato's own addresses are read from its published OpenID settings,
// or from POTATO_AUTHORIZE_URL, POTATO_TOKEN_URL and POTATO_USERINFO_URL when they are set.
const crypto = require('node:crypto');

const HOUR = 3600;
const LENGTH = { session: 7 * 24 * HOUR, start: 600 };
const settings = (env) => ({ issuer: (env.POTATO_URL || 'https://potato.coditas.org').replace(/\/+$/, ''), home: (env.APP_URL || 'https://clack.coditas.net').replace(/\/+$/, ''), domain: (env.ALLOWED_DOMAIN || 'coditas.com').toLowerCase(), scope: env.POTATO_SCOPE || 'openid email profile' });
const problem = (name, message) => Object.assign(new Error(message), { problem: name });

async function json(url, options) {
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000), ...options });
  const text = await res.text();
  if (!res.ok) throw new Error(`${new URL(url).pathname} answered ${res.status}`);
  try { return JSON.parse(text); } catch { throw new Error(`${new URL(url).pathname} did not answer with JSON`); }
}

const overTls = (url) => { const u = new URL(url); if (u.protocol !== 'https:' && u.hostname !== 'localhost') throw new Error('Potato addresses must use https'); return url; };
async function endpoints(env) {
  if (env.POTATO_AUTHORIZE_URL && env.POTATO_TOKEN_URL) return { authorize: overTls(env.POTATO_AUTHORIZE_URL), token: overTls(env.POTATO_TOKEN_URL), userinfo: env.POTATO_USERINFO_URL && overTls(env.POTATO_USERINFO_URL), issuer: null };
  const { issuer } = settings(env);
  let last;
  for (const file of ['openid-configuration', 'oauth-authorization-server']) {
    try {
      const d = await json(overTls(`${issuer}/.well-known/${file}`));
      if (d.authorization_endpoint && d.token_endpoint) return { authorize: overTls(d.authorization_endpoint), token: overTls(d.token_endpoint), userinfo: d.userinfo_endpoint && overTls(d.userinfo_endpoint), issuer: d.issuer, scopes: d.scopes_supported, auth: d.token_endpoint_auth_methods_supported };
      last = new Error(`/.well-known/${file} has no sign-in addresses`);
    } catch (error) { last = error; }
  }
  throw last;
}

function potato(env) {
  const id = env.POTATO_CLIENT_ID, secret = env.POTATO_CLIENT_SECRET;
  if (!id || !secret) return null;
  const { home, domain, scope } = settings(env);
  const secure = home.startsWith('https:');
  const name = (kind) => `${secure ? '__Host-' : ''}clack-${kind}`;
  const key = crypto.createHmac('sha256', secret).update('clack cookies').digest();
  const random = () => crypto.randomBytes(32).toString('base64url');
  const sign = (kind, body) => crypto.createHmac('sha256', key).update(`${kind}.${body}`).digest('base64url');
  const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  const cookie = (kind, value, age) => `${name(kind)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
  const now = () => Math.floor(Date.now() / 1000);
  const seal = (kind, data) => { const body = Buffer.from(JSON.stringify({ ...data, until: now() + LENGTH[kind] })).toString('base64url'); return cookie(kind, `${body}.${sign(kind, body)}`, LENGTH[kind]); };
  const open = (kind, header) => {
    const found = String(header || '').split(/;\s*/).find((c) => c.startsWith(`${name(kind)}=`));
    if (!found) return null;
    const [body, mark] = found.slice(name(kind).length + 1).split('.');
    if (!mark || !same(mark, sign(kind, body))) return null;
    try { const data = JSON.parse(Buffer.from(body, 'base64url')); return data.until > now() ? data : null; } catch { return null; }
  };
  let known = null;
  const where = async () => known || (known = await endpoints(env));

  return {
    clear: (kind) => cookie(kind, '', 0),
    user: (header) => open('session', header),
    async start() {
      const { authorize } = await where(), state = random(), nonce = random(), verifier = random(), url = new URL(authorize);
      const ask = { response_type: 'code', client_id: id, redirect_uri: `${home}/auth/callback`, scope, state, nonce, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' };
      for (const [k, v] of Object.entries(ask)) url.searchParams.set(k, v);
      return { url: url.href, cookie: seal('start', { state, nonce, verifier }) };
    },
    async finish(query, header) {
      const began = open('start', header);
      if (!began || !same(began.state, query.get('state'))) throw problem('expired', 'the state does not match');
      if (query.has('error')) throw problem(query.get('error') === 'access_denied' ? 'denied' : 'failed', `Potato answered ${query.get('error').slice(0, 60)}`);
      const at = await where(), body = new URLSearchParams({ grant_type: 'authorization_code', code: query.get('code'), redirect_uri: `${home}/auth/callback`, code_verifier: began.verifier }), headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
      if (at.auth && !at.auth.includes('client_secret_post')) headers.Authorization = `Basic ${Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString('base64')}`;
      else { body.set('client_id', id); body.set('client_secret', secret); }
      const token = await json(at.token, { method: 'POST', headers, body });
      // The ID token came straight from Potato over TLS, so its contents are checked, not its signature.
      let claims = null;
      if (token.id_token) {
        claims = JSON.parse(Buffer.from(token.id_token.split('.')[1], 'base64url'));
        if (![].concat(claims.aud).includes(id) || !(claims.exp > now()) || (at.issuer && claims.iss !== at.issuer) || claims.nonce !== began.nonce) throw new Error('the ID token is not for this sign-in');
      }
      if (!(claims && claims.email)) {
        if (!at.userinfo || !token.access_token) throw new Error('Potato did not say who signed in');
        const info = await json(at.userinfo, { headers: { Authorization: `Bearer ${token.access_token}`, Accept: 'application/json' } });
        if (claims && info.sub !== claims.sub) throw new Error('the profile is for someone else');
        claims = info;
      }
      const email = String(claims.email || '').toLowerCase();
      if (!/^[^@\s]+@[^@\s]+$/.test(email) || claims.email_verified === false || email.split('@')[1] !== domain) throw problem('outside', 'the account is not in the allowed domain');
      return seal('session', { email });
    },
  };
}

// One log line that says whether Potato's sign-in addresses can be read. It holds no secrets.
potato.describe = async (env) => { try { const e = await endpoints(env); return `Potato sign-in addresses: ${JSON.stringify(e)}`; } catch (error) { return `Potato sign-in addresses could not be read: ${error.message}${error.cause ? ` (${error.cause.code || error.cause.message})` : ''}`; } };

module.exports = { potato };
