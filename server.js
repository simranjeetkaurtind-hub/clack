// Serves Clack. People sign in with Potato, and then the app opens at the same address.
// With ANTHROPIC_API_KEY set, phrases without a built-in rule go to Claude. Without it, clear phrases still draw.
const crypto = require('node:crypto');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { potato } = require('./potato');
const { drawer } = require('./claude');

const APP = path.join(__dirname, 'public', 'app');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.ttf': 'font/ttf' };
// Only these files can be served, so no address can reach anything else.
const files = new Map(fs.readdirSync(APP, { recursive: true }).filter((f) => TYPES[path.extname(f)]).map((f) => [`/${f.split(path.sep).join('/')}`, { type: TYPES[path.extname(f)], body: fs.readFileSync(path.join(APP, f)) }]));
// Browsers can keep a script for hours behind the lab's network, so each script's address changes when the script does.
const page = files.get('/index.html').body.toString().replace(/<script src="([^"]+)"/g, (_, f) => `<script src="${f}?v=${crypto.createHash('sha256').update(files.get(`/${f}`).body).digest('hex').slice(0, 10)}"`);
files.delete('/index.html');
const loginPage = fs.readFileSync(path.join(__dirname, 'public', 'login.html'), 'utf8');
const port = Number(process.env.PORT) || 3000;
const auth = potato(process.env);
const claude = drawer(process.env);
const BODY_LIMIT = 400 * 1024;

const HEAD = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" };
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plain = (res, code, text, more) => res.writeHead(code, { 'Content-Type': 'text/plain', ...more }).end(text);
const html = (req, res, code, body, more) => res.writeHead(code, { ...HEAD, ...more }).end(req.method === 'HEAD' ? undefined : body);
const go = (res, to, cookies) => res.writeHead(302, { Location: to, 'Cache-Control': 'no-store', 'Set-Cookie': cookies }).end();

const PROBLEMS = {
  denied: 'Sign-in was cancelled. Try again when you are ready.',
  expired: 'That sign-in took too long or was opened in another tab. Please try again.',
  outside: 'Clack is only for Coditas accounts. Sign in with your Coditas email.',
  failed: 'Potato could not sign you in just now. Please try again in a minute.',
};
const login = (req, res, code, problem, cookies = []) => html(req, res, code, loginPage.replace('<!--problem-->', () => (problem ? `<p class="problem" role="alert">${PROBLEMS[problem]}</p>` : '')), { 'Set-Cookie': cookies });

async function read(req) {
  if (!(Number(req.headers['content-length']) <= BODY_LIMIT)) return null;
  let size = 0; const parts = [];
  for await (const part of req) { size += part.length; if (size > BODY_LIMIT) return null; parts.push(part); }
  try { return JSON.parse(Buffer.concat(parts).toString()); } catch { return null; }
}

async function draw(req, res) {
  const user = auth && auth.user(req.headers.cookie);
  if (!user) return plain(res, 401, 'Sign in first');
  // JSON from this site only: another site cannot send this without the browser asking first, and we never allow it.
  if (!/^application\/json\b/.test(req.headers['content-type'] || '') || !['same-origin', undefined].includes(req.headers['sec-fetch-site'])) return plain(res, 403, 'Not allowed');
  if (!claude) return plain(res, 503, 'Claude is not set up');
  const body = await read(req);
  if (!body || typeof body.page !== 'string' || !body.page.trim()) return plain(res, 400, 'Bad request');
  const leave = claude.enter(user.email);
  if (!leave) return plain(res, 429, 'Too many requests');
  const stop = new AbortController();
  res.on('close', () => stop.abort());
  try {
    await claude.draw({ page: body.page, isCareful: body.careful === true, signal: stop.signal, onText: (text) => {
      if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Accel-Buffering': 'no' });
      res.write(text);
    } });
    if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end();
  } catch (error) {
    if (stop.signal.aborted) return;
    console.error('Claude did not answer:', error.status || '', error.name); // never the text of the page
    if (res.headersSent) res.destroy(); else plain(res, claude.status(error), 'Claude did not answer');
  } finally { leave(); }
}

async function handle(req, res) {
  const [pathname, search = ''] = req.url.split('?');
  if (pathname === '/health') return plain(res, 200, 'ok');
  if (pathname === '/logout' && req.method === 'POST' && auth) return go(res, '/', [auth.clear('session')]);
  if (pathname === '/api/draw' && req.method === 'POST') return draw(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') return plain(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });

  if (pathname === '/login' && auth) {
    try {
      const { url, cookie } = await auth.start();
      return go(res, url, [cookie]);
    } catch (error) {
      console.error('Potato sign-in could not start:', error.message);
      return login(req, res, 502, 'failed');
    }
  }
  if (pathname === '/auth/callback' && auth) {
    const query = new URLSearchParams(search);
    if (!query.has('code') && !query.has('error')) return go(res, '/', []);
    try {
      const cookie = await auth.finish(query, req.headers.cookie);
      return go(res, '/', [cookie, auth.clear('start')]);
    } catch (error) {
      console.error('Potato sign-in did not finish:', error.message);
      return login(req, res, error.problem === 'failed' || !error.problem ? 502 : 403, error.problem || 'failed', [auth.clear('start')]);
    }
  }

  const user = auth ? auth.user(req.headers.cookie) : null, inside = user || !auth;
  if (pathname === '/api/status') return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ claude: !!(user && claude) }));
  const file = files.get(pathname);
  if (file) {
    if (!inside && !pathname.startsWith('/fonts/')) return plain(res, 401, 'Sign in first');
    const still = /^\/(?:fonts|vendor)\//.test(pathname);
    return res.writeHead(200, { 'Content-Type': file.type, 'Cache-Control': still ? 'private, max-age=604800' : 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).end(req.method === 'HEAD' ? undefined : file.body);
  }
  if (pathname !== '/') return plain(res, 404, 'Not found');
  if (!inside) return login(req, res, 200);
  const who = user ? `<form class="signed" method="post" action="/logout">Signed in as ${escape(user.email)} <button>Sign out</button></form><style>.signed{padding:8px 20px 20px;text-align:center;font-size:15px;color:#60646c}.signed button{border:0;background:none;padding:0;font:inherit;color:inherit;text-decoration:underline;cursor:pointer}</style>` : '';
  return html(req, res, 200, page.replace('<!--signed-in-->', () => who));
}

http.createServer((req, res) => {
  handle(req, res).catch((error) => {
    console.error('Request failed:', error.message);
    if (!res.headersSent) plain(res, 500, 'Something went wrong');
  });
}).listen(port, () => {
  console.log(`Clack on port ${port}, Potato sign-in ${auth ? 'on' : 'off'}, Claude ${claude ? 'on' : 'off'}`);
  if (auth) potato.describe(process.env).then((text) => console.log(text));
});
