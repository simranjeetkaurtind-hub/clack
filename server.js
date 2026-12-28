// Serves the Clack start page. The app itself runs on Claude, so there are no secrets or data here.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const page = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
const port = Number(process.env.PORT) || 3000;

http.createServer((req, res) => {
  const pathname = req.url.split('?')[0];
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
  if (pathname === '/health') return res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
  if (pathname !== '/') return res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  res.end(req.method === 'HEAD' ? undefined : page);
}).listen(port, () => console.log(`Clack start page on port ${port}`));
