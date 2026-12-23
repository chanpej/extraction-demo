/** 无画面联机测试：真实的服务器房间 + 真实的客户端预测，中间隔着模拟的延迟与抖动。
 *  npm run netplay -- parry|duel|raid [次数|模式] [raw]
 *  parry 弹反成功率  duel 两名真人对打  raid 六名真人完整对局（含断线重连、中途退出、连续两局）
 *  join 房间号 [角色] [延迟毫秒]：以脚本玩家的身份加入正在运行的开发服务器，陪人对打 */
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { WebSocket } from 'ws';
import { InputBuffer, Predictor } from '../src/client/predict';
import { buildMods, type Gear } from '../src/sim/build';
import { HERO_IDS, HEROES, MATCH, PARRY, SWINGS, type HeroId, type Mode } from '../src/sim/config';
import { BTN, Fighter, STEP, inSwing } from '../src/sim/fighter';
import { Monster } from '../src/sim/monster';
import type { P2 } from '../src/sim/nav';
import { newProfile } from '../src/sim/profile';
import { FLAG, type AgentInfo, type C2S, type S2C } from '../src/sim/protocol';
import { Room, type Agent, type Member } from '../src/sim/room';
import { World } from '../src/sim/world';
await RAPIER.init();

const MS = STEP * 1000, world = new World(); let clock = 0;
const gauss = (m: number, s: number) => m + s * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(6.283 * Math.random());
/** 单向线路：保证顺序（同 TCP），偶尔卡顿一下 */
class Wire<T> { private q: { at: number; s: string }[] = []; private last = 0; bytes = 0; constructor(private ms: number, private jitter: number) {} put(m: T) { const s = JSON.stringify(m), at = Math.max(this.last, clock + this.ms + Math.random() * this.jitter + (this.jitter && Math.random() < 0.002 ? 120 : 0)); this.last = at; this.bytes += s.length; this.q.push({ at, s }); } take(): T[] { const out: T[] = []; while (this.q.length && this.q[0].at <= clock) out.push(JSON.parse(this.q.shift()!.s)); return out; } }
interface Seen { id: number; x: number; y: number; z: number; yaw: number; fl: number; mon: boolean; kind: number }

class Client {
  down: Wire<S2C>; up: Wire<C2S>; m: Member; f: Fighter | null = null; pre: Predictor | null = null; taps = new InputBuffer(); id = 0; team = 0; gear: Gear = { c: [null, null], armor: null, pack: null, r: null }; own: never[] = []; tal = {}; ml = 0; playing = false; log: Record<string, number> = {}; snaps: { ts: number; u: Map<number, Seen> }[] = []; agents = new Map<number, AgentInfo>(); yaw = 0; pitch = 0; overs: string[] = []; starts = 0; path: P2[] = []; think = 0; alt = false; flags = new Map<number, number>(); on: (m: S2C) => void = () => {}; err: string[] = []; ext: P2[] = []; left = MATCH.time; click = 0; steps = 0; bad = 0; meet: P2 | null = null;
  constructor(readonly name: string, hero: HeroId, rtt: number, jitter = 0) { this.down = new Wire(rtt / 2, jitter); this.up = new Wire(rtt / 2, jitter); this.m = { key: name, profile: { ...newProfile(), name, hero }, online: true, offT: 0, agent: null, score: null, send: x => this.down.put(x) }; }
  add(k: string, n = 1) { this.log[k] = (this.log[k] ?? 0) + n; }
  get hero() { return this.m.profile.hero; }
  private remod() { if (this.f) this.f.mods = buildMods(this.hero, new Set(this.own), this.tal, this.gear, this.lv, this.ml); }
  lv = 1;
  get agent() { return this.m.agent as Agent; }
  receive() {
    for (const m of this.down.take()) { this.on(m);
      if (m.t === 'start') { this.f?.dispose(); this.f = new Fighter(world, m.hero); this.f.reset(m.x, m.z, this.f.mods); this.pre = new Predictor(this.f, m.q, () => clock); this.id = m.id; this.tal = m.tal; this.ml = m.ml; this.yaw = this.f.yaw; this.snaps = []; this.agents = new Map(m.agents.map(a => [a.id, a])); this.ext = m.ext; this.playing = false; this.starts++; this.path = []; }
      else if (m.t === 'go') this.playing = true; else if (m.t === 'agentAdd') this.agents.set(m.a.id, m.a); else if (m.t === 'inv') { this.gear = m.gear; this.remod(); } else if (m.t === 'aug') { if (m.pending) this.up.put({ t: 'pick', i: 0 }); this.own = m.own as never[]; this.lv = m.lv; this.remod(); }
      else if (m.t === 'over') { this.playing = false; this.overs.push(m.reason); } else if (m.t === 'hit') { for (const h of m.hits) { this.add('服务器判定命中'); if (h[4] === 3) this.add('被格挡'); if (h[4] === 2) this.add('击杀'); } } else if (m.t === 'hurt') this.add(['挨打', '格挡', '弹反'][m.b]);
      else if (m.t === 's' && this.pre) { this.pre.clock(m.ts); this.left = m.left; const u = new Map<number, Seen>(); for (const p of m.ps) u.set(p[0], { id: p[0], x: p[1], y: p[2], z: p[3], yaw: p[4], fl: p[6], mon: false, kind: 0 }); for (const p of m.ms) u.set(p[0], { id: p[0], x: p[2], y: 0, z: p[3], yaw: p[4], fl: p[6], mon: true, kind: p[1] }); this.snaps.push({ ts: m.ts, u }); if (this.snaps.length > 40) this.snaps.shift(); if (m.me && this.playing) { const h = this.pre.hist.find(x => x.c.q === m.ack), d = this.pre.reconcile(m.me.f, m.ack); if (d && d.length() > 0.15 && process.env.DBG === this.name) console.log((clock / 1000).toFixed(2), d.length().toFixed(2), 'ack', m.ack, 'q', this.pre.q, h ? [...m.me.f.p.map((v, i) => 'p' + i + ':' + (v - h.s.p[i]).toFixed(2)), ...m.me.f.n.map((v, i) => (Math.abs(v - h.s.n[i]) > 0.03 ? i + ':' + v.toFixed(2) + '/' + h.s.n[i].toFixed(2) : '')).filter(Boolean)].join(' ') : '无记录'); if (d && d.length() > 0.15) this.add('可见拉扯'); } }
    }
  }
  /** 与正式客户端一样，按落后 100 毫秒的时刻插值 */
  sample(id: number): Seen | null { const t = this.pre!.view; for (let i = this.snaps.length - 1; i > 0; i--) { const a = this.snaps[i - 1], b = this.snaps[i]; if (a.ts <= t) { const p = a.u.get(id), q = b.u.get(id); if (!p || !q) return q ?? null; const k = Math.min(1, (t - a.ts) / (b.ts - a.ts)); return { ...q, x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, z: p.z + (q.z - p.z) * k }; } } return this.snaps.at(-1)?.u.get(id) ?? null; }
  units() { return [...(this.snaps.at(-1)?.u.keys() ?? [])].map(id => this.sample(id)!).filter(Boolean); }
  look(t: { x: number; y: number; z: number }, err = 0) { const p = this.f!.pos; this.yaw = Math.atan2(-(t.x - p.x), -(t.z - p.z)) + err; this.pitch = Math.atan2(t.y + 1.1 - p.y - 1.62, Math.hypot(t.x - p.x, t.z - p.z)); }
  step(x: number, z: number, hold = 0) {
    if (!this.playing || !this.pre || !this.f) return null; const c = { q: ++this.pre.q, x, z, a: this.yaw, p: this.pitch, b: this.taps.take(this.f) | hold | (this.alt ? BTN.alt : 0), r: this.pre.view }, r = this.pre.step(c); this.up.put({ t: 'cmd', c }); this.steps++; if (r.swing >= 0 || r.cast) this.taps.used(BTN.fire); if (r.swing >= 0) this.add('挥击'); if (r.shift) this.taps.used(BTN.shift); if (r.skill) this.taps.used(BTN.skill); if (r.ult) this.taps.used(BTN.ult); if (r.jumped) this.taps.used(BTN.jump);
    if (r.strike >= 0) { const s = SWINGS[this.hero as 'warden' | 'rivet'][r.strike], eye = this.f.eye(); for (const u of this.units()) if (!(u.fl & (u.mon ? 0 : FLAG.ally)) && inSwing(eye, this.f.yaw, this.f.pitch, new THREE.Vector3(u.x, u.y, u.z), 1, s.reach * this.f.mods.reach, s.arc) && world.sees(eye, new THREE.Vector3(u.x, u.y + 1.1, u.z))) this.add('本地判定命中'); } return r;
  }
  /** 简易玩家：追最近的敌人，点按攻击，偶尔格挡和位移；没有敌人就在城里乱跑，时间到了去撤离 */
  play() {
    if (!this.playing || !this.f) return; const f = this.f, foes = this.units().filter(u => !(u.mon ? false : u.fl & FLAG.ally) && Math.hypot(u.x - f.pos.x, u.z - f.pos.z) < 26).sort((a, b) => Math.hypot(a.x - f.pos.x, a.z - f.pos.z) - Math.hypot(b.x - f.pos.x, b.z - f.pos.z)), t = foes[0], melee = HEROES[this.hero].melee; let x = 0, z = 0, run = 0; this.think -= STEP;
    if (t && world.sees(f.eye(), new THREE.Vector3(t.x, t.y + 1.1, t.z))) { const d = Math.hypot(t.x - f.pos.x, t.z - f.pos.z); this.look(t, gauss(0, 0.03)); this.path = []; z = d > (melee ? 1.8 : 10) ? 1 : -0.3; x = Math.sin(clock / 700) > 0 ? 1 : -1; if ((this.click -= MS) <= 0 && d < (melee ? 3.4 : 26)) { this.click = 170 + Math.random() * 120; this.taps.press(BTN.fire); } if (Math.random() < 0.01) this.alt = !this.alt; if (Math.random() < 0.006) this.taps.press([BTN.shift, BTN.skill, BTN.ult, BTN.jump][Math.floor(Math.random() * 4)]); }
    else { this.alt = false; if (!this.path.length || this.think <= 0) { this.think = 12; const e = MATCH.time - this.left > MATCH.extractOpen + 30 ? this.ext.map(p => ({ p, d: Math.hypot(p.x - f.pos.x, p.z - f.pos.z) })).sort((a, b) => a.d - b.d)[0].p : null, g = e ?? this.meet ?? world.nav.randomNear(0, 0, 0, 70); if (g && Math.hypot(g.x - f.pos.x, g.z - f.pos.z) > 1.5) this.path = world.nav.path(f.pos, g); } while (this.path.length && Math.hypot(this.path[0].x - f.pos.x, this.path[0].z - f.pos.z) < 0.6) this.path.shift(); const n = this.path[0]; if (n) { this.look({ x: n.x, y: 0.5, z: n.z }); z = 1; run = BTN.run; } if (Math.random() < 0.004) this.taps.press(BTN.shift); if (Math.random() < 0.004) this.taps.press(BTN.jump); }
    this.step(x, z, run);
  }
}
function tick(room: Room, cs: Client[], drive: (c: Client) => void) { clock += MS; for (const c of cs) { for (const m of c.up.take()) if (c.m.online) room.handle(c.m, m); } room.tick(); for (const c of cs) { c.receive(); drive(c); } }
const quiet = (room: Room) => { room.monsters = []; for (const k of ['director', 'reinforce']) (room as unknown as Record<string, () => void>)[k] = () => {}; };
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');

/** 弹反练习：真人看到怪物抬手后，按“预判命中前若干毫秒”去格挡。sd 越大越手生 */
function parry(rtt: number, n: number, kind: 'deep' | 'brute' | 'lure', sd: number, diff: number) {
  const room = new Room('T', 'private'), c = new Client('甲', 'warden', rtt, rtt ? 12 : 0); room.opts = { mode: 'ffa', bots: 0, diff }; room.join(c.m); room.start(); quiet(room); let tries = 0, press = Infinity, release = 0, prev = 0, mon: Monster | null = null, rest = 0; const got = { p: 0, b: 0, h: 0 };
  c.on = m => { if (m.t === 'hurt') { if (m.b === 2) got.p++; else if (m.b === 1) got.b++; else got.h++; } }; let guard = 0;
  while (tries < n && guard++ < 200000) {
    const a = c.agent; if (a) { a.hp = a.f.mods.hp; a.san = 100; a.shield = 0; }
    if (c.playing && !mon) { const p = world.nav.randomNear(a.f.pos.x, a.f.pos.z, 1.8, 2.2) ?? a.f.pos; mon = new Monster(9000 + tries, kind, { x: p.x, z: p.z }, { x: p.x, z: p.z }, 0, 100, 0.01); mon.def.pounce = 0 as never; mon.def.stalk = false as never; mon.wind = [1.2, 1, 0.86][diff]; room.monsters = [mon]; mon.provoke(a.id, a.f.eye()); }
    tick(room, [c], q => { const u = mon ? q.sample(mon.id) : null; if (!u) { q.step(0, 0); return; } q.look(u); const fl = q.snaps.at(-1)!.u.get(mon!.id)?.fl ?? 0, wind = fl & 1; if (wind && !prev) { tries++; const seen = clock + mon!.def.windup * mon!.wind * 1000; press = Math.max(clock + 180, seen - gauss(115, sd)); release = press + 380; } prev = wind; q.alt = clock >= press && clock < release; q.step(0, 0); });
    if (mon && ++rest > 60 * 25) { rest = 0; mon.stunT = 0; }
  }
  room.dispose(); return { 往返延迟: rtt, 怪物: kind, 手感误差: sd, 出手: tries, 弹反: pct(got.p, tries), 普通格挡: pct(got.b, tries), 挨打: pct(got.h, tries) };
}
/** 两名真人近战对打，看双方看到的结果是否一致 */
function duel(rtt: number, secs: number) {
  const room = new Room('T', 'private'), cs = [new Client('甲', 'warden', rtt, 15), new Client('乙', 'rivet', rtt, 15)]; room.opts = { mode: 'ffa', bots: 0, diff: 1 }; cs.forEach(c => room.join(c.m)); room.start(); quiet(room); let put = false, max = 0;
  for (let i = 0; i < secs * 60; i++) { if ((room.phase as string) === 'play') { if (!put) { put = true; const p = cs[0].agent.f.pos, q = world.nav.randomNear(p.x, p.z, 4, 6)!; cs[1].agent.f.teleport(q.x, 0.05, q.z); } for (const c of cs) { const a = c.agent; a.hp = a.f.mods.hp; a.san = 100; const at = c.f?.pos; if (at && c.playing) max = Math.max(max, 0); } } tick(room, cs, c => c.play()); }
  const out = cs.map(c => ({ 往返延迟: rtt, 角色: HEROES[c.hero].name, 测得延迟: Math.round(c.agent.ping), 挥击: c.log['挥击'] ?? 0, 本地判定命中: c.log['本地判定命中'] ?? 0, 服务器判定命中: c.log['服务器判定命中'] ?? 0, 被格挡: c.log['被格挡'] ?? 0, 弹反: c.log['弹反'] ?? 0, 校正: c.pre!.corrections, 可见拉扯: c.log['可见拉扯'] ?? 0, 秒: Math.round(c.steps / 60) })); room.dispose(); return out;
}
/** 六名真人完整对局 */
function raid(mode: Mode, bots: number) {
  const room = new Room('T', 'private'), rtts = [10, 30, 50, 80, 120, 200], cs = rtts.map((r, i) => new Client(`真人${i + 1}`, HERO_IDS[i % 4], r, 10)); room.opts = { mode, bots, diff: 1 }; cs.forEach(c => room.join(c.m)); let worst = 0, sum = 0, ticks = 0, fails = 0, cut = false; const issues: string[] = [], err = console.error; console.error = (...a) => { fails++; err(...a); };
  for (let round = 0; round < 2; round++) {
    room.handle(cs[0].m, { t: 'start' }); if ((room.phase as string) === 'lobby') { issues.push(`第 ${round + 1} 局没能开始`); break; } let i = 0; const before = cs.map(c => c.overs.length);
    while ((room.phase as string) !== 'lobby' && i++ < 60 * (MATCH.time + 30)) {
      const t = performance.now(); tick(room, cs, c => { if (c.m.online) c.play(); }); const d = performance.now() - t; worst = Math.max(worst, d); sum += d; ticks++;
      if (round === 0 && i === 60 * 8) { const c = cs[2]; if (c.agent?.alive) { room.drop(c.m); cut = true; } else issues.push('没测到断线重连'); } if (cut && i === 60 * 13) { const c = cs[2]; cut = false; c.down = new Wire(25, 10); c.up = new Wire(25, 10); room.resume(c.m, x => c.down.put(x)); if (!c.m.agent?.alive) issues.push('掉线期间阵亡，没测到重连'); else console.log('断线 5 秒后重连成功'); }
      if (round === 1 && i === 60 * 15 && cs[5].m.agent) { room.leave(cs[5].m); }
      for (const a of room.living) if (!Number.isFinite(a.f.pos.x + a.f.pos.y + a.f.pos.z + a.hp + a.san)) { issues.push(`${a.name} 出现无效数值`); room.living.length = 0; }
    }
    if ((room.phase as string) !== 'lobby') issues.push('对局没有结束'); for (let k = 0; k < 60; k++) tick(room, cs, () => {}); cs.forEach((c, k) => { if (c.overs.length !== before[k] + 1 && !(round === 1 && k === 5)) issues.push(`第 ${round + 1} 局 ${c.name} 收到 ${c.overs.length - before[k]} 次结算`); }); if (round === 0) for (const c of cs) if (c.m.agent) issues.push('大厅仍残留角色');
  }
  console.error = err; const out = cs.map(c => ({ 模式: mode, 名字: c.name, 角色: HEROES[c.hero].name, 延迟: rtts[cs.indexOf(c)], 秒: Math.round(c.steps / 60), 校正每分: +((c.pre!.corrections / Math.max(1, c.steps)) * 3600).toFixed(1), 可见拉扯: c.log['可见拉扯'] ?? 0, 本地命中: c.log['本地判定命中'] ?? 0, 服务器命中: c.log['服务器判定命中'] ?? 0, 击杀: c.log['击杀'] ?? 0, '下行KB/s': +(c.down.bytes / Math.max(1, c.steps / 60) / 1024).toFixed(1), 结局: c.overs.join('；') })); room.dispose(); return { out, 每步毫秒: +(sum / ticks).toFixed(2), 最慢: +worst.toFixed(1), 报错: fails, 问题: issues };
}
/** 通过真实网络连接加入房间，陪练用 */
function join(code: string, hero: HeroId, lag: number, still: boolean) {
  const c = new Client('陪练', hero, 0), ws = new WebSocket(process.env.WS ?? 'ws://localhost:5173/ws'), inbox: { at: number; m: S2C }[] = [], tx = (m: C2S) => setTimeout(() => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }, lag / 2); clock = performance.now(); c.up.put = tx; c.down.take = () => { const out: S2C[] = []; while (inbox.length && inbox[0].at <= clock) out.push(inbox.shift()!.m); return out; };
  ws.on('open', () => { tx({ t: 'hello', token: Array.from({ length: 32 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('') }); tx({ t: 'op', op: { k: 'hero', id: hero } }); tx({ t: 'op', op: { k: 'name', name: '陪练' } }); tx({ t: 'join', code }); }); ws.on('message', d => { const m = JSON.parse(String(d)) as S2C; if (m.t === 'error') console.log('服务器提示', m.m); inbox.push({ at: performance.now() + lag / 2, m }); }); ws.on('close', () => process.exit(0));
  if (process.env.MEET) { const [x, z] = process.env.MEET.split(',').map(Number); c.meet = { x, z }; } let last = performance.now(), acc = 0, sec = 0; setInterval(() => { const now = performance.now(); acc = Math.min(acc + now - last, 200); last = now; clock = now; c.receive(); while (acc >= MS) { acc -= MS; if (still) c.step(0, 0); else c.play(); } if (now - sec > 5000) { sec = now; console.log(JSON.stringify({ ...c.log, 校正: c.pre?.corrections ?? 0, 位置: c.f?.pos.toArray().map(v => +v.toFixed(1)), 结局: c.overs })); } }, 4);
}
const what = process.argv[2] ?? 'parry', arg = process.argv.slice(3); if (arg.includes('raw')) PARRY.maxDelay = 0; // raw：关掉按玩家视角结算，用来对比
if (what === 'parry') console.table([0, 60, 120, 200].flatMap(r => [35, 70].flatMap(sd => (['deep', 'brute'] as const).map(k => parry(r, Number(arg[0]) || 60, k, sd, 1)))));
if (what === 'join') join(arg[0], (arg[1] ?? 'warden') as HeroId, Number(arg[2]) || 0, arg.includes('still')); if (what === 'duel') console.table([0, 60, 120, 200].flatMap(r => duel(r, Number(arg[0]) || 60)));
if (what === 'raid') { const r = raid((arg[0] ?? 'ffa') as Mode, Number(arg[1] ?? 6)); console.table(r.out); console.log('每步毫秒', r.每步毫秒, '最慢', r.最慢, '报错', r.报错, '问题', r.问题.length ? [...new Set(r.问题)] : '无'); }
