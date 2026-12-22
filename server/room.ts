import * as THREE from 'three';
import { ITEMS, PLAYER, PVP, RAID, WEAPONS, rollLoot } from '../src/config';
import { TIER } from '../src/lootbox';
import { BTN, Fighter, STEP, hitDamage, type Cmd } from '../src/net/fighter';
import type { BoxInfo, C2S, Item, MemberInfo, Pose, S2C, Score, V3 } from '../src/net/protocol';
import { rayBody } from '../src/robot';
import { World } from '../src/world';

interface Box { info: BoxInfo; center: THREE.Vector3; items: Item[]; revealed: number; t: number; fresh: boolean }
interface Nade { n: number; by: Member; pos: THREE.Vector3; vel: THREE.Vector3; life: number }
interface Track { ts: number; p: THREE.Vector3 }
export interface Member {
  id: number; name: string; color: number; send: (m: S2C) => void; state: MemberInfo['state']; f: Fighter | null;
  bag: Item[]; kills: number; queue: Cmd[]; credit: number; lastQ: number; ack: number; track: Track[]; open: Box | null; extractT: number; warned: number; score: Score | null;
}
const COLORS = [0x3f9bff, 0xff6a4d, 0x4fd07a, 0xffc23d, 0xc070ff, 0x3fd6d0];
const v3 = (v: THREE.Vector3): V3 => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)], r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = THREE.MathUtils.clamp;

/** 一个房间。所有伤害、物资、撤离都在这里裁定，客户端只上报输入 */
export class Room {
  readonly members: Member[] = [];
  phase: 'lobby' | 'count' | 'play' = 'lobby';
  time = 0; left = 0; boxes: Box[] = [];
  extracts: { x: number; z: number }[] = [];
  private world = new World(null); private nades: Nade[] = []; private uid = 1; private wait = 0; private ticks = 0; private nextId = 1; private last: Score[] = [];
  constructor(readonly code: string) {}

  // ---------- 房间 ----------
  join(name: string, send: (m: S2C) => void): Member | null {
    if (this.members.length >= PVP.maxPlayers) return null;
    const color = COLORS.find(c => !this.members.some(m => m.color === c))!;
    const m: Member = { id: this.nextId++, name, color, send, state: 'lobby', f: null, bag: [], kills: 0, queue: [], credit: 0, lastQ: 0, ack: 0, track: [], open: null, extractT: 0, warned: -1e9, score: null };
    this.members.push(m); send({ t: 'joined', id: m.id, code: this.code }); this.lobby();
    return m;
  }
  leave(m: Member) {
    if (m.state === 'alive') this.eliminate(m, null, '断线离场');
    this.members.splice(this.members.indexOf(m), 1); this.lobby();
  }
  dispose() { this.members.forEach(m => m.f?.player.dispose()); this.world.physics.free(); }
  private all(msg: S2C, except?: Member) { for (const m of this.members) if (m !== except) m.send(msg); }
  /** 局内消息只发给参加了这一局的人 */
  private field(msg: S2C, except?: Member) { for (const m of this.members) if (m.state !== 'lobby' && m !== except) m.send(msg); }
  private lobby() { this.all({ t: 'lobby', playing: this.phase !== 'lobby', last: this.last, members: this.members.map((m, i) => ({ id: m.id, name: m.name, color: m.color, host: i === 0, state: m.state })) }); }
  private get alive() { return this.members.filter(m => m.state === 'alive'); }

  start() {
    this.phase = 'count'; this.wait = PVP.countdown; this.left = PVP.time; this.boxes = []; this.nades = [];
    for (const l of this.world.loot) this.addBox(TIER[l.tier], l.tier, new THREE.Vector3(l.x, l.y, l.z), rollLoot(l.tier), false);
    const e = this.world.extracts, k = Math.random() < 0.5 ? [0, 3] : [1, 2];
    this.extracts = k.map(i => ({ x: e[i].x, z: e[i].z }));
    const n = this.members.length, spots = this.world.pvpSpawns.slice(0, Math.max(4, n)).sort(() => Math.random() - 0.5);
    // 两人局固定出生在地图对侧
    if (n === 2) { const pair = Math.random() < 0.5 ? [0, 1] : [2, 3]; spots.splice(0, 2, ...pair.map(i => this.world.pvpSpawns[i])); }
    this.members.forEach((m, i) => {
      const s = spots[i]; m.f?.player.dispose(); m.f = new Fighter(this.world); m.f.reset(s.x, s.z);
      Object.assign(m, { state: 'alive', bag: [], kills: 0, queue: [], credit: 0, lastQ: 0, ack: 0, track: [], open: null, extractT: 0, warned: -1e9, score: null });
      m.send({ t: 'start', x: s.x, z: s.z, boxes: this.boxes.map(b => b.info), ext: this.extracts, wait: this.wait }); this.sendBag(m);
    });
    this.lobby();
  }
  private finish() {
    this.last = this.members.flatMap(m => (m.score ? [m.score] : [])).sort((a, b) => +b.out - +a.out || b.value - a.value || b.kills - a.kills);
    this.phase = 'lobby'; this.nades = [];
    for (const m of this.members) { m.f?.player.dispose(); m.f = null; m.state = 'lobby'; m.open = null; }
    this.lobby();
  }

  // ---------- 消息 ----------
  handle(m: Member, msg: C2S) {
    if (msg.t === 'ping') { m.send({ t: 'pong', c: msg.c }); return; }
    if (msg.t === 'start') { if (this.phase === 'lobby' && this.members[0] === m) this.start(); return; }
    if (m.state !== 'alive' || this.phase !== 'play') return;
    switch (msg.t) {
      case 'cmd': this.enqueue(m, msg.c); break;
      case 'quit': this.eliminate(m, null, '放弃行动'); break;
      case 'open': this.open(m, msg.id); break;
      case 'close': m.open = null; break;
      case 'take': this.take(m, msg.u); break;
      case 'put': this.put(m, msg.u); break;
    }
  }
  private enqueue(m: Member, c: Cmd) {
    if (!c || ![c.q, c.x, c.z, c.a, c.p, c.b, c.w, c.r].every(n => typeof n === 'number' && Number.isFinite(n))) return;
    if (!Number.isInteger(c.q) || c.q <= m.lastQ || c.q > m.lastQ + 1000 || (c.w !== 0 && c.w !== 1)) return;
    m.lastQ = c.q; m.queue.push({ q: c.q, x: clamp(c.x, -1, 1), z: clamp(c.z, -1, 1), a: c.a, p: clamp(c.p, -1.54, 1.54), b: c.b & 255, w: c.w, r: c.r });
    if (m.queue.length > 30) m.queue.shift();
  }

  // ---------- 物资 ----------
  private item(id: string): Item { return [this.uid++, id]; }
  private addBox(name: string, tier: number, p: THREE.Vector3, ids: string[] | Item[], small: boolean) {
    const items = ids.map(i => (typeof i === 'string' ? this.item(i) : i)) as Item[];
    const b: Box = { info: { id: this.uid++, name, tier, p: v3(p), small, empty: !items.length }, center: p.clone().setY(p.y + (small ? 0.175 : 0.4)), items, revealed: 0, t: 0, fresh: !small };
    this.boxes.push(b); return b;
  }
  private used(m: Member) { return m.bag.reduce((s, i) => s + ITEMS[i[1]].size, 0); }
  private value(m: Member) { return m.bag.reduce((s, i) => s + ITEMS[i[1]].value, 0); }
  private sendBag(m: Member) { m.send({ t: 'bag', items: m.bag, cap: PLAYER.bag }); }
  /** 箱子内容只发给正在翻它的人 */
  private sendBox(b: Box) {
    for (const m of this.members) if (m.open === b) m.send({ t: 'box', id: b.info.id, name: b.info.name, items: b.items.slice(0, b.revealed), hidden: b.items.length - b.revealed });
    if (b.info.empty !== !b.items.length) { b.info.empty = !b.items.length; this.field({ t: 'boxSet', id: b.info.id, empty: b.info.empty }); }
  }
  private reach(m: Member, b: Box) { return m.f!.player.eye().distanceTo(b.center) < 3.5; }
  private open(m: Member, id: number) {
    const b = this.boxes.find(x => x.info.id === id); if (!b || !this.reach(m, b)) return;
    m.open = b;
    if (b.fresh) { b.fresh = false; m.f!.ammo.forEach((a, i) => { a.reserve = Math.min(WEAPONS[i].reserve, a.reserve + (i === 0 ? 20 : 4)); }); m.send({ t: 'note', m: '补充了弹药', c: '#cfe3f2' }); }
    this.sendBox(b);
  }
  private take(m: Member, u: number) {
    const b = m.open; if (!b) return;
    const i = b.items.findIndex(x => x[0] === u); if (i < 0 || i >= b.revealed) return; // 已被别人拿走或还没搜出来
    if (this.used(m) + ITEMS[b.items[i][1]].size > PLAYER.bag) { m.send({ t: 'note', m: '背包空间不足', c: '#ff8a7a' }); return; }
    m.bag.push(b.items.splice(i, 1)[0]); b.revealed--; this.sendBag(m); this.sendBox(b);
  }
  private put(m: Member, u: number) {
    const i = m.bag.findIndex(x => x[0] === u); if (i < 0) return;
    const [it] = m.bag.splice(i, 1);
    if (m.open) { m.open.items.splice(m.open.revealed++, 0, it); this.sendBox(m.open); } else this.field({ t: 'boxAdd', b: this.addBox('丢弃的物资', 0, m.f!.player.pos, [it], true).info });
    this.sendBag(m);
  }

  // ---------- 战斗 ----------
  /** 目标在射手画面时刻所处的位置（延迟补偿） */
  private rewind(m: Member, ts: number): THREE.Vector3 {
    const t = m.track; if (!t.length) return m.f!.player.pos;
    for (let i = t.length - 1; i > 0; i--) if (t[i - 1].ts <= ts) { const a = t[i - 1], b = t[i]; return a.p.clone().lerp(b.p, clamp((ts - a.ts) / (b.ts - a.ts), 0, 1)); }
    return t[0].p;
  }
  private shoot(m: Member, c: Cmd, shot: { origin: THREE.Vector3; dirs: THREE.Vector3[] }) {
    const ts = clamp(c.r, this.time - PVP.rewind, this.time), foes = this.alive.filter(x => x !== m).map(x => ({ x, p: this.rewind(x, ts) }));
    const dmg = new Map<Member, { n: number; head: boolean }>(), ends: V3[] = [], w = m.f!.wi, range = WEAPONS[w].range;
    for (const d of shot.dirs) {
      let t = this.world.ray(shot.origin, d, range)?.t ?? range, who: Member | null = null, head = false;
      for (const f of foes) { const h = rayBody(f.p, 1, shot.origin, d); if (h && h.t < t) { t = h.t; who = f.x; head = h.head; } }
      ends.push(v3(shot.origin.clone().addScaledVector(d, t)));
      if (who) { const e = dmg.get(who) ?? { n: 0, head: false }; e.n += hitDamage(w, t, head); e.head ||= head; dmg.set(who, e); }
    }
    this.field({ t: 'shot', id: m.id, w, o: v3(shot.origin), e: ends }, m);
    for (const [x, e] of dmg) this.hurt(x, m, e.n, e.head);
  }
  private hurt(x: Member, by: Member, n: number, head: boolean) {
    if (x.state !== 'alive') return;
    const p = x.f!.player; p.medT = 0; const dead = p.damage(n);
    by.send({ t: 'hit', head, kill: dead }); x.send({ t: 'hurt', p: v3(by.f!.player.pos) });
    if (dead) { by.kills++; by.f!.ammo.forEach((a, i) => { a.reserve = WEAPONS[i].reserve; }); this.eliminate(x, by, `被 ${by.name} 击倒`); }
  }
  private explode(g: Nade) {
    this.field({ t: 'boom', n: g.n, p: v3(g.pos) });
    for (const x of this.alive) {
      if (x === g.by) continue;
      const c = x.f!.player.pos.clone(); c.y += 1; const d = c.distanceTo(g.pos);
      if (d < PLAYER.grenadeRadius && this.world.sees(g.pos, c)) this.hurt(x, g.by, PLAYER.grenadeDamage * (1 - (d / PLAYER.grenadeRadius) * 0.6), false);
    }
  }
  private eliminate(m: Member, by: Member | null, reason: string) {
    const items = m.bag, pos = m.f!.player.pos.clone();
    this.settle(m, false, `${reason}，背包物资全部丢失`);
    if (items.length) this.field({ t: 'boxAdd', b: this.addBox(`${m.name}的背包`, 2, pos, items, true).info });
    this.field({ t: 'gone', id: m.id, how: 'dead', p: v3(pos), msg: by ? `${by.name} 击倒了 ${m.name}` : `${m.name} ${reason}` }, m);
    m.bag = [];
  }
  private settle(m: Member, win: boolean, reason: string) {
    m.state = win ? 'out' : 'dead'; m.open = null; m.queue = [];
    m.score = { name: m.name, color: m.color, out: win, value: win ? this.value(m) : 0, kills: m.kills };
    m.send({ t: 'over', win, reason, items: m.bag.map(i => i[1]), kills: m.kills, time: PVP.time - this.left });
    this.lobby();
  }

  // ---------- 主循环：固定 60 次/秒 ----------
  tick() {
    this.time += STEP * 1000; this.ticks++;
    if (this.phase === 'lobby') return;
    if (this.phase === 'count') { if ((this.wait -= STEP) <= 0) { this.phase = 'play'; this.field({ t: 'go' }); } return; }
    for (const m of this.alive) {
      // 每 tick 只发一步的额度，攒够可补网络抖动，但不能靠多发输入加速
      m.credit = Math.min(15, m.credit + 1);
      while (m.queue.length && m.credit >= 1 && m.state === 'alive') { m.credit--; this.run(m, m.queue.shift()!); }
      if (m.state !== 'alive') continue;
      m.track.push({ ts: this.time, p: m.f!.player.pos.clone() }); if (m.track.length > 40) m.track.shift();
      this.upkeep(m);
    }
    this.moveNades(); this.revealBoxes();
    if ((this.left -= STEP) <= 0) for (const m of this.alive) this.eliminate(m, null, '行动超时');
    if (!this.alive.length) { this.finish(); return; }
    if (this.ticks % 2 === 0) this.snapshot();
  }
  private run(m: Member, c: Cmd) {
    const f = m.f!, r = f.step(c); m.ack = c.q;
    if (r.shot) { f.player.medT = 0; this.shoot(m, c, r.shot); }
    if (r.nade) {
      const g: Nade = { n: this.uid++, by: m, pos: f.player.eye(), vel: f.player.forward().multiplyScalar(26).add(new THREE.Vector3(0, 2.5, 0)), life: 3 };
      this.nades.push(g); this.field({ t: 'nade', n: g.n, p: v3(g.pos), v: v3(g.vel) });
    }
    if (c.b & BTN.med && f.player.medT <= 0 && f.player.hp < PLAYER.hp && m.bag.some(i => i[1] === 'medkit')) f.player.medT = PLAYER.medTime;
  }
  private upkeep(m: Member) {
    const p = m.f!.player;
    if (p.medT > 0 && (p.medT -= STEP) <= 0) {
      p.medT = 0; const i = m.bag.findIndex(x => x[1] === 'medkit');
      if (i >= 0) { m.bag.splice(i, 1); p.hp = Math.min(PLAYER.hp, p.hp + PLAYER.medHeal); this.sendBag(m); }
    }
    if (m.open && !this.reach(m, m.open)) { m.open = null; m.send({ t: 'shut' }); }
    const i = this.extracts.findIndex(e => Math.hypot(e.x - p.pos.x, e.z - p.pos.z) < RAID.extractRadius);
    if (i < 0) { m.extractT = Math.max(0, m.extractT - STEP * 2); return; }
    if (this.time - m.warned > 20000) { m.warned = this.time; this.field({ t: 'note', m: `有人正在撤离点 ${'AB'[i]} 撤离！`, c: '#ff8a7a' }, m); }
    if ((m.extractT += STEP) < RAID.extractHold) return;
    const pos = p.pos.clone(); this.settle(m, true, `从撤离点 ${'AB'[i]} 安全撤离`);
    this.field({ t: 'gone', id: m.id, how: 'out', p: v3(pos), msg: `${m.name} 已撤离` }, m); m.bag = [];
  }
  private moveNades() {
    this.nades = this.nades.filter(g => {
      g.vel.y -= 12 * STEP; g.life -= STEP; const len = g.vel.length() * STEP, dir = g.vel.clone().normalize();
      let t = this.world.ray(g.pos, dir, len)?.t ?? Infinity;
      for (const x of this.alive) if (x !== g.by) { const h = rayBody(x.f!.player.pos, 1, g.pos, dir); if (h && h.t <= len) t = Math.min(t, h.t); }
      g.pos.addScaledVector(dir, t === Infinity ? len : Math.max(0, t - 0.1));
      if (t !== Infinity || g.life <= 0) { this.explode(g); return false; }
      return true;
    });
  }
  private revealBoxes() {
    for (const b of new Set(this.alive.map(m => m.open))) if (b && b.revealed < b.items.length && (b.t += STEP) > 0.45) { b.t = 0; b.revealed++; this.sendBox(b); }
  }
  private snapshot() {
    const poses = this.alive.map((m): Pose => { const p = m.f!.player; return [m.id, r3(p.pos.x), r3(p.pos.y), r3(p.pos.z), r3(p.yaw), r3(p.pitch), m.f!.wi]; });
    for (const m of this.alive) {
      const p = m.f!.player;
      m.send({ t: 's', ts: this.time, ack: m.ack, left: r3(this.left), ps: poses.filter(x => x[0] !== m.id), me: { f: m.f!.snap(), hp: r3(p.hp), sh: r3(p.shield), ar: r3(p.armor), med: r3(p.medT), ex: r3(m.extractT), k: m.kills } });
    }
  }
}
