import * as THREE from 'three';
import { AUGMENTS, augment, buildMods, offer, xpNeed, type AugId, type Gear } from './build';
import { AGENT_IDS, BOT_NAMES, MATCH, MECH_IDS, PLAYER, THREAT, type MechId } from './config';
import { BTN, Fighter, STEP, WALL, rayBody, rayWall, shotDamage, type Cmd, type Shot } from './fighter';
import { Brain } from './bot';
import { FREE_KIT, ITEMS, WEAPON_IDS, isFree, rollLoot, valueOf } from './items';
import { Mech, type MechCtx } from './mech';
import { beginRaid, endRaid, type Profile } from './profile';
import { FLAG, type AgentInfo, type BoxInfo, type C2S, type Item, type MechPose, type MemberInfo, type Pose, type RoomOpts, type S2C, type Score, type Settle, type V3, type WallInfo, type ZoneInfo } from './protocol';
import { World } from './world';

const V = THREE.Vector3, clamp = THREE.MathUtils.clamp, r3 = (n: number) => Math.round(n * 1000) / 1000, v3 = (v: THREE.Vector3): V3 => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
const TIER = ['物资箱', '高级物资箱', '核心保险箱'];
export const gunCode = (id: string) => WEAPON_IDS.indexOf(ITEMS[id].weapon!) * 4 + ITEMS[id].rarity;

export interface Box { info: BoxInfo; center: THREE.Vector3; items: Item[]; revealed: number; t: number; fresh: boolean }
interface Track { ts: number; p: THREE.Vector3 }
interface Wall { id: number; team: number; p: THREE.Vector3; yaw: number; hp: number; left: number }
interface Zone { id: number; team: number; by: Agent; p: THREE.Vector3; r: number; left: number }
interface Nade { n: number; by: Agent; p: THREE.Vector3; v: THREE.Vector3; life: number }
interface Bolt { n: number; by: Mech; p: THREE.Vector3; d: THREE.Vector3; speed: number; life: number; rocket: boolean }

/** 房间里的一个真人。连接断开时 send 换成空函数，身份仍保留以便重连 */
export interface Member { key: string; profile: Profile; send: (m: S2C) => void; online: boolean; offT: number; agent: Agent | null; score: Score | null }

export class Agent {
  hp = 0; shield = 0; armor = 0; armorMax = 0; alive = true; state: 'alive' | 'dead' | 'out' = 'alive'; sinceHit = 99; medT = 0; medMax = 1; medKind: 'med' | 'cell' = 'med'; invul = 0; phoenix = false;
  bag: Item[] = []; gear: Gear = { w: [...FREE_KIT], armor: null, pack: null }; augs = new Set<AugId>(); level = 1; xp = 0; pending = 1; choices: AugId[] = []; rerolls = 2; kills = 0; mechs = 0;
  queue: Cmd[] = []; credit = 0; lastQ = 0; ack = 0; readonly track: Track[] = []; open: Box | null = null; extractT = 0; warned = -1e9; lastFoe = 0; killer: Agent | null = null; brain: Brain | null = null;
  constructor(readonly id: number, readonly name: string, readonly team: number, readonly f: Fighter, readonly member: Member | null) {}
  get cap() { return this.f.mods.bag; }
  get value() { return valueOf(this.bag.map(i => i[1])); }
  get shieldGap() { return this.f.mods.shield - this.shield + (this.armorMax ? Math.min(PLAYER.cellArmor, this.armorMax - this.armor) : 0); }
  send(m: S2C) { this.member?.send(m); }
}

export class Room {
  readonly world = new World(); readonly members: Member[] = []; agents: Agent[] = []; mechs: Mech[] = []; boxes: Box[] = [];
  phase: 'lobby' | 'count' | 'play' = 'lobby'; opts: RoomOpts = { mode: 'ffa', bots: 9, diff: 1 }; auto = 0; paused = false;
  time = 0; left = 0; threat = 0; extracts: { x: number; z: number }[] = [];
  private walls: Wall[] = []; private zones: Zone[] = []; private nades: Nade[] = []; private bolts: Bolt[] = []; private uid = 100; private names: string[] = []; private fresh = 0; private freshLeft = 0; private wait = 0; private opened = false; private ticks = 0; private last: Score[] = []; private drops: { at: number; eta: number; x: number; z: number }[] = []; private sight = new Map<number, number>();
  constructor(readonly code: string, readonly kind: 'solo' | 'quick' | 'private', private onSave: (m: Member) => void = () => {}) {}
  dispose() { this.agents.forEach(a => a.f.dispose()); this.agents = []; this.world.physics.free(); }

  // ---------- 房间 ----------
  join(m: Member): boolean { if (this.members.length >= MATCH.maxHumans) return false; this.members.push(m); m.send({ t: 'joined', code: this.code, kind: this.kind }); this.lobby(); return true; }
  /** 主动离开：局内视为阵亡 */
  leave(m: Member) { if (m.agent?.alive) this.eliminate(m.agent, null, '离开了战场'); const i = this.members.indexOf(m); if (i >= 0) this.members.splice(i, 1); this.lobby(); }
  /** 掉线：局内保留一段时间等待重连，否则直接离开。返回是否保留了席位 */
  drop(m: Member): boolean { m.online = false; m.send = () => {}; if (m.agent?.alive) { m.offT = MATCH.reconnect; m.agent.queue = []; return true; } this.leave(m); return false; }
  resume(m: Member, send: Member['send']) { m.send = send; m.online = true; send({ t: 'joined', code: this.code, kind: this.kind }); if (m.agent?.alive) { m.agent.lastQ = m.agent.ack = 0; m.agent.queue = []; this.sendStart(m.agent); if (this.phase === 'play') send({ t: 'go' }); } else this.lobby(); }
  private lobby() {
    this.members.forEach(m => m.send({ t: 'lobby', playing: this.phase !== 'lobby', opts: this.opts, auto: Math.ceil(this.auto), last: this.last.map(s => ({ ...s, you: m.score === s })), members: this.members.map((x, i): MemberInfo => ({ name: x.profile.name, agent: x.profile.agent, level: x.profile.level, host: i === 0, you: x === m, state: x.agent?.state ?? 'lobby' })) }));
  }
  /** 基地里改了特工或装备后刷新房间列表 */
  refresh() { if (this.phase === 'lobby') this.lobby(); }
  private field(msg: S2C, except?: Agent) { for (const a of this.agents) if (a !== except) a.send(msg); }
  get extractOpen() { return MATCH.time - this.left >= MATCH.extractOpen; }
  get living() { return this.agents.filter(a => a.alive); }

  start() {
    if (this.phase !== 'lobby' || !this.members.length) return;
    this.phase = 'count'; this.wait = this.kind === 'solo' ? 1.5 : MATCH.countdown; this.left = MATCH.time; this.threat = 0; this.opened = false; this.paused = false; this.auto = 0; this.boxes = []; this.mechs = []; this.walls = []; this.zones = []; this.nades = []; this.bolts = []; this.sight.clear(); this.last = [];
    const w = this.world; for (const l of w.loot) this.addBox(TIER[l.tier], l.tier, new V(l.x, l.y, l.z), rollLoot(l.tier), 0, l.ry);
    const e = w.extracts; this.extracts = (Math.random() < 0.5 ? [0, 1, 2] : [3, 4, 5]).map(i => ({ ...e[i] }));
    this.drops = MATCH.drops.map((at, i) => { const s = w.dropSites[(i + Math.floor(Math.random() * w.dropSites.length)) % w.dropSites.length]; return { at, eta: 0, x: s.x, z: s.z }; });
    const total = Math.min(MATCH.maxAgents, this.members.length + this.opts.bots), k = Math.floor(Math.random() * w.spawns.length), step = total <= 6 ? 2 : 1, names = [...BOT_NAMES].sort(() => Math.random() - 0.5), team = (i: number, bot: boolean) => (this.opts.mode === 'duo' ? 1 + Math.floor(i / 2) : this.opts.mode === 'coop' && !bot ? 1 : 10 + i);
    // 队友出生在一起，其余人沿地图边缘均匀分布
    const spot = new Map<number, number>(), order = w.spawns.map((_, i) => i).sort((a, b) => Math.atan2(w.spawns[a].x, w.spawns[a].z) - Math.atan2(w.spawns[b].x, w.spawns[b].z)); let used = 0;
    const place = (t: number) => { let s = spot.get(t); if (s === undefined) { s = used++; spot.set(t, s); } const p = w.spawns[order[(k + s * step) % order.length]]; return w.nav.randomNear(p.x, p.z, 0, 2.5) ?? p; };
    this.agents.forEach(a => a.f.dispose()); this.agents = [];
    this.members.forEach((m, i) => {
      const load = beginRaid(m.profile); this.onSave(m); const t = team(i, false), p = place(t), f = new Fighter(w, m.profile.agent), a = new Agent(this.uid++, m.profile.name, t, f, m); m.agent = a; m.score = null;
      this.equip(a, load.w, load.armor, load.pack, load.bag, p); a.phoenix = true; this.agents.push(a);
    });
    this.names = names; for (let i = this.members.length; i < total; i++) { const t = team(i, true); this.addBot(t, place(t)); }
    this.fresh = 0; this.freshLeft = this.opts.bots * 2;
    for (const z of w.mechZones) { if (this.agents.some(a => Math.hypot(a.f.pos.x - z.p.x, a.f.pos.z - z.p.z) < 17)) continue; for (const kind of z.kinds) this.spawnMech(kind as MechId, z.p, z.r); }
    for (const a of this.agents) if (a.member) this.sendStart(a);
    this.lobby();
  }
  private addBot(team: number, p: { x: number; z: number }) {
    const f = new Fighter(this.world, AGENT_IDS[Math.floor(Math.random() * AGENT_IDS.length)]), name = this.names.shift() ?? '无名氏', a = new Agent(this.uid++, name, team, f, null), d = this.opts.diff, up = Math.random() < [0.15, 0.4, 0.8][d]; this.names.push(name);
    const g: [string, string] = up ? [WEAPON_IDS[Math.floor(Math.random() * WEAPON_IDS.length)] + d, FREE_KIT[1]] : [...FREE_KIT]; if (g[0].startsWith('shotgun')) g[1] = 'rifle0';
    this.equip(a, g, d === 0 ? null : d === 1 ? (Math.random() < 0.5 ? 'armor1' : null) : Math.random() < 0.6 ? 'armor2' : 'armor1', null, ['medkit'], p); a.phoenix = true; this.agents.push(a); a.brain = new Brain(this, a, d); this.autoPick(a); return a;
  }
  /** 有 AI 特工出局后，从远离所有人的地图边缘补充新的 */
  private reinforce() {
    if (this.freshLeft <= 0 || this.left < 200 || this.living.filter(a => a.brain).length >= this.opts.bots || (this.fresh += STEP) < 22) return; this.fresh = 0;
    const p = this.world.spawns.map(s => ({ s, d: Math.min(...this.living.map(a => Math.hypot(a.f.pos.x - s.x, a.f.pos.z - s.z))) })).sort((x, y) => y.d - x.d)[0]; if (p.d < 28) return;
    this.freshLeft--; const a = this.addBot(1000 + this.uid, p.s); this.field({ t: 'agentAdd', a: { id: a.id, name: a.name, agent: a.f.agent, team: a.team, bot: true } }); this.field({ t: 'note', m: `${a.name} 进入了战区`, c: '#cfe3f2' });
  }
  private equip(a: Agent, w: [string, string], armor: string | null, pack: string | null, bag: string[], p: { x: number; z: number }) {
    a.gear = { w: [...w], armor, pack }; a.bag = bag.map(i => this.item(i)); a.armor = a.armorMax = armor ? ITEMS[armor].power! : 0;
    const t = a.member?.profile.talents ?? {}, m = buildMods(a.f.agent, a.augs, t, a.gear); a.f.reset(p.x, p.z, a.gear.w, m, (t.ultstart ?? 0) * 0.1); a.hp = m.hp; a.shield = m.shield;
  }
  private sendStart(a: Agent) {
    a.send({ t: 'start', tal: a.member?.profile.talents ?? {}, id: a.id, agent: a.f.agent, x: a.f.pos.x, z: a.f.pos.z, solo: this.kind === 'solo', mode: this.opts.mode, wait: Math.max(0, this.wait), ext: this.extracts, boxes: this.boxes.map(b => b.info), walls: this.walls.map(w => this.wallInfo(w, a)), zones: this.zones.map(z => this.zoneInfo(z, a)),
      agents: this.agents.filter(x => x.alive || x === a).map((x): AgentInfo => ({ id: x.id, name: x.name, agent: x.f.agent, team: x.team, bot: !x.member })) });
    this.sendInv(a); this.sendAug(a); if (this.threat) a.send({ t: 'threat', n: this.threat });
  }
  private finish() {
    this.last = this.agents.map(a => { const s: Score = { name: a.name, agent: a.f.agent, bot: !a.member, out: a.state === 'out', value: a.state === 'out' ? a.value : 0, kills: a.kills }; if (a.member) a.member.score = s; return s; }).sort((a, b) => +b.out - +a.out || b.value - a.value || b.kills - a.kills);
    this.phase = 'lobby'; this.agents.forEach(a => a.f.dispose()); this.agents = []; this.mechs = []; for (const m of [...this.members]) { m.agent = null; if (!m.online) this.members.splice(this.members.indexOf(m), 1); }
    if (this.kind === 'quick') this.auto = 25; this.lobby();
  }

  // ---------- 消息 ----------
  handle(m: Member, msg: C2S) {
    const a = m.agent;
    if (msg.t === 'start') { if (this.members[0] === m) this.start(); return; }
    if (msg.t === 'opts') { if (this.members[0] === m && this.kind === 'private' && this.phase === 'lobby' && msg.o && ['ffa', 'duo', 'coop'].includes(msg.o.mode)) { this.opts = { mode: msg.o.mode, bots: clamp(Math.floor(+msg.o.bots || 0), 0, MATCH.maxAgents - 1), diff: clamp(Math.floor(+msg.o.diff || 0), 0, 2) }; this.lobby(); } return; }
    if (msg.t === 'pause') { if (this.kind === 'solo') this.paused = !!msg.on; return; }
    if (!a?.alive || this.phase !== 'play') return;
    switch (msg.t) {
      case 'cmd': this.enqueue(a, msg.c); break; case 'quit': this.eliminate(a, null, '放弃了行动'); break;
      case 'open': this.open(a, msg.id); break; case 'close': a.open = null; break; case 'take': this.take(a, msg.u); break; case 'use': this.use(a, msg.u); break; case 'drop': this.toss(a, msg.u); break;
      case 'pick': this.pick(a, msg.i); break; case 'reroll': if (a.pending > 0 && a.rerolls > 0) { a.rerolls--; a.choices = offer(a.augs, a.level, a.choices); this.sendAug(a); } break;
    }
  }
  private enqueue(a: Agent, c: Cmd) {
    if (!c || ![c.q, c.x, c.z, c.a, c.p, c.b, c.w, c.r].every(n => typeof n === 'number' && Number.isFinite(n))) return;
    if (!Number.isInteger(c.q) || c.q <= a.lastQ || c.q > a.lastQ + 1000 || (c.w !== 0 && c.w !== 1)) return;
    a.lastQ = c.q; a.queue.push({ q: c.q, x: clamp(c.x, -1, 1), z: clamp(c.z, -1, 1), a: c.a, p: clamp(c.p, -1.54, 1.54), b: c.b & 1023, w: c.w, r: c.r }); if (a.queue.length > 30) a.queue.shift();
  }

  // ---------- 海克斯与等级 ----------
  private sendAug(a: Agent) { if (a.pending > 0 && !a.choices.length) a.choices = offer(a.augs, a.level); a.send({ t: 'aug', own: [...a.augs], pending: a.pending, choices: a.choices, rerolls: a.rerolls }); }
  private gainXp(a: Agent, n: number) { a.xp += n; let up = false; while (a.xp >= xpNeed(a.level)) { a.xp -= xpNeed(a.level); a.level++; up = true; a.hp = Math.min(a.f.mods.hp, a.hp + 30); if (a.augs.size + a.pending < AUGMENTS.length) a.pending++; } if (up) { if (a.brain) this.autoPick(a); else this.sendAug(a); } }
  private autoPick(a: Agent) { while (a.pending > 0) { a.choices = offer(a.augs, a.level); this.pick(a, Math.floor(Math.random() * a.choices.length)); } }
  pick(a: Agent, i: number) { const id = Number.isInteger(i) ? a.choices[i] : undefined; if (a.pending <= 0 || !id) return; a.pending--; a.choices = []; a.augs.add(augment(id).id); this.rebuild(a); this.sendAug(a); }
  private rebuild(a: Agent) {
    const f = a.f, o = f.mods, m = buildMods(f.agent, a.augs, a.member?.profile.talents ?? {}, a.gear); f.mods = m;
    if (m.hp > o.hp) a.hp += m.hp - o.hp; a.hp = Math.min(a.hp, m.hp); if (m.shield > o.shield) a.shield += m.shield - o.shield; a.shield = Math.min(a.shield, m.shield);
    f.dashes += Math.max(0, m.dashMax - o.dashMax); f.skill += Math.max(0, m.skillMax - o.skillMax); if (m.mag !== o.mag) f.ammo.forEach((x, i) => { x.mag = Math.max(x.mag, f.magOf(i)); }); this.sendInv(a);
  }

  // ---------- 物资 ----------
  private item(id: string): Item { return [this.uid++, id]; }
  private addBox(name: string, tier: number, p: THREE.Vector3, ids: (string | Item)[], kind: 0 | 1 | 2, ry = 0) {
    const items = ids.map(i => (typeof i === 'string' ? this.item(i) : i)), b: Box = { info: { id: this.uid++, name, tier: Math.min(tier, 3), p: v3(p), ry, kind, empty: !items.length }, center: p.clone().setY(p.y + (kind === 1 ? 0.2 : 0.4)), items, revealed: 0, t: 0, fresh: kind !== 1 };
    this.boxes.push(b); return b;
  }
  private spill(name: string, tier: number, p: THREE.Vector3, ids: (string | Item)[]) { if (ids.length) this.field({ t: 'boxAdd', b: this.addBox(name, tier, p, ids, 1, Math.random() * 6).info }); }
  used(a: Agent) { return a.bag.reduce((s, i) => s + ITEMS[i[1]].size, 0); }
  private sendInv(a: Agent) { a.send({ t: 'inv', gear: a.gear, armor: a.armorMax, bag: a.bag, cap: a.cap }); }
  /** 箱子内容只发给正在翻它的人，没搜出来的只告诉数量 */
  private sendBox(b: Box) {
    for (const a of this.agents) if (a.open === b) a.send({ t: 'box', id: b.info.id, name: b.info.name, items: b.items.slice(0, b.revealed), hidden: b.items.length - b.revealed });
    if (b.info.empty !== !b.items.length) { b.info.empty = !b.items.length; this.field({ t: 'boxSet', id: b.info.id, empty: b.info.empty }); }
  }
  private reach(a: Agent, b: Box) { return a.f.eye().distanceTo(b.center) < 3.5; }
  open(a: Agent, id: number) {
    const b = this.boxes.find(x => x.info.id === id); if (!b || !this.reach(a, b)) return; a.open = b;
    if (b.fresh) { b.fresh = false; a.f.addAmmo(1.5); if (a.augs.has('nose')) b.items.push(this.item(rollLoot(b.info.tier, 1)[0])); this.gainXp(a, b.info.kind === 2 ? 70 : 15 + b.info.tier * 10); }
    this.sendBox(b);
  }
  take(a: Agent, u: number) {
    const b = a.open; if (!b) return; const i = b.items.findIndex(x => x[0] === u); if (i < 0 || i >= b.revealed) return; // 已被别人拿走或还没搜出来
    const it = b.items[i], d = ITEMS[it[1]], auto = (d.kind === 'armor' && !a.gear.armor) || (d.kind === 'pack' && !a.gear.pack);
    if (!auto && this.used(a) + d.size > a.cap) { a.send({ t: 'note', m: '背包空间不足', c: '#ff8a7a' }); return; }
    b.items.splice(i, 1); b.revealed--; a.bag.push(it); if (auto) this.use(a, u); else this.sendInv(a); this.sendBox(b);
  }
  /** 使用或穿戴背包里的物品 */
  use(a: Agent, u: number) {
    const i = a.bag.findIndex(x => x[0] === u); if (i < 0) return; const it = a.bag[i], d = ITEMS[it[1]], g = a.gear, back = (id: string | null, dur?: number) => { if (id && !isFree(id)) a.bag.push(dur === undefined ? this.item(id) : [this.uid++, id, dur]); };
    if (d.kind === 'med' || d.kind === 'cell') { this.medicate(a, d.kind); return; }
    if (d.kind === 'loot') return;
    if (d.kind === 'pack') { const cap = a.cap - (g.pack ? ITEMS[g.pack].power! : 0) + d.power!, old = g.pack; if (this.used(a) - d.size + (old ? ITEMS[old].size : 0) > cap) { a.send({ t: 'note', m: '换包后装不下现有物资', c: '#ff8a7a' }); return; } a.bag.splice(i, 1); g.pack = it[1]; back(old); this.rebuild(a); return; }
    if (d.kind === 'weapon') { const s = a.f.wi, old = g.w[s]; if (this.used(a) - d.size + (isFree(old) ? 0 : ITEMS[old].size) > a.cap) { a.send({ t: 'note', m: '背包装不下换下来的武器', c: '#ff8a7a' }); return; } a.bag.splice(i, 1); g.w[s] = it[1]; a.f.setSlot(s, it[1]); back(old); } else { a.bag.splice(i, 1); const old = g.armor, dur = Math.round(a.armor); g.armor = it[1]; a.armorMax = d.power!; a.armor = it[2] ?? d.power!; back(old, dur); }
    this.sendInv(a);
  }
  private toss(a: Agent, u: number) {
    const i = a.bag.findIndex(x => x[0] === u); if (i < 0) return; const [it] = a.bag.splice(i, 1);
    if (a.open) { a.open.items.splice(a.open.revealed++, 0, it); this.sendBox(a.open); } else this.spill('丢弃的物资', 0, a.f.pos, [it]); this.sendInv(a);
  }
  private medicate(a: Agent, k: 'med' | 'cell') {
    if (a.medT > 0 || !a.bag.some(i => ITEMS[i[1]].kind === k) || (k === 'med' ? a.hp >= a.f.mods.hp : a.shieldGap <= 0)) return;
    a.medKind = k; a.medT = a.medMax = (k === 'med' ? PLAYER.medTime : PLAYER.cellTime) * a.f.mods.medTime;
  }

  // ---------- 战斗 ----------
  private rewind(track: Track[], now: THREE.Vector3, ts: number): THREE.Vector3 {
    if (!track.length) return now; for (let i = track.length - 1; i > 0; i--) if (track[i - 1].ts <= ts) { const a = track[i - 1], b = track[i]; return a.p.clone().lerp(b.p, clamp((ts - a.ts) / (b.ts - a.ts), 0, 1)); } return track[0].p;
  }
  private blockedBy(team: number, o: THREE.Vector3, d: THREE.Vector3, max: number) { let t = max, wall: Wall | null = null; for (const w of this.walls) if (w.team !== team) { const h = rayWall(w.p, w.yaw, o, d); if (h !== null && h < t) { t = h; wall = w; } } return wall ? { t, wall } : null; }
  private hitWall(w: Wall, n: number) { w.hp -= n; this.field({ t: 'wallSet', id: w.id, hp: Math.max(0, w.hp / WALL.hp) }); }
  private damageMul(a: Agent, o: { hp: number; max: number; full: boolean }, air: boolean) {
    const h = (i: AugId) => a.augs.has(i);
    return (h('greed') ? 1 + Math.min(0.5, (a.value / 500) * 0.05) : 1) * (h('glass') ? 1.6 : 1) * (h('execute') && o.hp < o.max * 0.35 ? 1.5 : 1) * (h('first') && o.full ? 1.4 : 1) * (h('aerial') && air ? 1.3 : 1) * (a.f.hunting ? 1.25 : 1);
  }
  private shoot(a: Agent, c: Cmd, s: Shot) {
    const ts = clamp(c.r, this.time - MATCH.rewind, this.time), range = a.f.gun().range, ends: V3[] = [], hits: [number, number, number, number, number][] = [], sum = new Map<Agent | Mech, { n: number; head: boolean; at: THREE.Vector3 }>();
    const foes = [...this.living.filter(x => x.team !== a.team).map(x => ({ x: x as Agent | Mech, p: this.rewind(x.track, x.f.pos, ts), s: 1 })), ...this.mechs.map(x => ({ x: x as Agent | Mech, p: this.rewind(x.track, x.pos, ts), s: x.def.scale }))];
    for (const d of s.dirs) {
      let t = this.world.ray(s.origin, d, range)?.t ?? range, who: Agent | Mech | null = null, head = false; const w = this.blockedBy(a.team, s.origin, d, t); if (w) t = w.t;
      for (const f of foes) { const h = rayBody(f.p, f.s, s.origin, d); if (h && h.t < t) { t = h.t; who = f.x; head = h.head; } }
      const end = s.origin.clone().addScaledVector(d, t); ends.push(v3(end)); const n = shotDamage(s.gun, t, head) * (a.f.mods.twin ? 0.65 : 1);
      if (who) { const e = sum.get(who) ?? { n: 0, head: false, at: end }; e.n += n; if (head) { e.head = true; e.at = end; } sum.set(who, e); } else if (w) { this.hitWall(w.wall, n); hits.push([...v3(end), Math.round(n), 3]); }
    }
    this.field({ t: 'shot', id: a.id, g: s.gun, e: ends }, a);
    for (const [x, e] of sum) {
      const from = x instanceof Agent ? x.f.chest() : x.chest, r = this.strike(a, x, e.n, s.air); hits.push([...v3(e.at), Math.round(r.n), r.dead ? 2 : e.head ? 1 : 0]);
      if (a.augs.has('frost')) { if (x instanceof Agent) x.f.slowT = 1.5; else x.slowT = 1.5; }
      if (e.head && a.augs.has('chain')) {
        const near = this.foesOf(a).filter(f => f.x !== x && f.c.distanceTo(from) < 12 && this.world.sees(from, f.c)).sort((p, q) => p.c.distanceTo(from) - q.c.distanceTo(from)).slice(0, 2);
        for (const f of near) { this.field({ t: 'chain', a: v3(from), b: v3(f.c) }); const k = this.strike(a, f.x, e.n * 0.6, s.air); hits.push([...v3(f.c), Math.round(k.n), k.dead ? 2 : 0]); }
      }
    }
    if (hits.length) a.send({ t: 'hit', hits });
    if (s.burst && a.augs.has('burst') && ends.length) this.blast(a, new V(...ends[0]), 3.2, 40, 'aug');
    this.noise(a, 28);
  }
  private foesOf(a: Agent) { return [...this.living.filter(x => x.team !== a.team).map(x => ({ x: x as Agent | Mech, c: x.f.chest() })), ...this.mechs.map(m => ({ x: m as Agent | Mech, c: m.chest }))]; }
  private strike(a: Agent, x: Agent | Mech, base: number, air = false): { n: number; dead: boolean } {
    if (x instanceof Agent) { if (!x.alive) return { n: 0, dead: false }; const m = x.f.mods, n = base * (!a.brain ? 1 : x.brain ? 0.55 : [0.6, 0.85, 1][this.opts.diff]) * this.damageMul(a, { hp: x.hp, max: m.hp, full: x.hp >= m.hp && x.shield >= m.shield }, air), dealt = this.hurt(x, n, a.f.pos, a, null); this.reward(a, dealt); return { n: x.invul > 0 && !dealt ? 0 : n, dead: !x.alive }; }
    if (x.hp <= 0) return { n: 0, dead: false }; const n = base * this.damageMul(a, { hp: x.hp, max: x.maxHp, full: x.hp >= x.maxHp }, air); this.reward(a, Math.min(n, x.hp)); x.hp -= n; x.alert(a.f.pos); if (x.hp <= 0) this.killMech(x, a); return { n, dead: x.hp <= 0 };
  }
  private reward(a: Agent, dealt: number) { const m = a.f.mods; if (a.f.ultT <= 0) a.f.ult = Math.min(1, a.f.ult + (dealt / PLAYER.ultCharge) * m.ultRate); if (a.augs.has('leech') && a.alive) a.hp = Math.min(m.hp, a.hp + dealt * 0.08); }
  /** 对特工造成伤害，返回实际扣除量 */
  private hurt(x: Agent, n: number, from: THREE.Vector3, by: Agent | null, mech: Mech | null, reflect = false): number {
    if (!x.alive || x.invul > 0) return 0; let left = n; x.sinceHit = 0; x.medT = 0; for (const k of ['shield', 'armor', 'hp'] as const) { const d = Math.min(x[k], left); x[k] -= d; left -= d; }
    x.send({ t: 'hurt', p: v3(from), n: Math.round(n) }); if (by) x.lastFoe = by.id; else if (mech) x.lastFoe = mech.id;
    if (!reflect && x.augs.has('thorns')) { if (by) this.hurt(by, n * 0.25, x.f.pos, x, null, true); else if (mech) { mech.hp -= n * 0.25; if (mech.hp <= 0) this.killMech(mech, x); } }
    if (x.hp > 0 || !x.alive) return n - left;
    if (x.augs.has('phoenix') && x.phoenix) { x.phoenix = false; x.hp = x.f.mods.hp * 0.6; x.invul = 1.5; this.field({ t: 'fx', k: 'phoenix', p: v3(x.f.pos), id: x.id }); return n - left; }
    this.eliminate(x, by, mech ? `被${mech.def.name}击倒` : by ? `被 ${by.name} 击倒` : '阵亡'); return n - left;
  }
  private onKill(a: Agent, at: THREE.Vector3) {
    a.f.addAmmo(1); if (a.augs.has('reclaim')) a.f.ammo.forEach((x, i) => { x.mag = a.f.magOf(i); }); if (a.augs.has('midas')) { let id = 'scrap'; while (ITEMS[id].rarity < 1) id = rollLoot(2, 1)[0]; this.spill('点金之物', 2, at.clone().add(new V(0.7, -at.y, 0.7)), [id]); }
    if (a.augs.has('boom')) this.blast(a, at, 4.5, 55, 'aug');
  }
  private killMech(m: Mech, a: Agent) {
    const i = this.mechs.indexOf(m); if (i < 0) return; this.mechs.splice(i, 1); a.mechs++; this.field({ t: 'mechGone', id: m.id, p: v3(m.pos), kind: MECH_IDS.indexOf(m.kind) });
    const boss = m.kind === 'boss', ids = boss ? [...rollLoot(3, 4), 'hex'] : Math.random() < 0.75 ? rollLoot(Math.min(2, m.def.tier + Math.floor(this.threat / 2)), 1 + m.def.tier) : []; this.spill(`${m.def.name}残骸`, boss ? 3 : m.def.tier, m.pos, ids);
    if (boss) this.field({ t: 'note', m: `${a.name} 摧毁了守护者！`, c: '#ffcf6b', big: true }); this.gainXp(a, m.def.xp); this.onKill(a, m.chest);
  }
  private eliminate(x: Agent, by: Agent | null, reason: string) {
    if (!x.alive) return; const pos = x.f.pos.clone(), g = x.gear; x.killer = by;
    const drop: (string | Item)[] = [...x.bag, ...g.w.filter(w => !isFree(w)), ...(g.pack ? [g.pack] : [])]; if (g.armor && x.armor > 5) drop.push([this.uid++, g.armor, Math.round(x.armor)]);
    this.settle(x, false, reason); if (by) { by.kills++; this.gainXp(by, 110); }
    this.spill(`${x.name}的背包`, 2, new V(pos.x, Math.max(0, this.floorAt(pos)), pos.z), drop);
    for (const a of this.agents) if (a !== x) a.send({ t: 'gone', id: x.id, how: 'dead', p: v3(pos), a: by?.name ?? '', b: x.name, g: by ? by.gear.w[by.f.wi] : '', you: a === by ? 1 : 0 }); if (by) this.onKill(by, pos.clone().setY(pos.y + 1));
  }
  private floorAt(p: THREE.Vector3) { const h = this.world.ray(new V(p.x, p.y + 0.5, p.z), new V(0, -1, 0), 20); return h ? p.y + 0.5 - h.t : 0; }
  private settle(x: Agent, win: boolean, reason: string) {
    x.alive = false; x.state = win ? 'out' : 'dead'; x.open = null; x.queue = []; let s: Settle | null = null; const time = MATCH.time - this.left;
    if (x.member) { s = endRaid(x.member.profile, { win, kills: x.kills, mechs: x.mechs, gear: x.gear, bag: x.bag.map(i => i[1]), time }); this.onSave(x.member); x.send({ t: 'profile', p: x.member.profile }); }
    x.send({ t: 'over', win, reason, items: x.bag.map(i => i[1]), kills: x.kills, mechs: x.mechs, time, augs: [...x.augs], settle: s }); this.lobby();
  }
  private noise(a: Agent, r: number) { for (const m of this.mechs) if (m.state === 'patrol' && Math.hypot(m.pos.x - a.f.pos.x, m.pos.z - a.f.pos.z) < r) m.alert(a.f.pos); }
  private blast(by: Agent, p: THREE.Vector3, r: number, dmg: number, k: 'nade' | 'aug' | 'slam', n = 0) {
    this.field({ t: 'boom', n, p: v3(p), r, k }); const hits: [number, number, number, number, number][] = [];
    for (const { x, c } of this.foesOf(by)) { const d = c.distanceTo(p); if (d >= r || !this.world.sees(p, c)) continue; const e = this.strike(by, x, dmg * (1 - (d / r) * 0.6)); hits.push([...v3(c), Math.round(e.n), e.dead ? 2 : 0]); if (k === 'slam' && x instanceof Agent && x.alive) { const dir = x.f.pos.clone().sub(by.f.pos).setY(0).normalize(); x.f.vel.set(dir.x * 7, 9, dir.z * 7); x.f.grounded = false; } }
    if (hits.length) by.send({ t: 'hit', hits });
  }

  // ---------- 技能 ----------
  private useSkill(a: Agent) {
    const f = a.f;
    if (f.agent === 'gale') { const g: Nade = { n: this.uid++, by: a, p: f.eye(), v: f.forward().multiplyScalar(27).add(new V(0, 2.5, 0)), life: 3 }; this.nades.push(g); this.field({ t: 'nade', n: g.n, p: v3(g.p), v: v3(g.v) }); }
    if (f.agent === 'aegis') { const p = f.pos.clone().add(new V(-Math.sin(f.yaw) * 2, 0, -Math.cos(f.yaw) * 2)), w: Wall = { id: this.uid++, team: a.team, p, yaw: f.yaw, hp: WALL.hp, left: WALL.time }; this.walls.push(w); for (const x of this.agents) x.send({ t: 'wall', w: this.wallInfo(w, x) }); }
    if (f.agent === 'spring') { const z: Zone = { id: this.uid++, team: a.team, by: a, p: f.pos.clone(), r: 4.5, left: 6 }; this.zones.push(z); for (const x of this.agents) x.send({ t: 'zone', z: this.zoneInfo(z, x) }); }
  }
  private useUlt(a: Agent) {
    const f = a.f; this.field({ t: 'fx', k: 'ult', p: v3(f.pos), id: a.id });
    if (f.agent === 'aegis') this.blast(a, f.chest(), 9, 150, 'slam');
    if (f.agent === 'spring') for (const x of this.living) if (x.team === a.team && x.f.pos.distanceTo(f.pos) < 14) { x.hp = x.f.mods.hp; x.shield = x.f.mods.shield; x.invul = 2.5; this.field({ t: 'fx', k: 'pulse', p: v3(x.f.pos), id: x.id }); }
  }
  private wallInfo(w: Wall, a: Agent): WallInfo { return { id: w.id, p: v3(w.p), yaw: w.yaw, ally: w.team === a.team, hp: w.hp / WALL.hp, left: w.left }; }
  private zoneInfo(z: Zone, a: Agent): ZoneInfo { return { id: z.id, p: v3(z.p), r: z.r, left: z.left, ally: z.team === a.team }; }

  // ---------- 主循环：固定 60 次/秒 ----------
  tick() {
    if (this.phase === 'lobby') { if (this.auto > 0 && this.members.length) { const was = Math.ceil(this.auto); this.auto -= STEP; if (this.auto <= 0) this.start(); else if (Math.ceil(this.auto) !== was) this.lobby(); } return; }
    if (this.paused) return; this.time += STEP * 1000; this.ticks++;
    if (this.phase === 'count') { if ((this.wait -= STEP) <= 0) { this.phase = 'play'; this.field({ t: 'go' }); } return; }
    for (const m of this.members) if (!m.online && m.agent?.alive && (m.offT -= STEP) <= 0) this.eliminate(m.agent, null, '断线离场');
    for (const a of this.living) {
      if (a.brain) this.run(a, a.brain.think(STEP));
      else { a.credit = Math.min(15, a.credit + 1); while (a.queue.length && a.credit >= 1 && a.alive) { a.credit--; this.run(a, a.queue.shift()!); } } // 每 tick 一步的额度：可补抖动，不能靠多发输入加速
      if (!a.alive) continue; a.track.push({ ts: this.time, p: a.f.pos.clone() }); if (a.track.length > 40) a.track.shift(); this.upkeep(a);
    }
    this.moveMechs(); this.moveNades(); this.moveBolts(); this.fields(); this.reveal(); this.director(); this.reinforce();
    if ((this.left -= STEP) <= 0) for (const a of this.living) this.eliminate(a, null, '行动超时，未能撤离');
    if (this.over()) { this.finish(); return; }
    this.world.physics.step(); if (this.ticks % 2 === 0) this.snapshot();
  }
  /** 没有真人存活时结束对局；平衡模拟会覆盖它 */
  protected over() { return !this.agents.some(a => a.member && a.alive); }
  private run(a: Agent, c: Cmd) {
    const r = a.f.step(c); a.ack = c.q; if (r.shot) { a.medT = 0; this.shoot(a, c, r.shot); } if (!a.alive) return; if (r.skill) this.useSkill(a); if (r.ult) this.useUlt(a);
    if (c.b & BTN.med) this.medicate(a, 'med'); if (c.b & BTN.cell) this.medicate(a, 'cell');
  }
  private upkeep(a: Agent) {
    const m = a.f.mods, p = a.f.pos; a.sinceHit += STEP; a.invul = Math.max(0, a.invul - STEP); if (a.sinceHit > m.shieldDelay) a.shield = Math.min(m.shield, a.shield + PLAYER.shieldRegen * STEP); if (a.f.ultT <= 0) a.f.ult = Math.min(1, a.f.ult + PLAYER.ultPassive * STEP * m.ultRate);
    if (a.medT > 0 && (a.medT -= STEP) <= 0) {
      a.medT = 0; const i = a.bag.findIndex(x => ITEMS[x[1]].kind === a.medKind); if (i >= 0) { a.bag.splice(i, 1); if (a.medKind === 'med') a.hp = Math.min(m.hp, a.hp + PLAYER.medHeal * m.medHeal); else { a.shield = m.shield; a.armor = Math.min(a.armorMax, a.armor + PLAYER.cellArmor * m.medHeal); } a.send({ t: 'fx', k: 'heal', p: v3(p), id: a.id }); this.sendInv(a); }
    }
    if (a.open && !this.reach(a, a.open)) { a.open = null; a.send({ t: 'shut' }); }
    const i = this.extractOpen ? this.extracts.findIndex(e => Math.hypot(e.x - p.x, e.z - p.z) < MATCH.extractRadius) : -1; if (i < 0) { a.extractT = Math.max(0, a.extractT - STEP * 2); return; }
    if (this.time - a.warned > 25000) { a.warned = this.time; for (const x of this.agents) if (x !== a) x.send({ t: 'note', m: x.team === a.team ? `${a.name} 正在撤离点 ${'ABC'[i]} 撤离` : `有人正在撤离点 ${'ABC'[i]} 撤离！`, c: '#ff8a7a' }); if (a.member) this.ambush(this.extracts[i], a); }
    if ((a.extractT += STEP) < MATCH.extractHold * m.extract) return;
    this.settle(a, true, `从撤离点 ${'ABC'[i]} 安全撤离`); for (const x of this.agents) if (x !== a) x.send({ t: 'gone', id: a.id, how: 'out', p: v3(p), a: '', b: a.name, g: '', you: 0 });
  }

  // ---------- 机兵、弹道、场地效果 ----------
  private spawnMech(kind: MechId, home: { x: number; z: number }, roam: number, near = roam) { const p = this.world.nav.randomNear(home.x, home.z, 0, near) ?? home, m = new Mech(this.uid++, kind, p, home, roam, 1 + this.threat * THREAT.hp, 1 + this.threat * THREAT.damage); this.mechs.push(m); return m; }
  private readonly ctx: MechCtx = {
    world: this.world, prey: [],
    bolt: (m, from, dir) => { const b: Bolt = { n: this.uid++, by: m, p: from, d: dir, speed: m.def.bolt, life: 2.2, rocket: false }; this.bolts.push(b); this.field({ t: 'bolt', n: b.n, p: v3(from), v: v3(dir.clone().multiplyScalar(b.speed)), k: m.kind === 'sniper' ? 1 : 0 }); },
    rocket: (m, from, to) => { for (const a of [-0.18, 0, 0.18]) { const d = to.clone().sub(from).normalize().applyAxisAngle(new V(0, 1, 0), a), b: Bolt = { n: this.uid++, by: m, p: from.clone(), d, speed: 17, life: 4, rocket: true }; this.bolts.push(b); this.field({ t: 'bolt', n: b.n, p: v3(from), v: v3(d.clone().multiplyScalar(17)), k: 2 }); } },
    stomp: m => { this.field({ t: 'boom', n: 0, p: v3(m.pos), r: 8, k: 'slam' }); for (const a of this.living) if (a.f.pos.distanceTo(m.pos) < 8 && a.f.grounded) { this.hurt(a, 45 * m.damageMul, m.pos, null, m); const d = a.f.pos.clone().sub(m.pos).setY(0).normalize(); a.f.vel.set(d.x * 8, 7, d.z * 8); a.f.grounded = false; } },
  };
  private moveMechs() {
    this.ctx.prey = this.living.map(a => ({ id: a.id, eye: a.f.eye(), loud: false, cloaked: a.f.cloakT > 0, detect: a.augs.has('greed') ? 1.25 : 1 }));
    for (const m of [...this.mechs]) { if (m.hp <= 0) continue; m.update(STEP, this.ctx); m.track.push({ ts: this.time, p: m.pos.clone() }); if (m.track.length > 40) m.track.shift(); }
  }
  private moveBolts() {
    const hit = new V(), seg = new THREE.Line3(), near = new V();
    this.bolts = this.bolts.filter(b => {
      let len = b.speed * STEP; b.life -= STEP; const wall = this.world.ray(b.p, b.d, len), w = this.blockedBy(-1, b.p, b.d, wall?.t ?? len); let end = !!wall || b.life <= 0; if (wall) len = wall.t; if (w) { len = w.t; end = true; this.hitWall(w.wall, b.by.def.damage * (b.rocket ? 4 : 1)); }
      const to = b.p.clone().addScaledVector(b.d, len); seg.set(b.p, to); let victim: Agent | null = null;
      for (const a of this.living) { const p = a.f.pos; hit.set(p.x, clamp(b.p.y, p.y + 0.3, p.y + 1.6), p.z); seg.closestPointToPoint(hit, true, near); if (near.distanceTo(hit) < 0.42) { victim = a; break; } }
      b.p.copy(to); if (!victim && !end) return true;
      if (b.rocket) { this.field({ t: 'boom', n: b.n, p: v3(b.p), r: 3.5, k: 'rocket' }); for (const a of this.living) { const d = a.f.chest().distanceTo(b.p); if (d < 3.5 && this.world.sees(b.p, a.f.chest())) this.hurt(a, 48 * b.by.damageMul * (1 - (d / 3.5) * 0.5), b.by.pos, null, b.by); } }
      else { if (victim) this.hurt(victim, b.by.def.damage * b.by.damageMul, b.by.pos, null, b.by); if (victim || w) this.field({ t: 'boltEnd', n: b.n }); }
      return false;
    });
  }
  private moveNades() {
    this.nades = this.nades.filter(g => {
      g.v.y -= 12 * STEP; g.life -= STEP; const len = g.v.length() * STEP, dir = g.v.clone().normalize(); let t = this.world.ray(g.p, dir, len)?.t ?? Infinity; const w = this.blockedBy(g.by.team, g.p, dir, len); if (w) t = Math.min(t, w.t);
      for (const a of this.living) if (a.team !== g.by.team) { const h = rayBody(a.f.pos, 1, g.p, dir); if (h && h.t <= len) t = Math.min(t, h.t); } for (const m of this.mechs) { const h = rayBody(m.pos, m.def.scale, g.p, dir); if (h && h.t <= len) t = Math.min(t, h.t); }
      g.p.addScaledVector(dir, t === Infinity ? len : Math.max(0, t - 0.1)); if (t === Infinity && g.life > 0) return true; this.blast(g.by, g.p, PLAYER.nadeRadius, PLAYER.nadeDamage, 'nade', g.n); this.noise(g.by, 35); return false;
    });
  }
  private fields() {
    this.walls = this.walls.filter(w => { w.left -= STEP; if (w.left > 0 && w.hp > 0) return true; this.field({ t: 'wallSet', id: w.id, hp: 0 }); return false; });
    this.zones = this.zones.filter(z => { z.left -= STEP; for (const a of this.living) if (a.team === z.team && a.f.pos.distanceTo(z.p) < z.r) { const n = 22 * STEP; if (a.hp < a.f.mods.hp) a.hp = Math.min(a.f.mods.hp, a.hp + n); else a.shield = Math.min(a.f.mods.shield, a.shield + n); } return z.left > 0; });
  }
  private reveal() {
    for (const b of new Set(this.living.map(a => a.open))) { if (!b || b.revealed >= b.items.length) continue; b.t += STEP * Math.max(...this.living.filter(a => a.open === b).map(a => a.f.mods.search)); if (b.t > MATCH.searchTime) { b.t = 0; b.revealed++; this.sendBox(b); } }
  }
  /** 威胁升级、追兵和空投 */
  private director() {
    const t = MATCH.time - this.left;
    if (this.threat < MATCH.threatMax && t >= (this.threat + 1) * MATCH.threatStep) {
      this.threat++; this.field({ t: 'threat', n: this.threat }); for (const b of this.boxes) if (b.fresh) b.items.push(this.item(rollLoot(Math.min(3, b.info.tier + 1), 1)[0]));
      const prey = this.living[Math.floor(Math.random() * this.living.length)], kinds: MechId[] = this.threat >= 3 ? ['heavy', 'rusher', 'sniper', 'guard'] : ['guard', 'rusher', 'guard'];
      if (prey) for (const k of kinds) { if (this.mechs.length >= MATCH.mechCap) break; const z = this.world.mechZones.filter(z => !this.living.some(a => Math.hypot(a.f.pos.x - z.p.x, a.f.pos.z - z.p.z) < 22 || this.world.sees(a.f.eye(), new V(z.p.x, 1.6, z.p.z)))); if (!z.length) break; const s = z[Math.floor(Math.random() * z.length)]; this.spawnMech(k, s.p, s.r).alert(prey.f.pos); }
    }
    if (!this.opened && this.extractOpen) { this.opened = true; this.field({ t: 'note', m: '撤离点已开放', c: '#7dffb0', big: true }); }
    for (const d of this.drops) {
      if (!d.eta && t >= d.at) { d.eta = 15; this.field({ t: 'drop', x: d.x, z: d.z, eta: d.eta }); this.field({ t: 'note', m: '空投即将抵达，已在地图上标记', c: '#ffcf6b', big: true }); }
      if (d.eta > 0 && (d.eta -= STEP) <= 0) { d.eta = -1; this.field({ t: 'boxAdd', b: this.addBox('空投补给', 3, new V(d.x, d.x === 0 && d.z < 0 ? 0.2 : 0, d.z), rollLoot(3, 5), 2).info }); }
    }
  }
  private ambush(p: { x: number; z: number }, a: Agent) { for (let i = 0; i < 2 && this.mechs.length < MATCH.mechCap; i++) { const q = this.world.nav.randomNear(p.x * 0.55, p.z * 0.55, 0, 7); if (q && !this.world.sees(a.f.eye(), new V(q.x, 1.6, q.z))) this.spawnMech('rusher', q, 4, 1).alert(a.f.pos); } }

  // ---------- 快照：只发送看得见或听得见的单位，防止透视外挂 ----------
  private visible(a: Agent, id: number, p: THREE.Vector3, h: number, wide: number): boolean {
    const eye = a.f.eye(), d = eye.distanceTo(p); if (d < wide) return true; const key = a.id * 100003 + id, last = this.sight.get(key) ?? -1e9; if (this.time - last < 700) return true;
    if (((this.ticks >> 1) + id) % 3) return false; const top = new V(p.x, p.y + h, p.z), side = new V(-(p.z - eye.z), 0, p.x - eye.x).normalize().multiplyScalar(1.1); // 左右各探出一点，避免贴墙探头时对手突然冒出来
    for (const k of [0, 1, -1]) if (this.world.sees(eye.clone().addScaledVector(side, k), top.clone().addScaledVector(side, k * 0.4))) { this.sight.set(key, this.time); return true; } return false;
  }
  private snapshot() {
    const marks: [number, number, number][] = this.living.filter(a => a.augs.has('greed') && a.value > 2000).map(a => [a.id, a.f.pos.x, a.f.pos.z]);
    for (const v of this.agents) {
      if (!v.member?.online) continue; const seen = v.alive ? v : this.living.find(x => x.team === v.team) ?? (v.killer?.alive ? v.killer : this.living[0]); if (!seen) continue;
      const f = seen.f, rev = f.overload || f.hunting, ps: Pose[] = [], ms: MechPose[] = [];
      for (const x of this.living) {
        if (x === v) continue; const ally = x.team === v.team, d = x.f.pos.distanceTo(f.pos), r = rev && d < 60; if (!ally && !r && x !== seen && !this.visible(seen, x.id, x.f.pos, 1.5, 20)) continue; const g = x.f;
        ps.push([x.id, r3(g.pos.x), r3(g.pos.y), r3(g.pos.z), r3(g.yaw), r3(g.pitch), gunCode(g.slots[g.wi]), (g.cloakT > 0 ? FLAG.cloak : 0) | (x.invul > 0 ? FLAG.invul : 0) | (g.ultT > 0 ? FLAG.ult : 0) | (r && !ally ? FLAG.reveal : 0) | (ally ? FLAG.ally : 0) | (g.slowT > 0 ? FLAG.slow : 0), r3((x.hp + x.shield + x.armor) / (g.mods.hp + g.mods.shield + x.armorMax))]);
      }
      for (const m of this.mechs) { const r = rev && m.pos.distanceTo(f.pos) < 60; if (!r && !this.visible(seen, m.id, m.pos, 1.5 * m.def.scale, 18)) continue; ms.push([m.id, MECH_IDS.indexOf(m.kind), r3(m.pos.x), r3(m.pos.z), r3(m.yaw), r3(m.pitch), r3(m.hp / m.maxHp), (m.aiming ? 1 : 0) | (r ? 8 : 0)]); }
      v.send({ t: 's', ts: this.time, ack: v.ack, left: r3(this.left), sp: v.alive ? 0 : seen.id, ps, ms, mk: marks.filter(k => k[0] !== v.id && Math.hypot(k[1] - f.pos.x, k[2] - f.pos.z) < 50).map(k => [k[0], Math.round(k[1]), Math.round(k[2])]),
        me: v.alive ? { f: f.snap(), hp: [r3(v.hp), r3(v.shield), r3(v.armor)], mx: [f.mods.hp, f.mods.shield, v.armorMax], med: [r3(v.medT), r3(v.medMax)], ex: [r3(v.extractT), r3(MATCH.extractHold * f.mods.extract)], k: v.kills, lv: v.level, xp: r3(v.xp / xpNeed(v.level)), inv: v.invul > 0 } : null });
    }
  }
}
