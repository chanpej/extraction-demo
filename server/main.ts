import { spawn } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { attachGameServer } from './attach';
import { lanUrls } from './lan';
import { TAG, holder } from './port';

/** 正式运行：同一端口提供 dist 网页和游戏服务器。默认只监听本机，加 --host 才对局域网开放 */
const root = resolve(import.meta.dirname, '../dist'), fixed = Number(process.env.PORT) || 0, lan = process.argv.includes('--host'), host = lan ? '0.0.0.0' : '127.0.0.1', version = String(JSON.parse(readFileSync(resolve(root, '../package.json'), 'utf8')).version);
let port = fixed || 8080;
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.webp': 'image/webp', '.glb': 'model/gltf-binary' };
if (!existsSync(join(root, 'index.html'))) { console.error('dist not found. Run "npm run build" first.'); process.exit(1); }

const http = createServer((req, res) => {
  let path: string; try { path = decodeURIComponent((req.url ?? '/').split('?')[0]); } catch { res.writeHead(400).end(); return; }
  const file = resolve(root, '.' + (path === '/' ? '/index.html' : path));
  if (path === '/healthz') { res.writeHead(200, { [TAG]: `${version} ${lan ? 'lan' : 'local'}` }).end('ok'); return; }
  if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end('Not found'); return; }
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': /-[\w-]{8}\.(js|css)$/.test(path) ? 'public, max-age=31536000, immutable' : path.startsWith('/assets/') ? 'public, max-age=3600' : 'no-cache' }); createReadStream(file).pipe(res);
});
/** 要等它做完再退出：主进程一结束，Windows 会把还没跑完的子进程一起关掉 */
const browse = () => new Promise<void>(r => { if (process.argv.includes('--open') && process.platform === 'win32') spawn('cmd', ['/c', 'start', '', `http://localhost:${port}`], { stdio: 'ignore', windowsHide: true }).on('error', () => r()).on('exit', () => r()); else r(); });
for (let told = false; ;) {
  const h = await holder(port); if (h.k === 'free') break;
  if (h.k === 'game') {
    if (h.version === version && h.lan === lan) { console.log(`The game is already running in another window: http://localhost:${port}`); await browse(); process.exit(0); }
    if (!told) { told = true; console.log(`\nAn older game window is still running on port ${port}, so friends may not be able to join.\nPlease close all other black windows. This one will continue by itself...`); } await new Promise(r => setTimeout(r, 1000)); continue;
  }
  if (fixed || port >= 8089) { console.error(`Port ${port} is used by another program. Close that program, then start again.`); process.exit(1); }
  console.log(`Port ${port} is used by another program. Trying ${port + 1}...`); port++;
}
await attachGameServer(http, { db: process.env.DB_FILE || 'data/game.db', exclusive: true });
http.on('error', (e: NodeJS.ErrnoException) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Close the program that uses it, then start again.` : e); process.exit(1); });
http.listen(port, host, () => {
  console.log(`Server is running: http://localhost:${port}`); void browse(); if (!lan) { console.log('Only this computer can join.'); return; }
  const urls = lanUrls(http); console.log(urls.length ? `Friends on the same LAN can open: ${urls.join('  or  ')}` : 'No LAN address found. Please check your network connection.'); console.log('If friends cannot connect: allow Node.js in Windows Firewall for your current network type (private or public).');
});
