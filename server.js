// Serves the Clack start page. The app itself runs on Claude, so there are no secrets or data in the page.
// With a Potato client set, people sign in with Potato first. Without one, the page is open.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { potato } = require('./potato');

const page = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
// The sign-in page uses the same typeface as the start page, which carries it inline.
const loginPage = fs.readFileSync(path.join(__dirname, 'public', 'login.html'), 'utf8').replace('/*fonts*/', () => (page.match(/@font-face\s*{[^}]*}/g) || []).join('\n'));
const port = Number(process.env.PORT) || 3000;
const auth = potato(process.env);

const HEAD = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' };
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

async function handle(req, res) {
  const [pathname, search = ''] = req.url.split('?');
  if (pathname === '/health') return plain(res, 200, 'ok');
  if (pathname === '/logout' && req.method === 'POST' && auth) return go(res, '/', [auth.clear('session')]);
  if (req.method !== 'GET' && req.method !== 'HEAD') return plain(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
  if (!auth) return pathname === '/' ? html(req, res, 200, page) : plain(res, 404, 'Not found');

  if (pathname === '/login') {
    try {
      const { url, cookie } = await auth.start();
      return go(res, url, [cookie]);
    } catch (error) {
      console.error('Potato sign-in could not start:', error.message);
      return login(req, res, 502, 'failed');
    }
  }
  if (pathname === '/auth/callback') {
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

  if (pathname !== '/') return plain(res, 404, 'Not found');

  const user = auth.user(req.headers.cookie);
  if (!user) return login(req, res, 200);
  const who = `<form class="signed" method="post" action="/logout">Signed in as ${escape(user.email)} <button>Sign out</button></form><style>.signed{padding:20px;text-align:center;font-size:14px;color:#60646c}.signed button{border:0;background:none;padding:0;font:inherit;color:inherit;text-decoration:underline;cursor:pointer}</style>`;
  return html(req, res, 200, page.replace('<!--signed-in-->', () => who));
}

http.createServer((req, res) => {
  handle(req, res).catch((error) => {
    console.error('Request failed:', error.message);
    if (!res.headersSent) plain(res, 500, 'Something went wrong');
  });
}).listen(port, () => {
  console.log(`Clack start page on port ${port}, Potato sign-in ${auth ? 'on' : 'off'}`);
  if (auth) potato.describe(process.env).then((text) => console.log(text));
});
