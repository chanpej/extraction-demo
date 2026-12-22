import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { attachGameServer } from './attach';

/** 正式运行：同一端口提供 dist 网页和游戏服务器。默认只监听本机，加 --host 才对局域网开放 */
const root = resolve('dist'), port = Number(process.env.PORT) || 8080, host = process.argv.includes('--host') ? '0.0.0.0' : '127.0.0.1';
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
if (!existsSync(join(root, 'index.html'))) { console.error('找不到 dist，请先运行 npm run build'); process.exit(1); }

const http = createServer((req, res) => {
  let path: string; try { path = decodeURIComponent((req.url ?? '/').split('?')[0]); } catch { res.writeHead(400).end(); return; }
  const file = resolve(root, '.' + (path === '/' ? '/index.html' : path));
  if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end('Not found'); return; }
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' }); createReadStream(file).pipe(res);
});
await attachGameServer(http, true);
http.listen(port, host, () => console.log(`服务器已启动：http://localhost:${port}${host === '0.0.0.0' ? '（已对局域网开放）' : ''}`));
