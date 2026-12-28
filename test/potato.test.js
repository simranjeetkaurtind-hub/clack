// Runs the server against a stand-in Potato: npm test
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const path = require('node:path');

const APP = 'http://localhost:4310', IDP = 'http://localhost:4311', ID = 'clack-test', SECRET = 'stand-in';
let idp, app, person, withIdToken, asked, tokenCalls;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const get = (url, cookie, method = 'GET') => fetch(url, { method, redirect: 'manual', headers: cookie ? { cookie } : {} });
const cookies = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).filter((c) => !c.endsWith('=')).join('; ');

function run(env, port) {
  const p = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { PATH: process.env.PATH, PORT: port, ...env } });
  return new Promise((done) => p.stdout.once('data', () => done(p)));
}
before(async () => {
  idp = http.createServer(async (req, res) => {
    const url = new URL(req.url, IDP), send = (o, code = 200) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(o));
    if (url.pathname === '/.well-known/openid-configuration') return send({ issuer: IDP, authorization_endpoint: `${IDP}/authorize`, token_endpoint: `${IDP}/token`, userinfo_endpoint: `${IDP}/me` });
    if (url.pathname === '/me') return send(req.headers.authorization === 'Bearer good' ? { sub: '1', ...person } : {}, req.headers.authorization === 'Bearer good' ? 200 : 401);
    if (url.pathname === '/token') {
      tokenCalls++; let body = ''; for await (const c of req) body += c; const q = new URLSearchParams(body);
      const ok = q.get('client_secret') === SECRET && q.get('code') === 'code1' && q.get('redirect_uri') === `${APP}/auth/callback` && crypto.createHash('sha256').update(q.get('code_verifier')).digest('base64url') === asked.get('code_challenge');
      if (!ok) return send({ error: 'invalid_grant' }, 400);
      return send({ access_token: 'good', ...(withIdToken ? { id_token: `x.${b64({ iss: IDP, aud: ID, exp: Date.now() / 1000 + 60, nonce: asked.get('nonce'), sub: '1', ...person, ...withIdToken })}.x` } : {}) });
    }
    return send({}, 404);
  }).listen(4311);
  app = await run({ POTATO_CLIENT_ID: ID, POTATO_CLIENT_SECRET: SECRET, POTATO_URL: IDP, APP_URL: APP }, 4310);
});
after(() => { app.kill(); idp.close(); });

async function begin() {
  const res = await get(`${APP}/login`); assert.equal(res.status, 302);
  const to = new URL(res.headers.get('location')); assert.equal(to.origin + to.pathname, `${IDP}/authorize`); asked = to.searchParams;
  return cookies(res);
}
async function signIn(who, token) {
  person = who; withIdToken = token; tokenCalls = 0;
  const cookie = await begin();
  return get(`${APP}/auth/callback?code=code1&state=${asked.get('state')}`, cookie);
}

test('nobody sees the page before signing in', async () => {
  const res = await get(APP), body = await res.text();
  assert.match(body, /Sign in with Potato/); assert.doesNotMatch(body, /Open Clack in Claude/);
});
for (const [name, token] of [['profile address', null], ['ID token', {}]]) test(`a Coditas account gets in (${name})`, async () => {
  const res = await signIn({ email: 'Test.Person@coditas.com' }, token); assert.equal(res.status, 302); assert.equal(res.headers.get('location'), '/');
  const session = cookies(res), body = await (await get(APP, session)).text();
  assert.match(body, /Open Clack in Claude/); assert.match(body, /Signed in as test\.person@coditas\.com/);
  const out = await get(`${APP}/logout`, session, 'POST'); assert.equal(out.status, 302); assert.equal(cookies(out), '');
});
test('other accounts are refused', async () => {
  for (const email of ['a@gmail.com', 'a@coditas.com.evil.com', 'a@b@coditas.com', '', undefined]) {
    const res = await signIn({ email }, null); assert.equal(res.status, 403, String(email)); assert.match(await res.text(), /only for Coditas/);
  }
  assert.equal((await signIn({ email: 'a@coditas.com', email_verified: false }, null)).status, 403);
});
test('a token for another app or sign-in is refused', async () => {
  for (const wrong of [{ aud: 'other' }, { nonce: 'other' }, { iss: 'https://other' }, { exp: 1 }]) assert.equal((await signIn({ email: 'a@coditas.com' }, wrong)).status, 502, JSON.stringify(wrong));
});
test('a callback that this browser did not start is refused', async () => {
  person = { email: 'a@coditas.com' }; withIdToken = null; tokenCalls = 0; const cookie = await begin();
  assert.equal((await get(`${APP}/auth/callback?code=code1&state=${asked.get('state')}`)).status, 403);
  assert.equal((await get(`${APP}/auth/callback?code=code1&state=wrong`, cookie)).status, 403);
  assert.equal(tokenCalls, 0);
});
test('a changed session cookie is refused', async () => {
  const session = cookies(await signIn({ email: 'a@coditas.com' }, null)), [n, v] = session.split(/=(.*)/s);
  const forged = `${n}=${b64({ email: 'b@coditas.com', until: 9e9 })}.${v.split('.')[1]}`;
  assert.match(await (await get(APP, forged)).text(), /Sign in with Potato/);
});
test('cancelling says so', async () => {
  const cookie = await begin(), res = await get(`${APP}/auth/callback?error=access_denied&state=${asked.get('state')}`, cookie);
  assert.match(await res.text(), /cancelled/);
});
test('odd addresses do not break it', async () => {
  for (const u of ['//', '/%zz', '/?state', '/auth/callback?code=a&state=b', '/auth/callback', '/x']) assert.ok((await get(APP + u)).status < 500, u);
  assert.equal((await get(`${APP}/health`)).status, 200);
});
test('without a client the page is open', async () => {
  const p = await run({}, 4312); try { assert.match(await (await get('http://localhost:4312/')).text(), /Open Clack in Claude/); } finally { p.kill(); }
});
