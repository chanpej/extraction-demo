import type { Server } from 'node:http';
import { defineConfig, type Plugin } from 'vite';

/** 开发时把联机服务器挂在同一个端口上，npm run dev 一条命令即可 */
const gameServer = (): Plugin => ({
  name: 'game-server', apply: 'serve',
  async configureServer(s) {
    if (process.env.VITEST || !s.httpServer) return;
    const { attachGameServer } = (await s.ssrLoadModule('/server/attach.ts')) as typeof import('./server/attach');
    await attachGameServer(s.httpServer as Server, { db: 'data/dev.db' });
  },
});
export default defineConfig({ plugins: [gameServer()], server: { watch: { ignored: ['**/data/**'] } }, build: { target: 'es2022', chunkSizeWarningLimit: 6000 } });
