// Tiny static server. Usage: node tools/serve.mjs [root] [port]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
export function serve(root, port = 0) {
  root = path.resolve(root);
  const s = http.createServer((q, r) => {
    let p = path.normalize(path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)));
    if (!p.startsWith(root)) { r.writeHead(403).end(); return; }
    if (p.endsWith(path.sep)) p += 'index.html';
    fs.readFile(p, (e, b) => { if (e) { r.writeHead(404).end(); return; } r.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(b); });
  });
  return new Promise(ok => s.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() })));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { (await import('./checks/help.mjs')).help(import.meta.url, 'Prints the address and serves until it is stopped. Default: this folder, port 5173.'); console.log((await serve(process.argv[2] || '.', +(process.argv[3] || 5173))).url); }
