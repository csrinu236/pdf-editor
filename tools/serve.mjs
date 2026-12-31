/* Opens the editor to phones and tablets in the same Wi-Fi: npm run phone. It only hands out the editor's own files, and it can't receive any:
   the PDFs you open stay on the phone. Stop it with Ctrl+C. */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), port = +(process.argv[2] || 8080), host = process.argv[3] || '0.0.0.0';
const TYPE = {html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', webmanifest: 'application/manifest+json'};
const allowed = /^(?:[\w-]+\.(?:html|js|css|svg|webmanifest)|lib\/[\w.-]+\.js|lib\/data\/[\w.-]+\.js)$/;
http.createServer((q, r) => {
  const name = q.url.split('?')[0].slice(1) || 'index.html', file = path.join(root, name);
  if (!['GET', 'HEAD'].includes(q.method) || !allowed.test(name) || !fs.existsSync(file)) { r.writeHead(404).end('Not here'); return; }
  r.writeHead(200, {'Content-Type': TYPE[path.extname(name).slice(1)], 'Content-Length': fs.statSync(file).size, 'Cache-Control': 'no-cache'});
  if (q.method === 'HEAD') r.end(); else fs.createReadStream(file).pipe(r);
}).on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Try: npm run phone -- ${port + 1}` : e.message); process.exit(1); }).listen(port, host, () => {
  const at = Object.values(os.networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal).map(a => a.address);
  console.log(`The editor is open to your Wi-Fi. On the phone, go to:\n\n${at.map(a => `   http://${a}:${port}`).join('\n') || `   http://localhost:${port}`}\n\nStop with Ctrl+C.`);
});
