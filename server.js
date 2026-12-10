// Run this project on its own: node server.js  →  http://localhost:3000
// Serves the demo store page, the browser tracking layer and the server-side /api/track endpoint.
const http = require('http');
const fs = require('fs');
const path = require('path');
const tracking = require('./tracking-api');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

function serve(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  if (p === '/config.js') { res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }); return res.end(tracking.configJs()); }
  if (p === '/api/track' && req.method === 'POST') return tracking.handleTrack(req, res);
  if (p === '/' || p === '/index.html') return serve(res, path.join(PUBLIC, 'index.html'));
  if (p === '/tracking.js') return serve(res, path.join(PUBLIC, 'tracking.js'));
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`Demo store: http://localhost:${PORT}  (${tracking.configJs().includes('"dry-run"') ? 'dry-run: nothing is sent' : 'sending to your test accounts'})`));
}

module.exports = server;
