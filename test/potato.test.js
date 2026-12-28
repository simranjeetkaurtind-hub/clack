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
  assert.match(body, /Sign in with Potato/); assert.doesNotMatch(body, /id="begin"/);
});
for (const [name, token] of [['profile address', null], ['ID token', {}]]) test(`a Coditas account gets in (${name})`, async () => {
  const res = await signIn({ email: 'Test.Person@coditas.com' }, token); assert.equal(res.status, 302); assert.equal(res.headers.get('location'), '/');
  const session = cookies(res), body = await (await get(APP, session)).text();
  assert.match(body, /id="begin"/); assert.match(body, /Signed in as test\.person@coditas\.com/);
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
test('the app files need a sign-in, and Claude is off without a key', async () => {
  assert.equal((await get(`${APP}/app.js`)).status, 401);
  assert.equal((await get(`${APP}/fonts/Geist-Regular.ttf`)).status, 200);
  assert.equal((await get(`${APP}/server.js`)).status, 404); assert.equal((await get(`${APP}/../server.js`)).status, 404);
  const session = cookies(await signIn({ email: 'a@coditas.com' }, null));
  for (const f of ['app.js', 'lab.js', 'engine.js', 'vendor/jspdf.umd.min.js']) assert.equal((await get(`${APP}/${f}`, session)).status, 200, f);
  assert.deepEqual(await (await get(`${APP}/api/status`, session)).json(), { claude: false });
});
test('drawing with Claude', async () => {
  // A stand-in for the Claude API that streams one command.
  let seen, mode = 'ok'; const api = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c; seen = JSON.parse(b);
    if (mode === 'limit') return res.writeHead(429, { 'Content-Type': 'application/json', 'x-should-retry': 'false' }).end('{"type":"error","error":{"type":"rate_limit_error","message":"x"}}');
    res.writeHead(200, { 'Content-Type': 'text/event-stream' }); const ev = (o) => res.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
    ev({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: seen.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
    ev({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    for (const t of ['{"op":', '"no_change"}']) ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } });
    ev({ type: 'content_block_stop', index: 0 }); ev({ type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 3 } }); ev({ type: 'message_stop' }); res.end();
  }).listen(4314);
  const p = await run({ POTATO_CLIENT_ID: ID, POTATO_CLIENT_SECRET: SECRET, POTATO_URL: IDP, APP_URL: APP, ANTHROPIC_API_KEY: 'stand-in', ANTHROPIC_BASE_URL: 'http://localhost:4314' }, 4313);
  try {
    const session = cookies(await signIn({ email: 'a@coditas.com' }, null)), at = 'http://localhost:4313';
    const draw = (body, headers = {}) => fetch(`${at}/api/draw`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: session, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
    assert.deepEqual(await (await get(`${at}/api/status`, session)).json(), { claude: true });
    const res = await draw({ page: 'Page now' }); assert.equal(await res.text(), '{"op":"no_change"}');
    assert.equal(seen.model, 'claude-haiku-5-5'); assert.match(seen.system[0].text, /^You turn live speech/); assert.equal(seen.messages[0].content, 'Page now');
    await (await draw({ page: 'x', careful: true })).text(); assert.equal(seen.model, 'claude-opus-5-6');
    assert.equal((await draw({ page: 'x' }, { cookie: '' })).status, 401);
    assert.equal((await draw({ page: 'x' }, { 'Content-Type': 'text/plain' })).status, 403);
    assert.equal((await draw({ page: 'x' }, { 'sec-fetch-site': 'cross-site' })).status, 403);
    for (const bad of ['{', '{}', { page: 5 }, { page: 'x'.repeat(500000) }]) assert.equal((await draw(bad)).status, 400);
    mode = 'limit'; assert.equal((await draw({ page: 'x' })).status, 429); mode = 'ok';
    let last; for (let i = 0; i < 70 && last !== 429; i++) { const r = await draw({ page: 'x' }); last = r.status; await r.text(); } assert.equal(last, 429);
  } finally { p.kill(); api.close(); }
});
test('without a client the page is open', async () => {
  const p = await run({}, 4312); try { assert.match(await (await get('http://localhost:4312/')).text(), /id="begin"/); } finally { p.kill(); }
});
