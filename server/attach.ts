import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import RAPIER from '@dimforge/rapier3d-compat';
import { WebSocketServer, type WebSocket } from 'ws';
import type { C2S, S2C } from '../src/net/protocol';
import { STEP } from '../src/net/fighter';
import { Room, type Member } from './room';

const MAX_ROOMS = 20, LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** 把游戏服务器挂到现有 HTTP 服务上，路径 /ws。exclusive 为 true 时拒绝其他升级请求 */
export async function attachGameServer(http: Server, exclusive = false) {
  await RAPIER.init();
  const rooms = new Map<string, Room>(), wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });
  http.on('upgrade', (req: IncomingMessage, sock: Duplex, head: Buffer) => {
    if ((req.url ?? '').split('?')[0] !== '/ws') { if (exclusive) sock.destroy(); return; }
    wss.handleUpgrade(req, sock, head, ws => connect(ws));
  });

  function newCode() { let c = ''; do { c = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join(''); } while (rooms.has(c)); return c; }
  function connect(ws: WebSocket) {
    let room: Room | null = null, me: Member | null = null, budget = 300, alive = true;
    const send = (m: S2C) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };
    const leave = () => { if (!room || !me) return; const r = room; r.leave(me); room = me = null; if (!r.members.length) { rooms.delete(r.code); r.dispose(); } };
    const beat = setInterval(() => { if (!alive) { ws.terminate(); return; } alive = false; ws.ping(); }, 10000);
    const refill = setInterval(() => { budget = Math.min(300, budget + 150); }, 1000);
    ws.on('pong', () => { alive = true; });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => { clearInterval(beat); clearInterval(refill); leave(); });
    ws.on('message', raw => {
      if (--budget < 0) { ws.close(1008, 'rate'); return; }
      let msg: C2S; try { msg = JSON.parse(String(raw)); } catch { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'leave') { leave(); return; }
      if (msg.t !== 'join') { if (room && me) room.handle(me, msg); else if (msg.t === 'ping') send({ t: 'pong', c: msg.c }); return; }
      if (room) return;
      const name = String(msg.name ?? '').replace(/[\p{C}]/gu, '').trim().slice(0, 12) || '无名特工', code = String(msg.code ?? '').trim().toUpperCase();
      let target = rooms.get(code);
      if (code && !target) { send({ t: 'error', m: `房间 ${code.slice(0, 4)} 不存在` }); return; }
      if (!target) { if (rooms.size >= MAX_ROOMS) { send({ t: 'error', m: '服务器房间已满' }); return; } target = new Room(newCode()); rooms.set(target.code, target); }
      me = target.join(name, send); if (me) room = target; else send({ t: 'error', m: '房间人数已满' });
    });
  }

  let last = performance.now(), acc = 0;
  const loop = setInterval(() => {
    const now = performance.now(); acc = Math.min(acc + (now - last) / 1000, 0.25); last = now;
    while (acc >= STEP) { acc -= STEP; for (const r of rooms.values()) { try { r.tick(); } catch (e) { console.error(`房间 ${r.code} 出错`, e); } } }
  }, 5);
  http.on('close', () => { clearInterval(loop); wss.clients.forEach(c => c.terminate()); });
}
