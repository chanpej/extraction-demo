import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { attachGameServer } from './attach';
import { lanUrls } from './lan';

/** 正式运行：同一端口提供 dist 网页和游戏服务器。默认只监听本机，加 --host 才对局域网开放 */
const root = resolve(import.meta.dirname, '../dist'), port = Number(process.env.PORT) || 8080, host = process.argv.includes('--host') ? '0.0.0.0' : '127.0.0.1';
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.webp': 'image/webp', '.glb': 'model/gltf-binary' };
if (!existsSync(join(root, 'index.html'))) { console.error('dist not found. Run "npm run build" first.'); process.exit(1); }

const http = createServer((req, res) => {
  let path: string; try { path = decodeURIComponent((req.url ?? '/').split('?')[0]); } catch { res.writeHead(400).end(); return; }
  const file = resolve(root, '.' + (path === '/' ? '/index.html' : path));
  if (path === '/healthz') { res.writeHead(200).end('ok'); return; }
  if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end('Not found'); return; }
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': /-[\w-]{8}\.(js|css)$/.test(path) ? 'public, max-age=31536000, immutable' : path.startsWith('/assets/') ? 'public, max-age=3600' : 'no-cache' }); createReadStream(file).pipe(res);
});
await attachGameServer(http, { db: process.env.DB_FILE || 'data/game.db', exclusive: true });
http.on('error', (e: NodeJS.ErrnoException) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. An older game window is probably still open: close it, then start again.` : e); process.exit(1); });
http.listen(port, host, () => {
  console.log(`Server is running: http://localhost:${port}`); if (host !== '0.0.0.0') { console.log('Only this computer can join.'); return; }
  const urls = lanUrls(http); console.log(urls.length ? `Friends on the same LAN can open: ${urls.join('  or  ')}` : 'No LAN address found. Please check your network connection.'); console.log('If friends cannot connect: allow Node.js in Windows Firewall for your current network type (private or public).');
});
