import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { PLAYER, PVP, RAID } from '../src/config';
import { BTN, Fighter, differs, type Cmd } from '../src/net/fighter';
import type { S2C } from '../src/net/protocol';
import { World } from '../src/world';
import { Room, type Member } from '../server/room';

beforeAll(async () => { await RAPIER.init(); });
const cmd = (q: number, o: Partial<Cmd> = {}): Cmd => ({ q, x: 0, z: 0, a: 0, p: 0, b: 0, w: 0, r: 0, ...o });

class Bot {
  q = 0; log: S2C[] = []; m: Member;
  constructor(readonly room: Room, name: string) { this.m = room.join(name, x => this.log.push(structuredClone(x)))!; }
  input(o: Partial<Cmd> = {}) { this.room.handle(this.m, { t: 'cmd', c: cmd(++this.q, { r: this.room.time, ...o }) }); }
  got<T extends S2C['t']>(t: T) { return this.log.filter((x): x is Extract<S2C, { t: T }> => x.t === t); }
  put(x: number, z: number) { this.m.f!.player.teleport(x, 0.02, z); this.m.track = []; }
  get pos() { return this.m.f!.player.pos; }
}
function match(n: number) {
  const room = new Room('TEST'), bots = Array.from({ length: n }, (_, i) => new Bot(room, `P${i}`));
  room.handle(bots[0].m, { t: 'start' }); for (let i = 0; i < PVP.countdown * 60 + 2; i++) room.tick();
  expect(room.phase).toBe('play'); return { room, bots };
}
const ticks = (room: Room, n: number, f?: (i: number) => void) => { for (let i = 0; i < n; i++) { f?.(i); room.tick(); } };

describe('预测与校正', () => {
  it('客户端与服务器跑同样输入，结果一致', () => {
    const { room, bots: [a] } = match(1), local = new Fighter(new World(null)); local.reset(a.pos.x, a.pos.z);
    for (let i = 1; i <= 900; i++) {
      const c = cmd(i, { x: Math.sign(Math.sin(i / 37)), z: Math.sign(Math.cos(i / 53)), a: i / 90, p: Math.sin(i / 40) * 0.4, w: Math.floor(i / 200) % 2, b: (i % 70 === 0 ? BTN.jump : 0) | (i % 160 === 0 ? BTN.dash : 0) | (i % 9 < 5 ? BTN.fire | BTN.click : 0) | (i % 240 === 0 ? BTN.reload : 0) });
      a.input(c); a.q = i; room.tick(); local.step(c);
      expect(differs(local.snap(), a.m.f!.snap()), `第 ${i} 步`).toBe(false);
    }
  });
  it('从过去的状态重放输入，能回到同一结果', () => {
    const f = new Fighter(new World(null)); f.reset(-45, 0); let saved = f.snap(); const later: Cmd[] = [];
    for (let i = 1; i <= 120; i++) { const c = cmd(i, { z: 1, x: i % 40 < 20 ? 1 : -1, a: f.player.yaw, b: i === 70 ? BTN.jump : i === 80 ? BTN.dash : 0 }); f.step(c); if (i === 60) saved = structuredClone(f.snap()); else if (i > 60) later.push(c); }
    const end = f.snap(); f.restore(saved); later.forEach(c => f.step(c)); expect(differs(end, f.snap())).toBe(false);
  });
});

describe('对枪', () => {
  it('正面射击造成伤害并击杀，背包掉落', () => {
    const { room, bots: [a, b] } = match(2); a.put(0, -14); b.put(0, -24); b.m.bag = [[9001, 'gold']];
    ticks(room, 150, () => { if (b.m.state === 'alive') a.input({ b: BTN.fire }); });
    expect(b.m.state).toBe('dead'); expect(a.m.kills).toBe(1); expect(a.got('hit').at(-1)!.kill).toBe(true); expect(b.got('over')[0].items).toEqual(['gold']);
    const bag = room.boxes.find(x => x.info.name === 'P1的背包')!; expect(bag.items).toEqual([[9001, 'gold']]); expect(a.got('boxAdd')).toHaveLength(1);
  });
  it('隔墙打不到人', () => {
    const { room, bots: [a, b] } = match(2); a.put(-6, -12); b.put(-6, -5); a.m.f!.player.yaw = Math.PI;
    ticks(room, 120, () => a.input({ a: Math.PI, b: BTN.fire })); expect(b.m.f!.player.hp).toBe(PLAYER.hp); expect(a.got('hit')).toHaveLength(0);
  });
  it('延迟补偿：瞄准画面里（150ms 前）的位置能命中，瞄准不存在的位置打不中', () => {
    const run = (r: (now: number) => number) => {
      const { room, bots: [a, b] } = match(2); a.put(0, -14); b.put(-3, -24);
      ticks(room, 60, () => b.input({ x: 1 })); // b 以约 6.6 m/s 横向移动
      const now = room.time, past = b.m.track.reduce((p, t) => (Math.abs(t.ts - (now - 150)) < Math.abs(p.ts - (now - 150)) ? t : p)).p;
      expect(b.pos.x - past.x).toBeGreaterThan(0.8);
      a.input({ a: Math.atan2(-(past.x - 0), 10), p: -0.05, b: BTN.click, r: r(now) }); room.tick(); return a.got('hit').length;
    };
    expect(run(now => now - 150)).toBe(1); expect(run(now => now)).toBe(0);
    expect(run(() => -1e9)).toBe(0); // 谎报很久以前的时间会被限制在回溯上限内
  });
  it('榴弹伤人但不伤自己', () => {
    const { room, bots: [a, b] } = match(2); a.put(0, -14); b.put(0, -22); a.input({ p: -0.2, b: BTN.nade }); ticks(room, 120);
    expect(b.m.f!.player.hp + b.m.f!.player.shield).toBeLessThan(200); expect(a.m.f!.player.hp).toBe(PLAYER.hp); expect(b.got('boom')).toHaveLength(1);
  });
});

describe('防作弊与健壮性', () => {
  it('多发输入不能加速', () => {
    const { room, bots: [a, b] } = match(2); a.put(-45, 0); b.put(-45, 1.5); const x = a.pos.x, y = b.pos.x;
    ticks(room, 120, () => { for (let k = 0; k < 4; k++) a.input({ z: 1, a: -Math.PI / 2 }); b.input({ z: 1, a: -Math.PI / 2 }); });
    expect(b.pos.x - y).toBeGreaterThan(8); expect(a.pos.x - x).toBeLessThan((b.pos.x - y) * 1.2);
  });
  it('连点不能突破射速', () => { const { room, bots: [a] } = match(1); ticks(room, 60, () => a.input({ b: BTN.click | BTN.fire })); expect(30 - a.m.f!.ammo[0].mag).toBeLessThanOrEqual(10); });
  it('非法消息被忽略', () => {
    const { room, bots: [a] } = match(1), p = a.pos.clone();
    for (const c of [null, {}, cmd(1, { a: NaN }), cmd(1, { x: Infinity }), cmd(1.5), cmd(-1), cmd(1, { w: 7 }), cmd(1, { r: '1' as unknown as number })]) room.handle(a.m, { t: 'cmd', c: c as Cmd });
    room.handle(a.m, { t: 'take', u: 1 }); room.handle(a.m, { t: 'open', id: -5 }); room.handle(a.m, { t: 'bogus' } as never); ticks(room, 10);
    expect(a.pos.distanceTo(p)).toBeLessThan(0.01); expect(a.m.queue).toHaveLength(0);
  });
  it('大幅移动输入被限制', () => { const { room, bots: [a] } = match(1); a.put(-45, 0); ticks(room, 60, () => a.input({ z: 1000, a: -Math.PI / 2 })); expect(a.pos.x).toBeLessThan(-37); });
});

describe('物资与撤离', () => {
  const near = (b: Bot, box: Room['boxes'][number], side = 1) => b.put(box.info.p[0], box.info.p[2] + 1.2 * side);
  it('两人抢同一件，只有一人拿到，且物品不会凭空增减', () => {
    const { room, bots: [a, b] } = match(2), box = room.boxes.find(x => x.info.name === '物资箱' && x.info.p[0] === 12)!; near(a, box); near(b, box, -1);
    a.input(); b.input(); room.handle(a.m, { t: 'open', id: box.info.id }); room.handle(b.m, { t: 'open', id: box.info.id }); const n = box.items.length;
    expect(a.got('box')[0].items).toHaveLength(0); // 没搜出来之前不泄露内容
    room.handle(a.m, { t: 'take', u: box.items[0][0] }); expect(a.m.bag).toHaveLength(0);
    ticks(room, 200); const u = box.items[0][0]; room.handle(a.m, { t: 'take', u }); room.handle(b.m, { t: 'take', u });
    expect(a.m.bag.map(i => i[0])).toEqual([u]); expect(b.m.bag).toHaveLength(0); expect(box.items).toHaveLength(n - 1);
  });
  it('离得远打不开，走远会自动关闭', () => {
    const { room, bots: [a] } = match(1), box = room.boxes.find(x => x.info.p[0] === 12)!; a.put(-45, 0); room.handle(a.m, { t: 'open', id: box.info.id }); expect(a.m.open).toBeNull();
    near(a, box); room.handle(a.m, { t: 'open', id: box.info.id }); expect(a.m.open).toBe(box); a.put(-45, 0); room.tick(); expect(a.m.open).toBeNull(); expect(a.got('shut')).toHaveLength(1);
  });
  it('背包满了拿不下', () => {
    const { room, bots: [a] } = match(1), box = room.boxes.find(x => x.info.p[0] === 12)!; near(a, box); a.m.bag = Array.from({ length: PLAYER.bag }, (_, i) => [8000 + i, 'scrap']);
    room.handle(a.m, { t: 'open', id: box.info.id }); ticks(room, 60); room.handle(a.m, { t: 'take', u: box.items[0][0] }); expect(a.m.bag).toHaveLength(PLAYER.bag);
  });
  it('撤离读满成功，其他人收到警告，全员结束后回到房间并有战绩', () => {
    const { room, bots: [a, b] } = match(2), e = room.extracts[0]; a.put(e.x, e.z); a.m.bag = [[9001, 'gold']]; ticks(room, RAID.extractHold * 60 + 5);
    expect(a.m.state).toBe('out'); expect(a.got('over')[0].win).toBe(true); expect(b.got('note').some(n => n.m.includes('撤离'))).toBe(true); expect(room.phase).toBe('play');
    room.handle(b.m, { t: 'quit' }); room.tick(); expect(room.phase).toBe('lobby'); expect(a.got('lobby').at(-1)!.last.map(s => [s.name, s.value])).toEqual([['P0', 650], ['P1', 0]]);
    room.handle(a.m, { t: 'start' }); expect(room.phase).toBe('count'); expect(a.m.bag).toHaveLength(0);
  });
  it('断线视为阵亡并掉包，房主转移，对局继续', () => {
    const { room, bots: [a, b, c] } = match(3); a.m.bag = [[9001, 'gold']]; room.leave(a.m); ticks(room, 5);
    expect(room.boxes.some(x => x.info.name === 'P0的背包')).toBe(true); expect(room.phase).toBe('play'); expect(b.got('lobby').at(-1)!.members[0]).toMatchObject({ name: 'P1', host: true }); expect(c.m.state).toBe('alive');
  });
  it('超时全员失败', () => { const { room, bots: [a] } = match(1); room.left = 0.05; ticks(room, 10); expect(a.got('over')[0].win).toBe(false); expect(room.phase).toBe('lobby'); });
  it('最多 6 人，出生点互不重叠', () => {
    const { room, bots } = match(6); expect(room.join('x', () => {})).toBeNull();
    for (const a of bots) for (const b of bots) if (a !== b) expect(a.pos.distanceTo(b.pos)).toBeGreaterThan(12);
    const nav = new World(null); for (const s of nav.pvpSpawns) expect(nav.nav.isFree(s.x, s.z)).toBe(true);
  });
  it('6 人同时移动开火，每 tick 耗时远低于 16.7ms', () => {
    const { room, bots } = match(6), t = performance.now(); ticks(room, 600, i => bots.forEach((b, k) => b.input({ z: 1, a: i / 50 + k, w: 1, b: BTN.click | BTN.fire })));
    const ms = (performance.now() - t) / 600; console.log(`6 人房间平均每 tick ${ms.toFixed(2)} ms`); expect(ms).toBeLessThan(6);
  });
});
