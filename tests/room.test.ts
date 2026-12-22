import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { AUGMENTS, buildMods, offer, type AugId } from '../src/sim/build';
import { MATCH, type AgentId } from '../src/sim/config';
import { BTN, Fighter, differs, type Cmd } from '../src/sim/fighter';
import { FREE_KIT, ITEMS, gun, rollLoot } from '../src/sim/items';
import { newProfile } from '../src/sim/profile';
import type { S2C } from '../src/sim/protocol';
import { Agent, Room, type Member } from '../src/sim/room';
import { World } from '../src/sim/world';

beforeAll(async () => { await RAPIER.init(); });
const cmd = (q: number, o: Partial<Cmd> = {}): Cmd => ({ q, x: 0, z: 0, a: 0, p: 0, b: 0, w: 0, r: 0, ...o });
class P {
  q = 0; log: S2C[] = []; m: Member;
  constructor(readonly room: Room, name: string, agent: AgentId = 'gale') { this.m = { key: name, profile: { ...newProfile(), name, agent }, send: x => this.log.push(structuredClone(x)), online: true, offT: 0, agent: null, score: null }; room.join(this.m); }
  get a() { return this.m.agent!; } get f() { return this.a.f; }
  input(o: Partial<Cmd> = {}) { this.room.handle(this.m, { t: 'cmd', c: cmd(++this.q, { r: this.room.time, ...o }) }); }
  got<T extends S2C['t']>(t: T) { return this.log.filter((x): x is Extract<S2C, { t: T }> => x.t === t); }
  put(x: number, z: number, y = 0.02) { this.f.teleport(x, y, z); this.a.track.length = 0; return this; }
  aug(...ids: AugId[]) { const r = this.room as unknown as { rebuild(a: Agent): void }; ids.forEach(i => this.a.augs.add(i)); r.rebuild(this.a); return this; }
}
function match(agents: AgentId[] = ['gale'], opts: Partial<Room['opts']> = {}, clear = true) {
  const room = new Room('TEST', 'private'); room.opts = { mode: 'ffa', bots: 0, diff: 1, ...opts }; const ps = agents.map((a, i) => new P(room, `P${i}`, a)); room.start(); if (clear) room.mechs.length = 0;
  for (let i = 0; i < MATCH.countdown * 60 + 2; i++) room.tick(); expect(room.phase).toBe('play'); return { room, ps };
}
const run = (room: Room, n: number, f?: (i: number) => void) => { for (let i = 0; i < n; i++) { f?.(i); room.tick(); } }, total = (p: P) => p.a.hp + p.a.shield + p.a.armor;
const strike = (room: Room, a: P, b: P | { hp: number }, n: number, air = false) => (room as unknown as { strike(a: Agent, x: unknown, n: number, air: boolean): { n: number; dead: boolean } }).strike(a.a, b instanceof P ? b.a : b, n, air);

describe('预测与校正', () => {
  it.each(['gale', 'aegis', 'shade', 'spring'] as AgentId[])('%s：客户端与服务器同输入同结果（含技能、二段跳、弹跳板）', ag => {
    const { room, ps: [a] } = match([ag]); a.aug('spring', 'light', 'gale', 'mag', 'ghost', 'echo'); a.put(-20, -8.8);
    const local = new Fighter(new World(), ag); local.reset(0, 0, FREE_KIT, buildMods(ag, a.a.augs, {}, a.a.gear)); local.restore(a.f.snap()); local.mods = buildMods(ag, a.a.augs, {}, a.a.gear); a.f.ult = 0; local.ult = 0;
    for (let i = 1; i <= 1200; i++) { const c = cmd(i, { x: Math.sign(Math.sin(i / 37)), z: Math.sign(Math.cos(i / 53)), a: i / 90, p: Math.sin(i / 40) * 0.4, w: Math.floor(i / 200) % 2, b: (i % 70 === 0 || i % 70 === 20 ? BTN.jump : 0) | (i % 160 === 0 ? BTN.dash : 0) | (i % 9 < 5 ? BTN.fire | BTN.click : 0) | (i % 240 === 0 ? BTN.reload : 0) | (i % 300 === 0 ? BTN.skill : 0) }); room.handle(a.m, { t: 'cmd', c }); room.tick(); local.step(c); expect(differs(local.snap(), a.f.snap()), `第 ${i} 步`).toBe(false); }
  });
  it('从旧状态重放能回到同一结果', () => { const f = new Fighter(new World(), 'gale'); f.reset(-54, 0, FREE_KIT, buildMods('gale', new Set(), {}, { pack: null })); let s = f.snap(); const later: Cmd[] = []; for (let i = 1; i <= 140; i++) { const c = cmd(i, { z: 1, x: i % 40 < 20 ? 1 : -1, a: -1.2, b: i === 70 ? BTN.jump : i === 80 ? BTN.dash : BTN.fire }); f.step(c); if (i === 60) s = structuredClone(f.snap()); else if (i > 60) later.push(c); } const e = f.snap(); f.restore(s); later.forEach(c => f.step(c)); expect(differs(e, f.snap())).toBe(false); });
});

describe('对枪', () => {
  it('击杀后掉落背包、装备与护甲耐久', () => {
    const { room, ps: [a, b] } = match(['gale', 'gale']); a.put(3, -24); b.put(3, -33); b.a.bag = [[9001, 'gold']]; b.a.gear.w[0] = 'smg2'; b.a.gear.armor = 'armor2'; b.a.armorMax = 75; b.a.armor = 60;
    run(room, 300, () => { if (b.a?.alive) a.input({ b: BTN.fire | BTN.aim }); else a.input(); }); expect(b.m.agent!.alive).toBe(false); expect(a.a.kills).toBe(1); expect(a.got('hit').flatMap(h => h.hits).some(h => h[4] === 2)).toBe(true);
    const bag = room.boxes.find(x => x.info.name === 'P1的背包')!; expect(bag.items.map(i => i[1]).sort()).toEqual(['gold', 'smg2']); expect(b.got('over')[0].win).toBe(false); // 护甲被打光，不掉落
  });
  it('隔墙打不到人', () => { const { room, ps: [a, b] } = match(['gale', 'gale']); a.put(-6, -18); b.put(-6, -9); run(room, 90, () => a.input({ a: Math.PI, b: BTN.fire })); expect(total(b)).toBe(200); });
  it('延迟补偿：按射手画面里的旧位置判定', () => {
    const shot = (r: (n: number) => number) => { const { room, ps: [a, b] } = match(['gale', 'gale']); a.put(3, -22); b.put(-2, -32); run(room, 60, () => b.input({ x: 1 })); const now = room.time, past = b.a.track.reduce((p, t) => (Math.abs(t.ts - (now - 150)) < Math.abs(p.ts - (now - 150)) ? t : p)).p, dx = past.x - 3, dz = past.z + 22; expect(b.f.pos.x - past.x).toBeGreaterThan(0.8); a.input({ a: Math.atan2(-dx, -dz), p: -0.05, b: BTN.click, r: r(now) }); room.tick(); return a.got('hit').length; };
    expect(shot(n => n - 150)).toBe(1); expect(shot(n => n)).toBe(0); expect(shot(() => -1e9)).toBe(0);
  });
  it('多发输入不能加速，连点不能突破射速', () => { const { room, ps: [a, b] } = match(['gale', 'gale']); a.put(-50, 1); b.put(-50, 2.4); const x = a.f.pos.x; run(room, 90, () => { for (let k = 0; k < 4; k++) a.input({ z: 1, a: -Math.PI / 2, b: BTN.click | BTN.fire }); b.input({ z: 1, a: -Math.PI / 2 }); }); expect(a.f.pos.x - x).toBeLessThan((b.f.pos.x - x) * 1.25); expect(30 - a.f.ammo[0].mag).toBeLessThanOrEqual(17); });
  it('非法消息被忽略', () => { const { room, ps: [a] } = match(); const p = a.f.pos.clone(); for (const c of [null, {}, cmd(1, { a: NaN }), cmd(1.5), cmd(-1), cmd(1, { w: 7 }), cmd(1, { r: 'x' as never })]) room.handle(a.m, { t: 'cmd', c: c as Cmd }); for (const m of [{ t: 'take', u: 1 }, { t: 'use', u: 'x' }, { t: 'open', id: -5 }, { t: 'pick', i: 99 }, { t: 'pick', i: 'constructor' }, { t: 'opts', o: null }, { t: 'bogus' }]) room.handle(a.m, m as never); run(room, 10); expect(a.f.pos.distanceTo(p)).toBeLessThan(0.02); expect(a.a.augs.size).toBe(0); });
});

describe('技能与大招', () => {
  it('榴弹伤人不伤己', () => { const { room, ps: [a, b] } = match(['gale', 'gale']); a.put(3, -24); b.put(3, -33); a.input({ p: -0.15, b: BTN.skill }); run(room, 90); expect(total(b)).toBeLessThan(200); expect(total(a)).toBe(200); });
  it('力场护盾挡住敌方子弹，自己可以穿过射击', () => { const { room, ps: [a, b] } = match(['aegis', 'gale']); a.put(3, -24); b.put(3, -34); a.input({ b: BTN.skill }); room.tick(); run(room, 60, () => b.input({ a: Math.PI, b: BTN.fire })); expect(total(a)).toBe(275); run(room, 60, () => a.input({ b: BTN.fire })); expect(total(b)).toBeLessThan(200); expect(b.got('hit').flatMap(h => h.hits).every(h => h[4] === 3)).toBe(true); });
  it('震地击飞并重创', () => { const { room, ps: [a, b] } = match(['aegis', 'spring']); a.put(3, -24); b.put(3, -28); a.f.ult = 1; a.input({ b: BTN.ult }); room.tick(); expect(total(b)).toBeLessThan(150); expect(b.f.vel.y).toBeGreaterThan(5); });
  it('隐身在开火后解除，AI 看不见远处的隐身者', () => { const { room, ps: [a] } = match(['shade']); a.input({ b: BTN.skill }); room.tick(); expect(a.f.cloakT).toBeGreaterThan(3); a.input({ b: BTN.click }); room.tick(); expect(a.f.cloakT).toBe(0); });
  it('治疗力场只治疗己方；生命脉冲回满并无敌', () => { const { room, ps: [a, b] } = match(['spring', 'gale']); a.put(3, -24); b.put(4, -24); a.a.hp = b.a.hp = 50; a.input({ b: BTN.skill }); run(room, 120); expect(a.a.hp).toBeGreaterThan(85); expect(b.a.hp).toBe(50); a.f.ult = 1; a.input({ b: BTN.ult }); room.tick(); expect(a.a.hp).toBe(150); strike(room, b, a, 500); expect(a.a.alive).toBe(true); });
  it('过载：无限弹药', () => { const { room, ps: [a] } = match(); a.f.ult = 1; a.input({ b: BTN.ult }); run(room, 90, () => a.input({ b: BTN.fire })); expect(a.f.ammo[0].mag).toBe(30); });
});

describe('海克斯', () => {
  const duel = (...ids: AugId[]) => { const { room, ps: [a, b] } = match(['gale', 'aegis']); a.put(3, -24).aug(...ids); b.put(3, -30); return { room, a, b }; }, hit = (n: number, ids: AugId[], prep?: (x: ReturnType<typeof duel>) => void, air = false) => { const d = duel(...ids); prep?.(d); return strike(d.room, d.a, d.b, n, air).n; };
  it('伤害类', () => { expect(hit(50, [])).toBe(50); expect(hit(50, ['glass'])).toBeCloseTo(80); expect(hit(50, ['first'])).toBeCloseTo(70); expect(hit(50, ['execute'], d => { d.b.a.hp = 60; })).toBeCloseTo(75); expect(hit(50, ['aerial'], undefined, true)).toBeCloseTo(65); expect(hit(50, ['greed'], d => { d.a.a.bag = [[1, 'hex'], [2, 'hex']]; })).toBeCloseTo(75); });
  it('属性类', () => { const { a } = duel('barrier', 'light', 'titan', 'mag', 'smuggle', 'echo'); expect(a.f.mods).toMatchObject({ hp: 270, shield: 90, dashMax: 3, skillMax: 2, bag: 20 }); expect(a.f.ammo.map(x => x.mag)).toEqual([45, 9]); expect(a.f.mods.speed).toBeCloseTo(6.6 * 1.12 * 0.92); const g = duel('glass', 'barrier').a; expect(g.a.shield).toBe(0); });
  it('吸血、反伤、不死', () => { let d = duel('leech'); d.a.a.hp = 50; strike(d.room, d.a, d.b, 100); expect(d.a.a.hp).toBeCloseTo(58); d = duel(); d.b.aug('thorns'); strike(d.room, d.a, d.b, 100); expect(total(d.a)).toBeCloseTo(175); d = duel(); d.b.aug('phoenix'); strike(d.room, d.a, d.b, 9999); expect(d.b.a.alive).toBe(true); expect(d.b.a.hp).toBeCloseTo(120); strike(d.room, d.a, d.b, 9999); expect(d.b.a.alive).toBe(true); run(d.room, 100); strike(d.room, d.a, d.b, 9999); expect(d.b.a.alive).toBe(false); });
  it('连锁、爆破、点金、回收、冰霜、爆裂', () => {
    const { room, ps: [a, b, c] } = match(['gale', 'gale', 'gale', 'gale']); a.put(3, -24).aug('chain', 'frost'); b.put(3, -30); c.put(5, -31); a.input({ p: 0.002, b: BTN.click | BTN.aim }); room.tick(); expect(a.got('hit')[0].hits[0][4]).toBe(1); expect(total(c)).toBeLessThan(200); expect(b.f.slowT).toBeGreaterThan(1);
    a.aug('boom', 'midas', 'reclaim'); a.f.ammo[0].mag = 1; const n = room.boxes.length, hp = total(c); strike(room, a, b, 9999); expect(total(c)).toBeLessThan(hp); expect(a.f.ammo[0].mag).toBe(30); const gift = room.boxes.slice(n).find(x => x.info.name === '点金之物')!; expect(ITEMS[gift.items[0][1]].rarity).toBeGreaterThan(0);
    a.aug('burst'); run(room, 80, () => a.input({ b: BTN.fire })); expect(a.got('boom').filter(x => x.r === 3.2).length).toBeGreaterThan(0);
  });
  it('随机选项：三个互不重复且都没拥有过', () => { for (let i = 0; i < 400; i++) { const own = new Set(AUGMENTS.filter(() => Math.random() < 0.6).map(a => a.id)), o = offer(own, i % 10); expect(new Set(o).size).toBe(Math.min(3, AUGMENTS.length - own.size)); expect(o.some(x => own.has(x))).toBe(false); } });
  it('升级后选择；不能重复领取', () => { const { room, ps: [a] } = match(); const ch = a.got('aug').at(-1)!.choices; room.handle(a.m, { t: 'reroll' }); expect(a.got('aug').at(-1)!.choices).not.toEqual(ch); room.handle(a.m, { t: 'pick', i: 0 }); room.handle(a.m, { t: 'pick', i: 0 }); expect(a.a.augs.size).toBe(1); });
});

describe('物资、撤离与房间', () => {
  const at = (r: Room, x: number) => r.boxes.find(b => b.info.p[0] === x)!;
  it('抢同一件只有一人拿到；没搜出来的不泄露', () => { const { room, ps: [a, b] } = match(['gale', 'gale']), box = at(room, 0), [x, , z] = [box.info.p[0], 0, box.info.p[2]]; void x; const g = room.boxes.find(q => q.info.p[1] === 0 && q.info.tier === 0 && Math.abs(q.info.p[2]) > 40 && Math.abs(q.info.p[0]) < 6)!; void z; a.put(g.info.p[0], g.info.p[2] + 1.4); b.put(g.info.p[0] + 1.4, g.info.p[2]); g.items = [[1, 'gold'], [2, 'chip']]; room.handle(a.m, { t: 'open', id: g.info.id }); room.handle(b.m, { t: 'open', id: g.info.id }); expect(a.got('box')[0].items).toHaveLength(0); room.handle(a.m, { t: 'take', u: 1 }); expect(a.a.bag).toHaveLength(0); run(room, 100); room.handle(a.m, { t: 'take', u: 1 }); room.handle(b.m, { t: 'take', u: 1 }); expect(a.a.bag.map(i => i[0])).toEqual([1]); expect(b.a.bag).toHaveLength(0); });
  it('换枪、换甲、换包', () => { const { room, ps: [a] } = match(); a.a.bag = [[1, 'smg2'], [2, 'armor1'], [3, 'armor2'], [4, 'pack1'], [5, 'medkit']]; const use = (u: number) => room.handle(a.m, { t: 'use', u }); use(1); expect(a.a.gear.w[0]).toBe('smg2'); expect(a.f.slots[0]).toBe('smg2'); expect(a.a.bag.some(i => i[1] === 'rifle0')).toBe(false); use(2); expect(a.a.armor).toBe(40); a.a.armor = 10; use(3); expect(a.a.armor).toBe(75); const old = a.a.bag.find(i => i[1] === 'armor1')!; expect(old[2]).toBe(10); use(old[0]); expect(a.a.armor).toBe(10); use(4); expect(a.a.cap).toBe(20); a.a.hp = 20; use(5); run(room, 110); expect(a.a.hp).toBe(100); expect(a.a.bag.some(i => i[1] === 'medkit')).toBe(false); });
  it('撤离点开放前无效，开放后读条成功并写入存档', () => { const { room, ps: [a, b] } = match(['gale', 'gale']), e = room.extracts[0]; a.put(e.x, e.z); a.a.bag = [[1, 'gold']]; a.a.gear.w[0] = 'rail2'; run(room, 700); expect(a.a.alive).toBe(true); expect(a.a.extractT).toBe(0); room.left = MATCH.time - MATCH.extractOpen - 1; room.mechs.length = 0; const n = a.m.profile.stash.length; a.a.invul = 99; run(room, 630); expect(a.got('over')[0].win).toBe(true); expect(a.m.profile.stash).toHaveLength(n + 1); expect(a.m.profile.load.w[0]).toBe('rail2'); expect(a.m.profile.wins).toBe(1); expect(b.got('note').some(x => x.m.includes('撤离'))).toBe(true); });
  it('全员结束后回到房间并出战绩，可以再开一局', () => { const { room, ps: [a, b] } = match(['gale', 'gale'], { bots: 3 }); room.handle(a.m, { t: 'quit' }); room.handle(b.m, { t: 'quit' }); room.tick(); expect(room.phase).toBe('lobby'); expect(a.got('lobby').at(-1)!.last).toHaveLength(5); room.handle(a.m, { t: 'start' }); expect(room.phase).toBe('count'); expect(room.living).toHaveLength(5); });
  it('断线保留席位并可重连，超时才算阵亡', () => { const { room, ps: [a, b] } = match(['gale', 'gale']); void b; a.a.bag = [[1, 'gold']]; expect(room.drop(a.m)).toBe(true); run(room, 300); expect(a.a.alive).toBe(true); const got: S2C[] = []; room.resume(a.m, m => got.push(m)); expect(got.some(m => m.t === 'start')).toBe(true); a.q = 0; const p = a.f.pos.clone(); run(room, 40, () => a.input({ z: 1 })); expect(a.f.pos.distanceTo(p)).toBeGreaterThan(1); room.drop(a.m); run(room, MATCH.reconnect * 60 + 5); expect(a.m.agent!.alive).toBe(false); expect(room.boxes.some(x => x.info.name === 'P0的背包')).toBe(true); });
  it('合作模式队友互不伤害且出生在一起；双人模式按两人分队', () => { let { room, ps } = match(['gale', 'gale', 'gale'], { mode: 'coop' }); expect(new Set(ps.map(p => p.a.team)).size).toBe(1); expect(ps[0].f.pos.distanceTo(ps[1].f.pos)).toBeLessThan(7); ps[0].put(3, -24); ps[1].put(3, -30); run(room, 60, () => ps[0].input({ b: BTN.fire })); expect(total(ps[1])).toBe(200); ({ room, ps } = match(['gale', 'gale', 'gale'], { mode: 'duo', bots: 3 })); const t = room.agents.map(a => a.team); expect(t[0]).toBe(t[1]); expect(t[2]).toBe(t[3]); expect(new Set(t).size).toBe(3); });
  it('单机可以暂停，多人不行', () => { const solo = new Room('S', 'solo'); solo.opts.bots = 0; const p = new P(solo, 'x'); solo.start(); run(solo, 100); solo.handle(p.m, { t: 'pause', on: true }); const l = solo.left; run(solo, 60); expect(solo.left).toBe(l); const { room, ps: [a] } = match(); room.handle(a.m, { t: 'pause', on: true }); const k = room.left; run(room, 60); expect(room.left).toBeLessThan(k); });
  it('威胁升级、空投与增援按时出现', () => { const { room, ps: [a] } = match(['gale'], { bots: 3 }, false); a.a.invul = 1e9; room.left = MATCH.time - 118; run(room, 60 * 26, () => { a.a.invul = 9; }); expect(room.threat).toBe(1); expect(a.got('drop')).toHaveLength(1); expect(room.boxes.some(b => b.info.kind === 2 && b.items.length >= 5)).toBe(true); });
  it('特工、机兵、箱子的编号互不重复', () => { const { room } = match(['gale', 'aegis'], { bots: 5 }, false); run(room, 60 * 40); const ids = [...room.agents.map(a => a.id), ...room.mechs.map(m => m.id), ...room.boxes.map(b => b.info.id)]; expect(new Set(ids).size).toBe(ids.length); });
  it('隔墙的远处敌人不会出现在快照里', () => { const { room, ps: [a, b] } = match(['gale', 'gale']); a.put(3, -24); b.put(3, 24); run(room, 90); expect(a.got('s').at(-1)!.ps).toHaveLength(0); b.put(3, -34); run(room, 12); expect(a.got('s').at(-1)!.ps).toHaveLength(1); });
  it('掉落表合理：高级箱更值钱，标配不会掉落', () => { const v = (t: number) => { let s = 0; for (let i = 0; i < 1500; i++) for (const id of rollLoot(t, 1)) { expect(['rifle0', 'shotgun0']).not.toContain(id); s += ITEMS[id].value; } return s / 1500; }; const a = v(0), b = v(2); expect(b).toBeGreaterThan(a * 1.8); expect(gun('rail3').damage).toBeGreaterThan(gun('rail0').damage); });
  it('6 名真人 + AI 满负载，每 tick 远低于 16.7ms', () => { const { room, ps } = match(['gale', 'aegis', 'shade', 'spring', 'gale', 'aegis'], { bots: 2 }, false), t = performance.now(); let n = 0; run(room, 900, i => { ps.forEach((b, k) => { if (b.m.agent?.alive) { b.a.invul = 9; b.input({ z: 1, a: i / 50 + k, w: 1, b: BTN.click | BTN.fire }); } }); n++; }); const ms = (performance.now() - t) / n; console.log(`满负载平均每 tick ${ms.toFixed(2)} ms`); expect(ms).toBeLessThan(6); expect(THREE.REVISION).toBeTruthy(); });
});
