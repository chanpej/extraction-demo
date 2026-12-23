import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import RAPIER from '@dimforge/rapier3d-compat';
import { WebSocketServer, type WebSocket } from 'ws';
import { HEROES } from '../src/sim/config';
import { STEP } from '../src/sim/fighter';
import { applyOp } from '../src/sim/profile';
import type { C2S, S2C } from '../src/sim/protocol';
import { Room, type Member } from '../src/sim/room';
import { World } from '../src/sim/world';
import { isLocal, isOpen, lanUrls } from './lan';
import { Store } from './store';

const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 30, LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
interface Session { key: string; member: Member; room: Room | null; ws: WebSocket | null }

/** 把游戏服务器挂到现有 HTTP 服务上，路径 /ws。exclusive 为 true 时拒绝其他升级请求 */
export async function attachGameServer(http: Server, o: { db: string; exclusive?: boolean }) {
  await RAPIER.init(); World.give(World.take()); // 先备好一座城，第一局就能立刻开始
  const store = new Store(o.db), rooms = new Map<string, Room>(), sessions = new Map<string, Session>(), wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });
  http.on('upgrade', (req: IncomingMessage, sock: Duplex, head: Buffer) => {
    if ((req.url ?? '').split('?')[0] !== '/ws') { if (o.exclusive) sock.destroy(); return; }
    wss.handleUpgrade(req, sock, head, ws => connect(ws, isLocal(req)));
  });

  function newRoom(kind: Room['kind']): Room | null {
    if (rooms.size >= MAX_ROOMS) return null; let c = ''; do { c = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join(''); } while (rooms.has(c));
    const r = new Room(c, kind, m => store.save(m.key, m.profile)); rooms.set(c, r); return r;
  }
  const sweep = (r: Room) => { if (!r.members.length && rooms.get(r.code) === r) { rooms.delete(r.code); r.dispose(); } };
  const leave = (s: Session) => { const r = s.room; if (!r) return; s.room = null; r.leave(s.member); s.member.agent = null; sweep(r); s.member.send({ t: 'left' }); };
  /** 断线的人在房间里也没有席位后，释放内存中的存档 */
  const forget = (s: Session) => { if (s.ws || (s.room && s.room.members.includes(s.member))) return; sessions.delete(s.key); store.release(s.key); };

  function connect(ws: WebSocket, local: boolean) {
    let s: Session | null = null, budget = 300, alive = true;
    const send = (m: S2C) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); }, fail = (m: string) => send({ t: 'error', m });
    const beat = setInterval(() => { if (!alive) { ws.terminate(); return; } alive = false; ws.ping(); }, 8000), refill = setInterval(() => { budget = Math.min(300, budget + 160); }, 1000);
    ws.on('pong', () => { alive = true; }); ws.on('error', () => ws.terminate());
    ws.on('close', () => { clearInterval(beat); clearInterval(refill); if (!s || s.ws !== ws) return; s.ws = null; const r = s.room; if (r) { if (!r.drop(s.member)) s.room = null; sweep(r); } forget(s); });
    const enter = (r: Room | null, start = false) => { if (!s) return; if (!r) { fail('服务器房间已满，请稍后再试'); return; } leave(s); s.member.score = null; if (!r.join(s.member)) { fail('房间人数已满'); return; } s.room = r; if (start) r.start(); };

    ws.on('message', raw => { try { handle(String(raw)); } catch (e) { console.error('Error while handling a message:', e); } }); // 单个客户端的坏消息不能拖垮整个服务器
    const handle = (raw: string) => {
      if (--budget < 0) { ws.close(1008, 'rate'); return; }
      let m: C2S; try { m = JSON.parse(raw); } catch { return; } if (!m || typeof m !== 'object') return;
      if (m.t === 'ping') { send({ t: 'pong', c: m.c }); return; }
      if (m.t === 'hello') {
        if (s || typeof m.token !== 'string' || !/^[0-9a-f]{32}$/.test(m.token)) return;
        const key = Store.key(m.token), old = sessions.get(key);
        if (old) { const prev = old.ws; old.ws = ws; s = old; if (prev) { prev.send(JSON.stringify({ t: 'error', m: '你的账号在另一个窗口登录了' } satisfies S2C)); prev.close(4001, 'replaced'); } } else { s = { key, room: null, ws, member: { key, profile: store.load(key), send, online: true, offT: 0, agent: null, score: null } }; sessions.set(key, s); }
        s.member.send = send; s.member.online = true; send({ t: 'profile', p: s.member.profile });
        if (s.room && s.room.members.includes(s.member)) s.room.resume(s.member, send); else s.room = null;
        return;
      }
      if (!s) return; const p = s.member.profile;
      switch (m.t) {
        case 'op': { if (s.member.agent?.alive) { fail('行动中无法调整装备'); return; } const e = applyOp(p, m.op); if (e) fail(e); else store.save(s.key, p); send({ t: 'profile', p }); s.room?.refresh(m.op?.k === 'name'); return; }
        case 'solo': { const r = newRoom('solo'); if (r) r.opts = { mode: 'ffa', bots: 6, diff: Math.max(0, Math.min(2, Math.floor(+m.diff || 0))) }; if (r) { r.drill = m.drill === true; r.mate = !r.drill && typeof m.mate === 'string' && Object.hasOwn(HEROES, m.mate) ? m.mate : null; } enter(r, true); return; }
        case 'quick': { const r = [...rooms.values()].find(x => x.kind === 'quick' && x.phase === 'lobby' && x.members.length < 6) ?? newRoom('quick'); if (r && !r.members.length) { r.opts = { mode: 'ffa', bots: 7, diff: 1 }; r.auto = 20; } enter(r); return; }
        case 'create': { const r = newRoom('private'); if (r) r.opts = { mode: 'coop', bots: 6, diff: 1, open: true }; enter(r); return; } // 和朋友开房多半是想组队
        case 'rooms': send({ t: 'rooms', list: [...rooms.values()].flatMap(r => r.info() ?? []).sort((a, b) => +a.playing - +b.playing || b.n - a.n).slice(0, 40), online: [...sessions.values()].filter(x => x.ws).length, open: isOpen(http), lan: local ? lanUrls(http) : [] }); return;
        case 'join': { const code = String(m.code ?? '').trim().toUpperCase().slice(0, 4), r = rooms.get(code); if (!r || r.kind === 'solo') { fail(`房间 ${code} 不存在`); return; } if (s.room === r) return; enter(r); return; }
        case 'leave': leave(s); return;
        default: s.room?.handle(s.member, m);
      }
    };
  }

  let last = performance.now(), acc = 0;
  const loop = setInterval(() => {
    const now = performance.now(); acc = Math.min(acc + (now - last) / 1000, 0.25); last = now;
    while (acc >= STEP) { acc -= STEP; for (const r of [...rooms.values()]) { try { r.tick(); } catch (e) { console.error(`Error in room ${r.code}:`, e); } sweep(r); } }
  }, 4);
  const tidy = setInterval(() => { for (const s of sessions.values()) if (!s.ws) { if (s.room && !s.room.members.includes(s.member)) s.room = null; forget(s); } }, 5000);
  const close = () => { clearInterval(loop); clearInterval(tidy); wss.clients.forEach(c => c.terminate()); store.close(); };
  http.on('close', close); return { rooms, close };
}
