import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { InputBuffer, Predictor } from '../src/client/predict';
import { MATCH, PARRY, SWINGS, type HeroId } from '../src/sim/config';
import { BTN, Fighter, type Cmd } from '../src/sim/fighter';
import { Monster } from '../src/sim/monster';
import { newProfile } from '../src/sim/profile';
import type { S2C } from '../src/sim/protocol';
import { Room, type Member } from '../src/sim/room';
import { World } from '../src/sim/world';

beforeAll(async () => { await RAPIER.init(); });
const cmd = (q: number, o: Partial<Cmd> = {}): Cmd => ({ q, x: 0, z: 0, a: 0, p: 0, b: 0, r: 0, ...o });
function setup(...heroes: HeroId[]) {
  const room = new Room('T', 'private'); room.opts = { mode: 'ffa', bots: 0, diff: 1 };
  const ps = heroes.map((hero, i) => { const log: S2C[] = [], m: Member = { key: `${i}`, profile: { ...newProfile(), hero }, online: true, offT: 0, agent: null, score: null, send: x => log.push(structuredClone(x)) }; room.join(m); return { m, log, q: 0, get a() { return m.agent!; }, /** lag 是往返延迟 */ input(lag: number, o: Partial<Cmd> = {}) { room.handle(m, { t: 'cmd', c: cmd(++this.q, { r: room.time - MATCH.interp - lag, ...o }) }); }, hurts() { return log.filter(x => x.t === 'hurt').map(x => x.b); } }; });
  room.start(); room.monsters.length = 0; for (let i = 0; i < MATCH.countdown * 60 + 2; i++) room.tick(); room.monsters.length = 0; const o = room.world.dropSites[0]; ps.forEach((p, i) => p.a.f.teleport(o.x + i * 6, 0.02, o.z + 4)); /* 出生点是随机的，可能贴着墙：统一站到四周没有遮挡的地方 */ return { room, ps };
}
/** 怪物在服务器第 0 毫秒挥中；玩家的格挡在 press 毫秒后才到服务器。返回受击种类 */
function late(lag: number, press: number, stun = false) {
  const { room, ps: [p] } = setup('warden'); for (let i = 0; i < 90; i++) { p.input(lag); room.tick(); room.monsters.length = 0; } const s = room.world.dropSites[0]; p.a.f.teleport(s.x, 0.02, s.z); const at = p.a.f.pos, m = new Monster(9999, 'deep', { x: at.x, z: at.z - 1.6 }, { x: at.x, z: at.z - 1.6 }, 0, 9, 1); m.yaw = 0; m.stunT = 9; room.monsters = [m];
  (room as unknown as { ctx: { claw(m: Monster): void } }).ctx.claw(Object.assign(m, { stunT: 0 })); m.stunT = stun ? 1 : 0.1; for (let t = 0; t < 30; t++) { p.input(lag, { b: t * 16.7 >= press ? BTN.alt : 0 }); room.tick(); } room.dispose(); return p.hurts();
}

describe('按玩家看到的画面结算', () => {
  it('延迟 150 毫秒的玩家在画面命中前格挡，算弹反', () => { expect(late(150, 60)).toEqual([2]); expect(late(150, 400)).toEqual([0]); });
  it('没有延迟时立即结算', () => { expect(late(0, 60)).toEqual([0]); });
  it('延迟再高，最多也只等 PARRY.maxDelay', () => { expect(late(390, PARRY.maxDelay * 1000 + 90)).toEqual([0]); });
  it('结算前怪物已被打晕，这一击落空', () => { expect(late(150, 400, true)).toEqual([]); });
  it('两名真人对打：延迟高的守夜人也能弹反', () => {
    const { room, ps: [a, b] } = setup('warden', 'warden'); b.a.f.teleport(a.a.f.pos.x, a.a.f.pos.y, a.a.f.pos.z - 2); for (let i = 0; i < 90; i++) { a.input(20); b.input(150, { a: Math.PI }); room.tick(); }
    const hit = Math.round(SWINGS.warden[0].windup * 60); for (let i = 0; i < 40; i++) { a.input(20, { b: i === 0 ? BTN.fire : 0 }); b.input(150, { a: Math.PI, b: i >= hit + 5 ? BTN.alt : 0 }); room.tick(); } expect(b.hurts()).toEqual([2]); expect(a.a.f.stunT).toBeGreaterThan(0); room.dispose();
  });
});
describe('格挡与输入手感', () => {
  it('格挡可以打断挥剑前摇；连续乱按不会一直弹反', () => {
    const f = new Fighter(new World(), 'warden'); f.reset(0, -114, f.mods); let q = 0; for (let i = 0; i < 20; i++) f.step(cmd(++q)); f.step(cmd(++q, { b: BTN.fire })); expect(f.swingT).toBeGreaterThan(0); f.step(cmd(++q, { b: BTN.fire | BTN.alt })); expect(f.swingT).toBe(0); expect(f.parrying).toBe(true);
    f.step(cmd(++q)); f.step(cmd(++q, { b: BTN.alt })); expect(f.blocking).toBe(true); expect(f.parrying).toBe(false); for (let i = 0; i < 40; i++) f.step(cmd(++q)); f.step(cmd(++q, { b: BTN.alt })); expect(f.parrying).toBe(true);
  });
  it('冷却快结束时点的攻击、落地前按的跳跃不会丢；太早的会作废', () => {
    const f = new Fighter(new World(), 'warden'), b = new InputBuffer(); f.reset(0, -114, f.mods); let q = 0; const go = (n: number) => { let hits = 0, jumps = 0; for (let i = 0; i < n; i++) { const r = f.step(cmd(++q, { b: b.take(f) })); if (r.swing >= 0) { hits++; b.used(BTN.fire); } if (r.jumped) { jumps++; b.used(BTN.jump); } } return [hits, jumps]; };
    go(20); b.press(BTN.fire); expect(go(10)[0]).toBe(1); b.press(BTN.fire); expect(go(30)[0]).toBe(1); go(40); b.press(BTN.jump); expect(go(5)[1]).toBe(1); b.press(BTN.jump); expect(go(20)[1]).toBe(0); while (!(f.pos.y < 0.45 && f.vel.y < 0)) go(1); b.press(BTN.jump); expect(go(14)[1]).toBe(1);
  });
});
it('训练场：怪物逐个上场，不会死，不动存档', () => {
  const room = new Room('T', 'solo'), log: S2C[] = [], profile = { ...newProfile(), hero: 'warden' as HeroId }, before = JSON.stringify(profile), m: Member = { key: 'a', profile, online: true, offT: 0, agent: null, score: null, send: x => log.push(structuredClone(x)) }; room.opts = { mode: 'ffa', bots: 6, diff: 2 }; room.drill = true; room.join(m); room.start(); let most = 0;
  for (let i = 0; i < 60 * 45; i++) { room.tick(); most = Math.max(most, room.monsters.length); } expect(most).toBe(1); expect(log.filter(x => x.t === 'hurt').length).toBeGreaterThan(4); expect(m.agent!.alive).toBe(true); room.monsters[0].hp = 0; room.monsters.length = 0; for (let i = 0; i < 200; i++) room.tick(); expect(room.monsters).toHaveLength(1);
  room.handle(m, { t: 'quit' }); room.tick(); expect(log.some(x => x.t === 'over')).toBe(true); expect(room.phase).toBe('lobby'); expect(JSON.stringify(profile)).toBe(before); room.dispose();
});
it('单人局暂停时关掉网页，房间照样会到期释放', () => {
  const room = new Room('T', 'solo'), m: Member = { key: 'a', profile: newProfile(), online: true, offT: 0, agent: null, score: null, send: () => {} }; room.opts = { mode: 'ffa', bots: 0, diff: 0 }; room.join(m); room.start(); for (let i = 0; i < 200; i++) room.tick(); room.handle(m, { t: 'pause', on: true }); room.drop(m); m.offT = 0.2; for (let i = 0; i < 30; i++) room.tick(); expect(room.phase).toBe('lobby'); expect(room.members).toHaveLength(0); room.dispose();
});
it('怪物不会挤进人的身体里', () => {
  const { room, ps: [p] } = setup('warden'); const at = p.a.f.pos, m = new Monster(9999, 'deep', { x: at.x, z: at.z - 0.3 }, { x: at.x, z: at.z }, 0, 99, 0); room.monsters = [m]; m.provoke(p.a.id, p.a.f.eye()); let close = 9, calm = 0; for (let i = 0; i < 400; i++) { p.a.hp = 200; room.tick(); calm = m.leapT > 0 ? 0 : calm + 1; if (i > 60 && calm > 20) close = Math.min(close, Math.hypot(m.pos.x - p.a.f.pos.x, m.pos.z - p.a.f.pos.z)); } expect(close).toBeGreaterThan(1.1); expect(p.hurts().length).toBeGreaterThan(1); room.dispose();
});
it('开局不久掉线重连：旧输入混不进来，新输入立刻有效', () => {
  const { room, ps: [p] } = setup('warden', 'rivet'); for (let i = 0; i < 300; i++) { p.input(30); room.tick(); room.monsters.length = 0; } room.drop(p.m); p.log.length = 0; room.resume(p.m, x => p.log.push(structuredClone(x)));
  p.input(30, { x: 1 }); room.tick(); const start = p.log.find(x => x.t === 'start')!; const world = new World(), f = new Fighter(world, 'warden'); f.reset(start.x, start.z, f.mods); const pre = new Predictor(f, start.q, () => 0), x0 = p.a.f.pos.clone();
  for (let i = 0; i < 30; i++) { const c = cmd(++pre.q, { z: 1, r: room.time }); pre.step(c); room.handle(p.m, { t: 'cmd', c }); room.tick(); room.monsters.length = 0; } expect(p.a.ack).toBe(pre.q); expect(p.a.f.pos.distanceTo(x0)).toBeGreaterThan(1.5); room.dispose();
});
