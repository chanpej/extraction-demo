import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { AUGMENTS, GROW, MARK, NATIVE, REACT_IDS, SCHOOL_IDS, augment, buildMods, countSchools, levelPower, offer, reactOf, setText, type AugId, type School } from '../src/sim/build';
import { HERO_IDS, PLAYER, type HeroId } from '../src/sim/config';
import { BTN, Fighter, type Cmd } from '../src/sim/fighter';
import { packMarks, unpackMarks } from '../src/sim/marks';
import { Monster } from '../src/sim/monster';
import { newProfile } from '../src/sim/profile';
import type { S2C } from '../src/sim/protocol';
import { Room, type Agent, type Member } from '../src/sim/room';
import { World } from '../src/sim/world';
import { along, bearing, cluster, rim } from '../src/client/ears';

beforeAll(async () => { await RAPIER.init(); });
const cmd = (q: number, o: Partial<Cmd> = {}): Cmd => ({ q, x: 0, z: 0, a: 0, p: 0, b: 0, r: 0, ...o });
type Inner = { rebuild(a: Agent): void; strike(a: Agent, x: unknown, n: number): { n: number; dead: boolean }; gainXp(a: Agent, n: number): void; marks: { add(x: unknown, s: School, by: Agent, n?: number): void } };
function setup(heroes: HeroId[], o: { kind?: 'solo' | 'private'; mode?: 'ffa' | 'coop'; mate?: HeroId; level?: number } = {}) {
  const room = new Room('T', o.kind ?? 'private'); room.opts = { mode: o.mode ?? 'ffa', bots: 0, diff: 1 }; room.mate = o.mate ?? null; const ps = heroes.map((hero, i) => { const log: S2C[] = [], m: Member = { key: `${i}`, profile: { ...newProfile(), hero }, online: true, offT: 0, agent: null, score: null, send: x => log.push(structuredClone(x)) }; room.join(m); return { m, log, get a() { return m.agent!; }, q: 0, got<T extends S2C['t']>(t: T) { return log.filter((x): x is Extract<S2C, { t: T }> => x.t === t); } }; });
  room.start(); const R = room as unknown as Inner; room.monsters.length = 0; for (let i = 0; i < 200; i++) { room.tick(); room.monsters.length = 0; } for (const p of ps) { p.a.level = o.level ?? 99; R.rebuild(p.a); p.a.hp = p.a.f.mods.hp; } const dummy = (dx = 0, dz = -2) => { const p = ps[0].a.f.pos, m = new Monster(9000 + room.monsters.length, 'brute', { x: p.x + dx, z: p.z + dz }, { x: p.x, z: p.z }, 0, 100, 0); m.update = () => {}; room.monsters.push(m); return m; }; return { room, R, ps, dummy };
}
const give = (R: Inner, a: Agent, ...ids: AugId[]) => { ids.forEach(i => a.augs.add(i)); R.rebuild(a); };

describe('流派与印记', () => {
  it('数据完整：六种反应覆盖全部组合；每个职业三种觉醒；每个流派至少五张', () => { for (const a of SCHOOL_IDS) for (const b of SCHOOL_IDS) if (a !== b) expect(REACT_IDS).toContain(reactOf(a, b)); for (const h of HERO_IDS) { expect(AUGMENTS.filter(a => 'hero' in a && a.hero === h)).toHaveLength(3); for (const s of SCHOOL_IDS) expect(setText(s, h).filter(Boolean)).toHaveLength(3); } for (const s of SCHOOL_IDS) expect(AUGMENTS.filter(a => 'school' in a && a.school === s && !('hero' in a)).length).toBeGreaterThanOrEqual(5); expect(new Set(AUGMENTS.map(a => a.id)).size).toBe(AUGMENTS.length); });
  it('印记打包往返一致', () => { const m = { blood: { n: 5, t: 1, by: null }, fire: { n: 0, t: 0, by: null }, curse: { n: 8, t: 1, by: null }, steam: { n: 2, t: 1, by: null } }; expect(unpackMarks(packMarks(m))).toEqual({ blood: 5, fire: 0, curse: 8, steam: 2 }); });
  it('攻击叠本职业印记；集齐两张后附带该流派印记并触发反应', () => { const { R, ps: [p], dummy } = setup(['warden']), t = dummy(); R.strike(p.a, t, 10); expect(t.marks.blood.n).toBe(1); expect(p.got('react')).toHaveLength(0); give(R, p.a, 'cinder', 'kindle'); const h = t.hp; R.strike(p.a, t, 10); expect(p.got('react').at(-1)).toMatchObject({ k: 'boil', me: true, co: false }); expect(h - t.hp).toBeGreaterThan(10 + MARK.dmg.boil * 0.9); });
  it('只选一张也立刻见效：每第 3 次命中附带该印记', () => { const { R, ps: [p], dummy } = setup(['warden']), t = dummy(); give(R, p.a, 'cinder'); p.a.hits = 0; R.strike(p.a, t, 1); R.strike(p.a, t, 1); expect(p.got('react')).toHaveLength(0); R.strike(p.a, t, 1); expect(p.got('react').at(-1)).toMatchObject({ k: 'boil' }); });
  it('敌人死亡时把印记传给身边的敌人', () => { const { R, ps: [p], dummy } = setup(['warden']), t = dummy(), u = dummy(1.5), far = dummy(9); R.marks.add(t, 'blood', p.a, 3); R.strike(p.a, t, 1e6); expect(u.marks.blood.n).toBe(1); expect(far.marks.blood.n).toBe(0); });
  it('反应有间隔，之后可以再次触发', () => { const { room, R, ps: [p], dummy } = setup(['warden']), t = dummy(); give(R, p.a, 'rapid', 'cool'); for (let i = 0; i < 6; i++) R.strike(p.a, t, 1); expect(p.got('react')).toHaveLength(1); for (let i = 0; i < MARK.react * 60 + 5; i++) room.tick(); R.strike(p.a, t, 1); R.strike(p.a, t, 1); expect(p.got('react').length).toBeGreaterThan(1); });
  it('流血持续掉血并会过期；诅咒增加承受的伤害；汽蚀叠满会过压', () => { const { room, R, ps: [p], dummy } = setup(['warden']), t = dummy(); R.marks.add(t, 'blood', p.a, 5); const h = t.hp; for (let i = 0; i < 180; i++) room.tick(); expect(h - t.hp).toBeGreaterThan(30); for (let i = 0; i < 240; i++) room.tick(); expect(t.marks.blood.n).toBe(0); const n0 = R.strike(p.a, t, 100).n; t.marks.blood.n = 0; t.reactT = 9; R.marks.add(t, 'curse', p.a, 5); expect(R.strike(p.a, t, 100).n / n0).toBeCloseTo(1 + 5 * MARK.vuln); const u = dummy(2); const k = u.hp; R.marks.add(u, 'steam', p.a, 5); expect(k - u.hp).toBeGreaterThan(30); expect(u.marks.steam.n).toBe(0); });
  it('两名队友接力触发合击，伤害更高且双方都得到大招充能', () => { const { R, ps: [a, b], dummy } = setup(['warden', 'lantern'], { mode: 'coop' }), t = dummy(); a.a.f.ult = b.a.f.ult = 0; R.strike(a.a, t, 1); R.strike(b.a, t, 1); const e = b.got('react').at(-1)!; expect(e).toMatchObject({ k: 'boil', me: true, co: true }); expect(a.got('react').at(-1)!.me).toBe(true); expect(a.a.f.ult).toBeGreaterThan(0.05); });
  it('第一次选择必定是本职业的三种觉醒，之后不会出现别的职业的', () => { for (const h of HERO_IDS) { expect(offer(new Set(), 1, [], h).every(i => augment(i).hero === h)).toBe(true); const own = new Set<AugId>([AUGMENTS.find(a => 'hero' in a && a.hero === h)!.id]); for (let i = 0; i < 200; i++) { const o = offer(own, 1 + (i % 9), [], h); expect(new Set(o).size).toBe(3); expect(o.every(x => !augment(x).hero || augment(x).hero === h)).toBe(true); } } });
  it('选项会偏向已经走上的流派', () => { const own = new Set<AugId>(['w_wave', 'cinder', 'kindle']); let fire = 0, steam = 0; for (let i = 0; i < 1500; i++) for (const x of offer(own, 4, [], 'warden')) { if (augment(x).school === 'fire') fire++; if (augment(x).school === 'steam') steam++; } expect(fire / 4).toBeGreaterThan((steam / 7) * 1.15); });
});
describe('觉醒', () => {
  it('月牙血刃：第三击放出穿透血刃，打到近战够不着的人', () => { const { room, R, ps: [p], dummy } = setup(['warden']); give(R, p.a, 'w_wave'); const s = room.world.dropSites[0]; p.a.f.teleport(s.x, 0.02, s.z); const near = dummy(0, -6), far = dummy(0, -9), h = [near.hp, far.hp]; for (let i = 0; i < 150; i++) { room.handle(p.m, { t: 'cmd', c: cmd(p.a.lastQ + 1, { b: BTN.fire, r: room.time }) }); room.tick(); } expect(near.hp).toBeLessThan(h[0] - 30); expect(far.hp).toBeLessThan(h[1] - 30); });
  it('分裂虚空：命中一个，裂出的弹丸会找到另一个', () => { const { room, R, ps: [p], dummy } = setup(['binder']); give(R, p.a, 'b_split'); const s = room.world.dropSites[0]; p.a.f.teleport(s.x, 0.02, s.z); dummy(0, -7); const side = dummy(3.5, -7), h = side.hp; for (let i = 0; i < 150; i++) { room.handle(p.m, { t: 'cmd', c: cmd(p.a.lastQ + 1, { b: i < 40 ? BTN.fire : 0, r: room.time }) }); room.tick(); } expect(side.hp).toBeLessThan(h - 5); });
  it('以血还血：弹反后的下一击 2.2 倍，只生效一次', () => { const { R, ps: [p], dummy } = setup(['warden']), t = dummy(); give(R, p.a, 'w_duel'); R.strike(p.a, t, 1); t.marks.blood.n = 0; const n = R.strike(p.a, t, 100).n; t.marks.blood.n = 0; p.a.duelT = 4; expect(R.strike(p.a, t, 100).n / n).toBeCloseTo(2.2); expect(p.a.duelT).toBe(0); expect(p.got('pop').at(-1)!.m).toBe('以血还血'); });
  it('低语风暴射出五枚；全速引擎蓄力更快', () => { expect(buildMods('binder', new Set<AugId>(['b_whisper']), {}, { pack: null, c: [null, null] }).volley).toBe(5); expect(buildMods('rivet', new Set<AugId>(['r_engine']), {}, { pack: null, c: [null, null] })).toMatchObject({ charge: 2, punchCd: 0.55 }); });
});
describe('兽群', () => {
  it('幼体成群出现、不叠在一起，尸爆能连锁清场', () => {
    const { room, R, ps: [p] } = setup(['warden']); const S = R as unknown as { swarm(a: Agent, n: number, l: null): void }, s = room.world.dropSites[0]; p.a.f.teleport(s.x, 0.02, s.z); for (let i = 0; i < 20 && !room.monsters.length; i++) S.swarm(p.a, 6, null); expect(room.monsters.filter(m => m.kind === 'fry')).toHaveLength(6); for (let i = 0; i < 420; i++) { p.a.invul = 9; room.tick(); } const f = room.monsters.filter(m => m.kind === 'fry'); let close = 9; f.forEach((a, i) => f.slice(i + 1).forEach(b => (close = Math.min(close, a.pos.distanceTo(b.pos))))); expect(close).toBeGreaterThan(0.45);
    give(R, p.a, 'boom'); const n = p.a.mons; f.forEach(m => m.pos.copy(p.a.f.pos).add({ x: 1 + Math.random(), y: 0, z: -1.5 } as never)); f.forEach(m => (m.hp = Math.min(m.hp, 30))); R.strike(p.a, f[0], 500); expect(p.a.mons - n).toBeGreaterThan(3);
  });
});
describe('局内成长', () => {
  it('开局没有技能和大招，升级后解锁并通知客户端', () => { const { room, R, ps: [p] } = setup(['warden'], { level: 1 }); const a = p.a; expect(a.f.mods).toMatchObject({ skillMax: 0, ultOn: false }); a.f.skill = 0; a.f.ult = 1; room.handle(p.m, { t: 'cmd', c: cmd(a.lastQ + 1, { b: BTN.ult | BTN.skill, r: room.time }) }); room.tick(); expect(a.f.ultT).toBe(0); expect(a.f.rageT).toBe(0); const hp = a.f.mods.hp; while (a.level < GROW.ultAt) R.gainXp(a, 100); expect(a.f.mods).toMatchObject({ skillMax: 1, ultOn: true }); expect(a.f.skill).toBe(1); expect(a.f.mods.hp).toBe(hp + 3 * GROW.hp); expect(p.got('note').filter(n => n.m.includes('解锁'))).toHaveLength(2); expect(p.got('aug').at(-1)!.lv).toBe(GROW.ultAt); });
  it('等级越高伤害越高', () => { expect(levelPower(4)).toBeCloseTo(1); expect(levelPower(1)).toBeLessThan(0.8); expect(levelPower(8)).toBeGreaterThan(1.25); expect(countSchools(['leech', 'moon', 'reach'])).toMatchObject({ blood: 2, fire: 0 }); });
});
describe('搭档', () => {
  it('同队跟随、不打自己人；倒下后归队并保留契约', () => {
    const { room, ps: [p] } = setup(['warden'], { kind: 'solo', mate: 'lantern' }), mate = () => room.agents.find(a => a.leader)!; expect(mate().f.hero).toBe('lantern'); expect(mate().team).toBe(p.a.team); const go = room.world.nav.path(p.a.f.pos, { x: 0, z: 0 }).slice(0, 3).at(-1)!; p.a.f.teleport(go.x, 0.02, go.z); for (let i = 0; i < 60 * 12; i++) { p.a.san = 100; room.tick(); room.monsters.length = 0; } expect(mate().f.pos.distanceTo(p.a.f.pos)).toBeLessThan(9);
    const augs = [...mate().augs]; (room as unknown as { eliminate(a: Agent, b: null, r: string): void }).eliminate(mate(), null, ''); for (let i = 0; i < 60 * 60 && !mate()?.alive; i++) { p.a.san = 100; p.a.hp = 100; room.tick(); room.monsters.length = 0; } expect(mate().alive).toBe(true); expect([...mate().augs]).toEqual(augs); expect(p.log.some(x => x.t === 'agentAdd')).toBe(true);
  });
  it('击杀经验与附近队友分享', () => { const { R, ps: [a, b], dummy } = setup(['warden', 'lantern'], { mode: 'coop', level: 1 }), t = dummy(); b.a.f.teleport(a.a.f.pos.x + 2, 0.02, a.a.f.pos.z); const x = b.a.xp + b.a.level * 1000; R.strike(a.a, t, 1e6); expect(b.a.xp + b.a.level * 1000).toBeGreaterThan(x + 50); });
});
describe('声纹', () => {
  it('听得见的脚步给出位置；潜行和队友不产生声纹', () => {
    const { room, ps: [a, b] } = setup(['warden', 'rivet']), s = room.world.dropSites[0]; a.a.f.teleport(s.x, 0.02, s.z); b.a.f.teleport(s.x + 9, 0.02, s.z); const walk = (n: number, bits: number) => { a.log.length = 0; for (let i = 0; i < n; i++) { room.handle(b.m, { t: 'cmd', c: cmd(b.a.lastQ + 1, { x: Math.sin(i / 20), z: 1, b: bits, r: room.time }) }); room.tick(); } return a.got('ear').filter(e => e.k === 'step'); };
    const loud = walk(90, BTN.run); expect(loud.length).toBeGreaterThan(1); const e = loud[0]; expect(e.s).toBe(b.a.id); expect(Math.hypot(e.x - s.x - 9, e.z - s.z)).toBeLessThan(4); b.a.f.teleport(s.x + 9, 0.02, s.z); for (let i = 0; i < 40; i++) room.tick(); expect(walk(60, BTN.sneak)).toHaveLength(0);
  });
});
describe('声纹指向', () => {
  it('没发现你的怪物也有声纹，方位和距离准确；伪装的街灯不出声', () => {
    const { room, ps: [p] } = setup(['warden']), s = room.world.dropSites[0]; p.a.f.teleport(s.x, 0.02, s.z);
    for (const [dx, dz] of [[6, 0], [-6, 0], [0, 6], [0, -6]]) { room.monsters.length = 0; const m = new Monster(7000, 'brute', { x: s.x + dx, z: s.z + dz }, { x: s.x + dx, z: s.z + dz }, 0, 1, 1); m.stunT = 9; room.monsters.push(m); p.log.length = 0; for (let i = 0; i < 90; i++) { p.a.invul = 9; room.tick(); } const e = p.got('ear').filter(x => x.s === 7000); expect(e.length).toBeGreaterThan(0); expect(Math.hypot(e[0].x - s.x - dx, e[0].z - s.z - dz)).toBeLessThan(0.6); expect(e[0].h).toBe(0); }
    room.monsters.length = 0; const l = new Monster(7001, 'lure', { x: s.x + 10, z: s.z }, { x: s.x + 10, z: s.z }, 0, 1, 1); l.stunT = 9; room.monsters.push(l); p.log.length = 0; for (let i = 0; i < 90; i++) room.tick(); expect(l.state).toBe('patrol'); expect(p.got('ear').filter(x => x.s === 7001)).toHaveLength(0);
  });
  it('屏幕角度：前方在上、右侧在右、背后在下，转身后跟着转；同方向合成一束', () => {
    const dir = (dx: number, dz: number) => Math.atan2(dx, dz); expect(bearing(0, dir(0, -5))).toBeCloseTo(0); expect(bearing(0, dir(5, 0))).toBeCloseTo(Math.PI / 2); expect(bearing(0, dir(-5, 0))).toBeCloseTo(-Math.PI / 2); expect(Math.abs(bearing(0, dir(0, 5)))).toBeCloseTo(Math.PI); expect(bearing(-Math.PI / 2, dir(5, 0))).toBeCloseTo(0);
    const e = (a: number, m: number) => ({ s: m, k: 'step' as const, x: 0, z: 0, tx: 0, tz: 0, h: 0, a, d: 1, m, t: 0, hold: 0, v: 1, ask: 0, seen: false }), c = cluster([e(0, 9), e(0.1, 4), e(2, 7)]); expect(c.map(x => [x.e.m, x.n])).toEqual([[4, 2], [7, 1]]);
    const tan = 1.2, half = 960, w = 650, h = 320, at = (phi: number) => along(rim(phi, w, h, half, tan), w, h);
    for (let i = 0; i < 72; i++) { const phi = (i / 72) * Math.PI * 2 - Math.PI, p = at(phi); expect(Math.max(Math.abs(p.x) / w, Math.abs(p.y) / h)).toBeCloseTo(1, 3); if (Math.abs(phi) > 0.01 && Math.abs(phi) < 3.13) expect(Math.sign(p.x)).toBe(Math.sign(phi)); }
    for (const deg of [-35, -20, 0, 10, 30]) { const phi = (deg * Math.PI) / 180, p = at(phi); expect(p.ny).toBe(-1); expect(p.x).toBeCloseTo((Math.tan(phi) / tan) * half, 3); } // 和它在画面里的那一列对齐
    expect(at(Math.PI / 2)).toMatchObject({ nx: 1 }); expect(at(Math.PI / 2).y).toBeCloseTo(0); expect(at(-Math.PI / 2).nx).toBe(-1); expect(at(Math.PI).ny).toBe(1); let last = rim(0, w, h, half, tan); for (let d = 1; d < 180; d++) { const n = rim((d * Math.PI) / 180, w, h, half, tan); expect(n).toBeGreaterThan(last); last = n; } // 转身时标记连续移动
  });
});
describe('跑步', () => {
  const speed = (f: Fighter) => Math.hypot(f.vel.x, f.vel.z);
  it('起步有加速、松手会滑半步；疾跑只能向前；侧移后退更慢', () => {
    const f = new Fighter(new World(), 'warden'), run = (n: number, o: Partial<Cmd>) => { for (let i = 0; i < n; i++) f.step(cmd(i, o)); return speed(f); }; f.reset(-20, 41, f.mods); f.yaw = 0; run(30, {}); const jog = f.mods.speed, one = run(1, { z: 1 }); expect(one).toBeLessThan(jog * 0.2); expect(run(20, { z: 1 })).toBeGreaterThan(jog * 0.9); const rush = run(45, { z: 1, b: BTN.run }); expect(rush).toBeCloseTo(jog * PLAYER.runMul, 0); expect(rush).toBeLessThan(6); expect(run(3, {})).toBeGreaterThan(1.5); expect(run(40, {})).toBeLessThan(0.1); f.reset(-20, 41, f.mods); run(20, {}); expect(run(30, { z: -1, b: BTN.run })).toBeLessThan(jog * 0.75); f.reset(-20, 41, f.mods); run(20, {}); expect(run(30, { x: 1, b: BTN.run })).toBeLessThan(jog * 0.93);
  });
  it('平地直走不会莫名顿住；一直顶着墙走也穿不过去', () => {
    const w = new World(), f = new Fighter(w, 'warden'), nav = w.nav; let sd = 7, routes = 0, frames = 0, stuck = 0, wall = 0; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    while (routes < 160) { const x = rnd() * 220 - 110, z = rnd() * 220 - 110, a = rnd() * 6.283, dx = -Math.sin(a), dz = -Math.cos(a); let open = true; for (let s = 0; s <= 6 && open; s += 0.4) for (const o of [-0.9, 0, 0.9]) if (!nav.isFree(x + dx * s - dz * o, z + dz * s + dx * o)) open = false; if (!open) continue; routes++; f.reset(x, z, f.mods); for (let i = 0; i < 20; i++) f.step(cmd(i, { a })); for (let i = 0; i < 70; i++) { const px = f.pos.x, pz = f.pos.z; f.step(cmd(i, { z: 1, a })); const v = Math.hypot(f.vel.x, f.vel.z) / 60; frames++; if (v > 0.03 && Math.hypot(f.pos.x - px, f.pos.z - pz) < v * 0.8) stuck++; } }
    expect(stuck / frames).toBeLessThan(0.006);
    for (let n = 0; n < 60; n++) { const p = nav.randomNear(0, 0, 0, 100)!, a = rnd() * 6.283; if (w.physics.intersectionWithShape({ x: p.x, y: 0.95, z: p.z }, { x: 0, y: 0, z: 0, w: 1 }, new RAPIER.Ball(0.36), RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC)) continue; /* 随机点偶尔正好落在石墩里，不算穿墙 */ f.reset(p.x, p.z, f.mods); for (let i = 0; i < 200; i++) { const b = f.pos.clone().setY(f.pos.y + 0.9); f.step(cmd(i, { z: 1, a, b: BTN.run })); const c = f.pos.clone().setY(f.pos.y + 0.9); if (b.distanceTo(c) > 0.02 && !w.sees(b, c)) wall++; } } expect(wall).toBe(0);
  });
  it('职业印记与协议一致', () => { expect(new Set(HERO_IDS.map(h => NATIVE[h])).size).toBe(4); });
});
