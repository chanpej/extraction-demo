import * as THREE from 'three';
import { AUGMENTS, GROW, NATIVE, augment, buildMods, countSchools, levelPower, offer, xpNeed, type AugId, type Gear } from './build';
import { BOT_NAMES, HEROES, HERO_IDS, JOBS, JOB_IDS, MATCH, MONSTER_IDS, PACE, PARRY, PLAYER, SANITY, SPELL, STEALTH, SWINGS, THREAT, TIER_DMG, TIER_HP, RIVAL_RAMP, RIVAL_START, TIER_PACK, TIER_RIVAL, TIER_WIND, type HeroId, type MonsterId } from './config';
import { BTN, Fighter, MOVE, STEP, WALL, inSwing, rayBody, rayWall, type Cmd } from './fighter';
import { Brain } from './bot';
import { CHARM_IDS, ITEMS, RELICS, RELIC_IDS, madness, relicOf, rollLoot, valueOf } from './items';
import { Reactor, newMarks, packMarks } from './marks';
import { Monster, type MonsterCtx } from './monster';
import { jobCount, masterOf, salvage, safeRoom, supplies } from './office';
import { beginRaid, endRaid, type Profile } from './profile';
import { FLAG, type EarKind, type AgentInfo, type BoxInfo, type C2S, type Item, type RoomInfo, type JobState, type MemberInfo, type MonsterPose, type OrbKind, type Pose, type RoomOpts, type S2C, type Score, type Settle, type V3, type WallInfo, type ZoneInfo, type ZoneKind } from './protocol';
import { World } from './world';

const V = THREE.Vector3, clamp = THREE.MathUtils.clamp, r3 = (n: number) => Math.round(n * 1000) / 1000, v3 = (v: THREE.Vector3): V3 => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
const TIER = ['旧木箱', '黄铜宝箱', '封印圣匣'];

const LESSONS: [MonsterId, string, string][] = [['deep', '深潜者', '抬手后寒光一闪，就是出手的瞬间'], ['deep', '深潜者', '它还会扑过来，躲开后有破绽'], ['brute', '深潜者祭司', '出手慢，但很重'], ['cult', '邪教徒', '法术也能挡，守夜人可以弹回去'], ['lure', '诱灯者', '又快又狠'], ['fry', '深潜幼体', '成群结队，试试你的范围伤害']];
export interface Box { info: BoxInfo; center: THREE.Vector3; items: Item[]; revealed: number; t: number; fresh: boolean }
interface Track { ts: number; p: THREE.Vector3 }
interface Wall { id: number; by: Agent; team: number; p: THREE.Vector3; yaw: number; hp: number; left: number }
interface Zone { id: number; k: ZoneKind; team: number; by: Agent; p: THREE.Vector3; r: number; left: number; tick: number; age: number }
interface Orb { n: number; k: OrbKind; team: number; by: Agent | null; mon: Monster | null; p: THREE.Vector3; d: THREE.Vector3; speed: number; life: number; dmg: number; turn: number; tg: number; /** 穿透弹道已经打过的目标 */ pierce?: Set<number>; child?: boolean }
type Unit = Agent | Monster;

/** 房间里的一个真人。连接断开时 send 换成空函数，身份仍保留以便重连 */
export interface Member { key: string; profile: Profile; send: (m: S2C) => void; online: boolean; offT: number; agent: Agent | null; score: Score | null; /** 双人小队模式里选的队伍 */ side?: number }

export class Agent {
  hp = 0; shield = 0; armor = 0; armorMax = 0; san = 100; alive = true; state: 'alive' | 'dead' | 'out' = 'alive'; sinceHit = 99; medT = 0; medMax = 1; medKind: 'med' | 'tonic' = 'med'; invul = 0; phoenix = false; hits = 0; slam: { by: Agent; t: number } | null = null; punched = new Set<number>(); beamT = 0; dread = 0; /** 往返延迟（毫秒），由输入里的画面时刻推算 */ ping = 0; quiet = false; loudT = 0; relicT = 0; tollT = 40; gateT = 0; exposed = 0; calm = 0; rumor: Box | null = null; jobs: JobState[] = []; past: { x: number; y: number; z: number; hp: number; sh: number }[] = [];
  /** 身上的印记 */ readonly marks = newMarks(); reactT = 0; dotT = 0; spread = false; earT: Record<string, number> = {}; loudAt = -1e9; loudR = 0; /** 被蒸汽弹起、还没落地；落在高处后短时间看穿周围 */ lift = false; scoutT = 0; scoutCd = 0; /** 各流派已有的契约数 */ sets = countSchools([]);
  /** 觉醒与契约的临时状态：弹反后的重击、影袭、高压 */ duelT = 0; shadowT = 0; dist = 0; charged = false; blows = 0; /** 搭档跟随的人 */ leader: Agent | null = null;
  bag: Item[] = []; gear: Gear = { c: [null, null], armor: null, pack: null, r: null }; augs = new Set<AugId>(); level = 1; xp = 0; pending = 1; choices: AugId[] = []; rerolls = 2; kills = 0; mons = 0; boss = 0; /** 困兽：还没用过 */ grit = true; /** 保险匣保住的 */ kept: string[] = [];
  queue: Cmd[] = []; credit = 0; lastQ = 0; ack = 0; readonly track: Track[] = []; open: Box | null = null; extractT = 0; warned = -1e9; lastFoe = 0; killer: Agent | null = null; brain: Brain | null = null;
  constructor(readonly id: number, readonly name: string, readonly team: number, readonly f: Fighter, readonly member: Member | null) {}
  /** 专精等级；AI 没有 */
  get ml() { return this.member ? masterOf(this.member.profile, this.f.hero) : 0; }
  get cap() { return this.f.mods.bag; }
  get relic() { return relicOf(this.gear.r); }
  get sanMax() { return this.relic === 'eye' ? 60 : 100; }
  get value() { return valueOf(this.bag.map(i => i[1])); }
  send(m: S2C) { this.member?.send(m); }
}

export class Room {
  readonly world = World.take(); readonly members: Member[] = []; agents: Agent[] = []; monsters: Monster[] = []; boxes: Box[] = [];
  phase: 'lobby' | 'count' | 'play' = 'lobby'; opts: RoomOpts = { mode: 'ffa', bots: 6, diff: 1 }; auto = 0; paused = false; /** 训练场：怪物逐个上场，不会死，也不动存档 */ drill = false; /** 单人局的 AI 搭档 */ mate: HeroId | null = null; private away = 0; private kept: { augs: Set<AugId>; level: number } | null = null; private course = 0; private rest = 0;
  time = 0; left = 0; threat = 0; extracts: { x: number; z: number }[] = [];
  private later: { at: number; run: () => void }[] = []; private tolls: { p: THREE.Vector3; left: number }[] = []; private walls: Wall[] = []; private zones: Zone[] = []; private orbs: Orb[] = []; private uid = 100; private names: string[] = []; private fresh = 0; private freshLeft = 0; private wait = 0; private opened = false; private ticks = 0; private last: Score[] = []; private drops: { at: number; eta: number; x: number; z: number }[] = []; private sight = new Map<number, number>();
  constructor(readonly code: string, readonly kind: 'solo' | 'quick' | 'private', private onSave: (m: Member) => void = () => {}) {}
  private gone = false;
  dispose() { if (this.gone) return; this.gone = true; this.agents.forEach(a => a.f.dispose()); this.agents = []; World.give(this.world); }

  // ---------- 房间 ----------
  join(m: Member): boolean { if (this.members.length >= MATCH.maxHumans) return false; m.side = [...Array(MATCH.sides).keys()].find(n => this.crew(n) < 2) ?? 0; this.members.push(m); m.send({ t: 'joined', code: this.code, kind: this.kind }); this.lobby(); return true; }
  /** 房间里显示的名字：和前面的人重名时加上序号 */
  private call(m: Member) { const n = m.profile.name, k = this.members.slice(0, this.members.indexOf(m)).filter(x => x.profile.name === n).length; return k ? `${n} ${k + 1}` : n; }
  /** 这支小队现在有几名真人 */
  private crew(n: number) { return this.members.filter(m => m.side === n).length; }
  /** 房间列表里显示的内容；单人局、快速匹配和隐藏的房间不列出 */
  info(): RoomInfo | null { return this.kind !== 'private' || this.opts.open === false || !this.members.length ? null : { code: this.code, host: this.members[0].profile.name, n: this.members.length, max: MATCH.maxHumans, mode: this.opts.mode, bots: this.opts.bots, diff: this.opts.diff, playing: this.phase !== 'lobby' }; }
  /** 双人小队：真人按选好的队伍，落单的先补一名 AI 队友，其余 AI 两两一队 */
  private pairs(total: number) { const t = this.members.map(m => 1 + (m.side ?? 0)); for (const n of new Set(t)) if (t.length < total && t.filter(x => x === n).length < 2) t.push(n); for (let i = 0; t.length < total; i++) t.push(10 + (i >> 1)); return t; }
  /** 主动离开：局内视为阵亡 */
  leave(m: Member) { if (m.agent?.alive) this.eliminate(m.agent, null, '离开了战场'); const i = this.members.indexOf(m); if (i >= 0) this.members.splice(i, 1); this.lobby(); }
  /** 掉线：局内保留一段时间等待重连，否则直接离开。返回是否保留了席位 */
  drop(m: Member): boolean { this.paused = false; /* 暂停时断线也要继续计时，否则房间永远不会释放 */ m.online = false; m.send = () => {}; if (m.agent?.alive) { m.offT = MATCH.reconnect; m.agent.queue = []; return true; } this.leave(m); return false; }
  resume(m: Member, send: Member['send']) { m.send = send; m.online = true; send({ t: 'joined', code: this.code, kind: this.kind }); if (m.agent?.alive) { m.agent.ack = m.agent.lastQ += 1000; m.agent.queue = []; this.sendStart(m.agent); if (this.phase === 'play') send({ t: 'go' }); } else this.lobby(); }
  private lobby() {
    this.members.forEach(m => m.send({ t: 'lobby', playing: this.phase !== 'lobby', opts: this.opts, auto: Math.ceil(this.auto), last: this.last.map(s => ({ ...s, you: m.score === s })), members: this.members.map((x, i): MemberInfo => ({ name: this.call(x), hero: x.profile.hero, level: x.profile.level, ml: masterOf(x.profile, x.profile.hero), host: i === 0, you: x === m, side: x.side ?? 0, state: x.agent?.state ?? 'lobby' })) }));
  }
  /** 事务所里换了角色或装备后刷新房间列表 */
  refresh(force = false) { if (force || this.phase === 'lobby') this.lobby(); }
  private field(msg: S2C, except?: Agent) { for (const a of this.agents) if (a !== except) a.send(msg); }
  get extractOpen() { return MATCH.time - this.left >= MATCH.extractOpen; }
  get living() { return this.agents.filter(a => a.alive); }

  start() {
    if (this.phase !== 'lobby' || !this.members.length) return;
    this.phase = 'count'; this.wait = this.kind === 'solo' ? 1.5 : MATCH.countdown; this.left = MATCH.time; this.threat = 0; this.opened = false; this.paused = false; this.auto = 0; this.boxes = []; this.monsters = []; this.later = []; this.tolls = []; this.walls = []; this.zones = []; this.orbs = []; this.sight.clear(); this.last = [];
    const w = this.world; for (const l of w.loot) this.addBox(TIER[l.tier], l.tier, new V(l.x, l.y, l.z), rollLoot(l.tier), 0, l.ry);
    const e = w.extracts; this.extracts = (Math.random() < 0.5 ? [0, 1, 2] : [3, 4, 5]).map(i => ({ ...e[i] }));
    this.drops = MATCH.drops.map((at, i) => { const s = w.dropSites[(i + Math.floor(Math.random() * w.dropSites.length)) % w.dropSites.length]; return { at, eta: 0, x: s.x, z: s.z }; });
    this.course = 0; this.rest = 2; const total = Math.min(MATCH.maxAgents, this.members.length + (this.drill ? 0 : this.opts.bots)), k = Math.floor(Math.random() * w.spawns.length), names = BOT_NAMES.filter(n => !this.members.some(m => m.profile.name === n)).sort(() => Math.random() - 0.5), duo = this.opts.mode === 'duo' ? this.pairs(total) : null, sides = duo ? new Set(duo).size : this.opts.mode === 'coop' ? total - this.members.length + 1 : total, team = (i: number, bot: boolean) => (duo ? duo[i] : this.opts.mode === 'coop' && !bot ? 1 : 10 + i);
    // 队友出生在一起，其余人沿地图边缘均匀分布
    const spot = new Map<number, number>(), order = w.spawns.map((_, i) => i).sort((a, b) => Math.atan2(w.spawns[a].x, w.spawns[a].z) - Math.atan2(w.spawns[b].x, w.spawns[b].z)); let used = 0;
    const place = (t: number) => { let s = spot.get(t); if (s === undefined) { s = used++; spot.set(t, s); } const p = w.spawns[order[(k + Math.round((s * order.length) / Math.max(1, sides))) % order.length]]; return w.nav.randomNear(p.x, p.z, 0, 2.5) ?? p; };
    this.agents.forEach(a => a.f.dispose()); this.agents = []; w.physics.step(); // 墙体不会动，每局整理一次就够；逐帧步进会占掉大半 CPU
    this.members.forEach((m, i) => {
      const load = this.drill ? structuredClone(m.profile.load) : beginRaid(m.profile); if (!this.drill) this.onSave(m); const t = team(i, false), p = this.drill ? w.dropSites[0] : place(t), f = new Fighter(w, m.profile.hero), a = new Agent(this.uid++, this.call(m), t, f, m); m.agent = a; m.score = null;
      this.equip(a, load.c, load.armor, load.pack, this.drill ? load.bag : [...load.bag, ...supplies(m.profile)], p, load.r); a.jobs = this.drill ? [] : this.pickJobs(jobCount(m.profile)); a.rerolls += (m.profile.talents.choice ?? 0) + (a.ml >= 10 ? 1 : 0); if (this.drill) { a.level = 6; a.pending = 6; this.rebuild(a); a.hp = a.f.mods.hp; } a.phoenix = true; this.agents.push(a);
    });
    this.names = names; this.away = 0; this.kept = null; if (this.mate && this.kind === 'solo') { const boss = this.agents[0]; if (boss) this.addBot(boss.team, w.nav.randomNear(boss.f.pos.x, boss.f.pos.z, 1.5, 3) ?? boss.f.pos, this.mate, boss); } for (let i = this.members.length; i < total; i++) { const t = team(i, true); this.addBot(t, place(t)); }
    this.fresh = 0; this.freshLeft = this.drill ? 0 : this.opts.bots; if (this.drill) { for (const a of this.agents) this.sendStart(a); this.lobby(); return; }
    for (const z of w.lairs) { if (this.agents.some(a => Math.hypot(a.f.pos.x - z.p.x, a.f.pos.z - z.p.z) < (a.member ? PACE.clear : 20))) continue; for (const kind of z.kinds) this.spawn(kind, z.p, z.r); }
    // 禁忌遗物：放进较好的箱子，离出生点有一段路；每个真人开局会听到其中一件的传闻
    const far = (b: Box) => !this.agents.some(a => a.member && a.f.pos.distanceTo(b.center) < 42), rare = [...RELIC_IDS].sort(() => Math.random() - 0.5), spots = this.boxes.filter(b => b.info.tier >= 1 && b.info.p[1] < 2 && far(b)).sort((p, q) => q.info.tier * 0.5 + Math.random() - p.info.tier * 0.5 - Math.random()), vault: Box[] = []; for (const b of spots) if (vault.length < rare.length && !vault.some(v => v.center.distanceTo(b.center) < 26)) vault.push(b); vault.forEach((b, k) => { b.items.unshift(this.item(`r_${rare[k]}`)); b.info.empty = false; });
    for (const a of this.agents) if (a.member) a.rumor = vault.filter(b => !this.world.inLair(b.center.x, b.center.z) && !this.agents.some(x => x.rumor === b)).sort((p, q) => Math.abs(p.center.distanceTo(a.f.pos) - 90) - Math.abs(q.center.distanceTo(a.f.pos) - 90))[0] ?? null;
    const dark = [...w.broken].sort(() => Math.random() - 0.5).filter(p => !this.agents.some(a => a.member && Math.hypot(a.f.pos.x - p.x, a.f.pos.z - p.z) < PACE.clear)); for (const p of dark.slice(0, 4)) { const a = Math.random() * 6.28; this.spawn('lure', { x: p.x + Math.sin(a) * 0.42, z: p.z + Math.cos(a) * 0.42 }, 0, 0).yaw = a; } // 紧贴坏掉的灯柱
    for (const a of this.agents) if (a.member) this.sendStart(a);
    this.lobby();
  }
  /** 每局两条委托；“弑神者”较少出现 */
  private pickJobs(n: number): JobState[] { const pool = JOB_IDS.filter(j => j !== 'boss' || Math.random() < 0.35).sort(() => Math.random() - 0.5); return pool.slice(0, n).map(id => ({ id, n: 0, done: false })); }
  private sendRumor(a: Agent) { const it = a.rumor?.items.find(i => ITEMS[i[1]].kind === 'relic'); a.send({ t: 'rumor', r: a.rumor && it ? { x: a.rumor.info.p[0], z: a.rumor.info.p[2], id: it[1] } : null }); }
  private job(a: Agent, id: JobState['id'], n = 1) { const j = a.jobs.find(x => x.id === id); if (!j || j.done) return; j.n += n; if (j.n >= JOBS[id].need) { j.done = true; a.send({ t: 'note', m: `委托完成：${JOBS[id].name}（活着回去才能领赏）`, c: '#e8c06b', big: true }); } a.send({ t: 'jobs', j: a.jobs }); }
  private addBot(team: number, p: { x: number; z: number }, hero: HeroId = HERO_IDS[Math.floor(Math.random() * HERO_IDS.length)], leader: Agent | null = null) {
    const f = new Fighter(this.world, hero), name = this.names.shift() ?? '无名氏', a = new Agent(this.uid++, name, team, f, null), d = this.opts.diff, charm = () => (Math.random() < [0.2, 0.5, 0.9][d] ? CHARM_IDS[Math.floor(Math.random() * CHARM_IDS.length)] + Math.min(3, Math.floor(Math.random() * (d + 1))) : null); this.names.push(name);
    this.equip(a, [charm(), charm()], d === 0 ? null : d === 1 ? (Math.random() < 0.5 ? 'armor1' : null) : Math.random() < 0.6 ? 'armor2' : 'armor1', null, ['medkit', 'tonic'], p); a.phoenix = true; this.agents.push(a); a.brain = new Brain(this, a, leader ? 2 : d); a.leader = leader; this.autoPick(a); return a;
  }
  /** 搭档：走散了会赶上来，倒下 40 秒后带着原来的契约归队 */
  private escort() {
    if (!this.mate) return; const a = this.agents.find(x => x.leader), boss = a?.leader ?? this.agents.find(x => x.member) ?? null; if (!boss?.alive) return; const hidden = () => { for (let i = 0; i < 12; i++) { const p = this.world.nav.randomNear(boss.f.pos.x, boss.f.pos.z, 7, 16); if (p && !this.world.sees(boss.f.eye(), new V(p.x, 1.5, p.z))) return p; } return null; };
    if (a?.alive) { this.kept = { augs: a.augs, level: a.level }; const d = a.f.pos.distanceTo(boss.f.pos); if (a.sinceHit > 6) { a.hp = Math.min(a.f.mods.hp, a.hp + 14 * STEP); a.san = Math.max(a.san, 60); } if (d > 38 && this.ticks % 60 === 0) { const p = hidden(); if (p) { a.f.teleport(p.x, 0.05, p.z); a.track.length = 0; } } this.away = 0; return; }
    if ((this.away += STEP) < 40 || this.ticks % 30) return; const p = hidden(); if (!p) return; this.away = 0; this.agents = this.agents.filter(x => x !== a || (a.f.dispose(), false)); const b = this.addBot(boss.team, p, this.mate, boss); if (this.kept) { b.level = this.kept.level; b.augs = new Set(this.kept.augs); b.pending = 0; this.rebuild(b); b.hp = b.f.mods.hp; } this.field({ t: 'agentAdd', a: { id: b.id, name: b.name, hero: b.f.hero, team: b.team, bot: true, ml: 0 } }); boss.send({ t: 'note', m: `${b.name} 跟上来了`, c: '#9fd0e0' });
  }
  /** 有 AI 调查员出局后，从远离所有人的地图边缘补充新的 */
  private reinforce() {
    if (this.freshLeft <= 0 || this.left < 200 || this.living.filter(a => a.brain && !a.leader).length >= this.opts.bots || (this.fresh += STEP) < 35) return; this.fresh = 0;
    const p = this.world.spawns.map(s => ({ s, d: Math.min(...this.living.map(a => Math.hypot(a.f.pos.x - s.x, a.f.pos.z - s.z))) })).sort((x, y) => y.d - x.d)[0]; if (p.d < 28) return;
    this.freshLeft--; const a = this.addBot(1000 + this.uid, p.s); this.field({ t: 'agentAdd', a: { id: a.id, name: a.name, hero: a.f.hero, team: a.team, bot: true, ml: 0 } }); this.field({ t: 'note', m: `${a.name} 走进了雾里`, c: '#cfe3f2' });
  }
  private equip(a: Agent, c: [string | null, string | null], armor: string | null, pack: string | null, bag: string[], p: { x: number; z: number }, relic: string | null = null) {
    a.gear = { c: [...c], armor, pack, r: relic }; a.bag = bag.map(i => this.item(i)); a.armor = a.armorMax = armor ? ITEMS[armor].power! : 0;
    const t = a.member?.profile.talents ?? {}, m = buildMods(a.f.hero, a.augs, t, a.gear, a.level, a.ml); a.f.reset(p.x, p.z, m, (t.ultstart ?? 0) * 0.1 + (a.ml >= 9 ? 0.1 : 0)); a.f.fury = 0; a.sets = countSchools(a.augs); a.hp = m.hp; a.shield = m.shield;
  }
  private sendStart(a: Agent) {
    a.send({ t: 'start', ml: a.ml, q: a.lastQ, tal: a.member?.profile.talents ?? {}, id: a.id, hero: a.f.hero, x: a.f.pos.x, z: a.f.pos.z, solo: this.kind === 'solo', drill: this.drill, mode: this.opts.mode, wait: Math.max(0, this.wait), ext: this.extracts, boxes: this.boxes.map(b => b.info), walls: this.walls.map(w => this.wallInfo(w, a)), zones: this.zones.map(z => this.zoneInfo(z, a)),
      agents: this.agents.filter(x => x.alive || x === a).map((x): AgentInfo => ({ id: x.id, name: x.name, hero: x.f.hero, team: x.team, bot: !x.member, ml: x.ml })) });
    this.sendInv(a); this.sendAug(a); a.send({ t: 'jobs', j: a.jobs }); this.sendRumor(a); if (this.threat) a.send({ t: 'threat', n: this.threat });
  }
  private finish() {
    this.last = this.agents.map(a => { const s: Score = { name: a.name, hero: a.f.hero, bot: !a.member, out: a.state === 'out', value: a.state === 'out' ? a.value : 0, kills: a.kills }; if (a.member) a.member.score = s; return s; }).sort((a, b) => +b.out - +a.out || b.value - a.value || b.kills - a.kills);
    this.phase = 'lobby'; this.agents.forEach(a => a.f.dispose()); this.agents = []; this.monsters = []; for (const m of [...this.members]) { m.agent = null; if (!m.online) this.members.splice(this.members.indexOf(m), 1); }
    if (this.kind === 'quick') this.auto = 25; this.lobby();
  }

  // ---------- 消息 ----------
  handle(m: Member, msg: C2S) {
    const a = m.agent;
    if (msg.t === 'start') { if (this.members[0] === m) this.start(); return; }
    if (msg.t === 'side') { if (this.phase === 'lobby' && Number.isInteger(msg.n) && msg.n >= 0 && msg.n < MATCH.sides && m.side !== msg.n && this.crew(msg.n) < 2) { m.side = msg.n; this.lobby(); } return; }
    if (msg.t === 'opts') { if (this.members[0] === m && this.kind === 'private' && this.phase === 'lobby' && msg.o && ['ffa', 'duo', 'coop'].includes(msg.o.mode)) { this.opts = { mode: msg.o.mode, bots: clamp(Math.floor(+msg.o.bots || 0), 0, MATCH.maxAgents - 1), diff: clamp(Math.floor(+msg.o.diff || 0), 0, 2), open: msg.o.open !== false }; this.lobby(); } return; }
    if (msg.t === 'pause') { if (this.kind === 'solo') this.paused = !!msg.on; return; }
    if (!a?.alive || this.phase !== 'play') return;
    switch (msg.t) {
      case 'cmd': this.enqueue(a, msg.c); break; case 'quit': this.eliminate(a, null, '放弃了行动'); break;
      case 'open': this.open(a, msg.id); break; case 'close': a.open = null; break; case 'take': this.take(a, msg.u); break; case 'use': this.use(a, msg.u); break; case 'drop': this.toss(a, msg.u); break;
      case 'pick': this.pick(a, msg.i); break; case 'reroll': if (a.pending > 0 && a.rerolls > 0) { a.rerolls--; a.choices = offer(a.augs, a.level, a.choices, a.f.hero); this.sendAug(a); } break;
    }
  }
  private enqueue(a: Agent, c: Cmd) {
    if (!c || ![c.q, c.x, c.z, c.a, c.p, c.b, c.r].every(n => typeof n === 'number' && Number.isFinite(n))) return;
    if (!Number.isInteger(c.q) || c.q <= a.lastQ || c.q > a.lastQ + 1000) return;
    a.lastQ = c.q; a.queue.push({ q: c.q, x: clamp(c.x, -1, 1), z: clamp(c.z, -1, 1), a: c.a, p: clamp(c.p, -1.54, 1.54), b: c.b & 8191, r: c.r }); if (a.queue.length > 30) a.queue.shift();
  }

  // ---------- 契约与等级 ----------
  private sendAug(a: Agent) { if (a.pending > 0 && !a.choices.length) a.choices = offer(a.augs, a.level, [], a.f.hero); a.send({ t: 'aug', lv: a.level, own: [...a.augs], pending: a.pending, choices: a.choices, rerolls: a.rerolls }); }
  private gainXp(a: Agent, n: number) { if (this.drill) return; a.xp += n * a.f.mods.xp; let up = false; while (a.xp >= xpNeed(a.level)) { a.xp -= xpNeed(a.level); a.level++; up = true; a.hp = Math.min(a.f.mods.hp, a.hp + 30); if (a.augs.size + a.pending < AUGMENTS.length / 2) a.pending++; const d = HEROES[a.f.hero]; if (a.level === GROW.skillAt) a.send({ t: 'note', m: `技能解锁：${d.skill.name}（按 E）`, c: '#ffe0a0', big: true }); if (a.level === GROW.ultAt) a.send({ t: 'note', m: `大招解锁：${d.ult.name}（按 R）`, c: '#ffe0a0', big: true }); } if (up) { this.rebuild(a); if (a.brain) this.autoPick(a); else this.sendAug(a); } }
  private autoPick(a: Agent) { while (a.pending > 0) { a.choices = offer(a.augs, a.level, [], a.f.hero); const n = a.choices.map(id => { const s = augment(id).school; return (!s ? 0.2 : s === NATIVE[a.f.hero] ? (a.sets[s] < 2 ? 0.7 : 0.3) : 0.8 + a.sets[s] * 0.7) + Math.random() * 1.2; }); this.pick(a, n.indexOf(Math.max(...n))); } }
  pick(a: Agent, i: number) { const id = Number.isInteger(i) ? a.choices[i] : undefined; if (a.pending <= 0 || !id) return; a.pending--; a.choices = []; a.augs.add(augment(id).id); this.rebuild(a); this.sendAug(a); }
  private rebuild(a: Agent) {
    const f = a.f, o = f.mods, m = buildMods(f.hero, a.augs, a.member?.profile.talents ?? {}, a.gear, a.level, a.ml); f.mods = m; a.sets = countSchools(a.augs);
    if (m.hp > o.hp) a.hp += m.hp - o.hp; a.hp = Math.min(a.hp, m.hp); if (m.shield > o.shield) a.shield += m.shield - o.shield; a.shield = Math.min(a.shield, m.shield);
    f.skill += Math.max(0, m.skillMax - o.skillMax); this.sendInv(a);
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
    if (b.fresh) { b.fresh = false; if (a.augs.has('nose')) b.items.push(this.item(rollLoot(b.info.tier, 1)[0])); this.gainXp(a, b.info.kind === 2 ? 70 : 15 + b.info.tier * 10); }
    this.sendBox(b); this.sound(a, 'search', b.center, 16, 900);
  }
  take(a: Agent, u: number) {
    const b = a.open; if (!b) return; const i = b.items.findIndex(x => x[0] === u); if (i < 0 || i >= b.revealed) return; // 已被别人拿走或还没搜出来
    const it = b.items[i], d = ITEMS[it[1]], auto = (d.kind === 'armor' && !a.gear.armor) || (d.kind === 'pack' && !a.gear.pack) || (d.kind === 'relic' && !a.gear.r) || (d.kind === 'charm' && a.gear.c.includes(null)); // 有空位就直接穿上
    if (!auto && this.used(a) + d.size > a.cap) { a.send({ t: 'note', m: '背包空间不足', c: '#ff8a7a' }); return; }
    b.items.splice(i, 1); b.revealed--; a.bag.push(it); if (d.kind === 'relic') for (const x of this.agents) if (x.rumor === b) { x.rumor = null; this.sendRumor(x); if (x !== a) x.send({ t: 'note', m: `有人先一步拿走了${d.name}`, c: '#e09070' }); } if (auto) this.use(a, u); else this.sendInv(a); this.sendBox(b);
  }
  /** 使用或穿戴背包里的物品 */
  use(a: Agent, u: number) {
    const i = a.bag.findIndex(x => x[0] === u); if (i < 0) return; const it = a.bag[i], d = ITEMS[it[1]], g = a.gear, back = (id: string | null, dur?: number) => { if (id) a.bag.push(dur === undefined ? this.item(id) : [this.uid++, id, dur]); };
    if (d.kind === 'med' || d.kind === 'tonic') { this.medicate(a, d.kind); return; } if (d.kind === 'loot') return;
    if (d.kind === 'pack') { const cap = a.cap - (g.pack ? ITEMS[g.pack].power! : 0) + d.power!, old = g.pack; if (this.used(a) - d.size + (old ? ITEMS[old].size : 0) > cap) { a.send({ t: 'note', m: '换包后装不下现有物品', c: '#ff8a7a' }); return; } a.bag.splice(i, 1); g.pack = it[1]; back(old); this.rebuild(a); return; }
    if (d.kind === 'relic') { a.bag.splice(i, 1); back(g.r); g.r = it[1]; a.relicT = Math.max(a.relicT, 3); a.gateT = 0; a.san = Math.min(a.san, a.sanMax); this.sendInv(a); return; }
    if (d.kind === 'charm') { const s = !g.c[0] ? 0 : !g.c[1] ? 1 : ITEMS[g.c[0]].rarity <= ITEMS[g.c[1]].rarity ? 0 : 1, old = g.c[s]; a.bag.splice(i, 1); g.c[s] = it[1]; back(old); this.rebuild(a); return; } // 自动替换品质较低的那枚
    a.bag.splice(i, 1); const old = g.armor, dur = Math.round(a.armor); g.armor = it[1]; a.armorMax = d.power!; a.armor = it[2] ?? d.power!; back(old, dur); this.sendInv(a);
  }
  private toss(a: Agent, u: number) {
    const i = a.bag.findIndex(x => x[0] === u); if (i < 0) return; const [it] = a.bag.splice(i, 1);
    if (a.open) { a.open.items.splice(a.open.revealed++, 0, it); this.sendBox(a.open); } else this.spill('丢弃的物资', 0, a.f.pos, [it]); this.sendInv(a);
  }
  private medicate(a: Agent, k: 'med' | 'tonic') {
    if (a.medT > 0 || !a.bag.some(i => ITEMS[i[1]].kind === k) || (k === 'med' ? a.hp >= a.f.mods.hp : a.san >= a.sanMax)) return; if (k === 'med' && a.relic === 'mask') { a.send({ t: 'note', m: '面具不允许你疗伤', c: '#e09070' }); return; }
    a.medKind = k; a.medT = a.medMax = (k === 'med' ? PLAYER.medTime : PLAYER.tonicTime) * a.f.mods.medTime;
  }

  // ---------- 战斗 ----------
  private rewind(track: Track[], now: THREE.Vector3, ts: number): THREE.Vector3 {
    if (!track.length) return now; for (let i = track.length - 1; i > 0; i--) if (track[i - 1].ts <= ts) { const a = track[i - 1], b = track[i]; return a.p.clone().lerp(b.p, clamp((ts - a.ts) / (b.ts - a.ts), 0, 1)); } return track[0].p;
  }
  private blockedBy(team: number, o: THREE.Vector3, d: THREE.Vector3, max: number) { let t = max, wall: Wall | null = null; for (const w of this.walls) if (w.team !== team) { const h = rayWall(w.p, w.yaw, o, d); if (h !== null && h < t) { t = h; wall = w; } } return wall ? { t, wall } : null; }
  private hitWall(w: Wall, n: number) { w.hp -= n; this.field({ t: 'wallSet', id: w.id, hp: Math.max(0, w.hp / WALL.hp) }); }
  private damageMul(a: Agent, o: { hp: number; max: number; full: boolean }) {
    const h = (i: AugId) => a.augs.has(i); return a.f.mods.dmg * levelPower(a.level) * (this.zones.some(z => z.k === 'light' && z.team === a.team && z.by.augs.has('l_sanct') && z.p.distanceTo(a.f.pos) < z.r) ? 1.25 : 1) * (1 + ((100 - a.san) / 100) * SANITY.power) * (h('greed') ? 1 + Math.min(0.5, (a.value / 500) * 0.05) : 1) * (h('execute') && o.hp < o.max * 0.35 ? 1.5 : 1) * (h('first') && o.full ? 1.4 : 1) * (h('abyss') && a.san < 50 ? 1.3 : 1) * (a.relic === 'tide' ? (this.world.lit(a.f.pos.x, a.f.pos.z) ? 0.75 : 1.4) : 1);
  }
  private foesOf(team: number) { return [...this.living.filter(x => x.team !== team).map(x => ({ x: x as Unit, p: x.f.pos, c: x.f.chest(), s: 1, h: x.f.tall })), ...(team === -1 ? [] : this.monsters.map(m => ({ x: m as Unit, p: m.pos, c: m.chest, s: m.def.scale as number, h: 1.85 })))]; }
  private push(x: Unit, dx: number, dz: number, v: number, by: Agent | null, up = 0) { if (x instanceof Monster) { x.push(dx, dz, v); return; } const l = Math.hypot(dx, dz) || 1; x.f.vel.set((dx / l) * v, Math.max(x.f.vel.y, up || v * 0.22), (dz / l) * v); x.f.grounded = false; x.f.jetT = 0.35; if (by && v > 9) x.slam = { by, t: 0.5 }; }
  private stagger(x: Unit, t: number) { if (x instanceof Monster) x.stagger(t); else x.f.stunT = Math.max(x.f.stunT, t); }

  /** 近战命中：按出手者画面里的目标位置判定（延迟补偿），可同时命中多个 */
  private swing(a: Agent, c: Cmd, k: number) {
    const f = a.f, s = SWINGS[f.hero as 'warden' | 'rivet'][k], eye = f.eye(), ts = clamp(c.r, this.time - MATCH.rewind, this.time), reach = s.reach * f.mods.reach, hits: [number, number, number, number, number][] = []; let blocked = false;
    for (const w of this.walls) if (w.team !== a.team) { const t = rayWall(w.p, w.yaw, eye, f.forward()); if (t !== null && t < reach) { this.hitWall(w, s.dmg); blocked = true; hits.push([...v3(eye.clone().addScaledVector(f.forward(), t)), s.dmg, 3]); } }
    if (!blocked) for (const t of this.foesOf(a.team)) {
      const p = this.rewind(t.x.track, t.p, ts); if (!inSwing(eye, f.yaw, f.pitch, p, t.s, reach, s.arc) || !this.world.sees(eye, t.c)) continue; const hit = (hits: [number, number, number, number, number][]) => { const r = this.strike(a, t.x, s.dmg), at = v3(t.c.clone().lerp(eye, 0.25)); hits.push([...at, Math.round(r.n), r.dead ? 2 : r.guard ? 3 : k === 2 ? 1 : 0]); if (r.guard) return;
      if (f.mods.twin && !r.dead) { const e = this.strike(a, t.x, s.dmg * 0.4); hits.push([...at, Math.round(e.n), e.dead ? 2 : 0]); } if (s.push && !r.dead) this.push(t.x, t.p.x - f.pos.x, t.p.z - f.pos.z, s.push * 1.6, null); if (!r.dead) this.stagger(t.x, t.x instanceof Monster ? (f.hero === 'rivet' ? 0.35 : k === 2 ? 0.3 : 0.12) : 0); };
      const x = t.x; if (x instanceof Agent && x.member && x.f.hero === 'warden' && !x.f.parrying) this.defer(x, 0, () => { if (!x.alive || !a.alive) return; const late: typeof hits = []; hit(late); if (late.length) a.send({ t: 'hit', hits: late }); }); else hit(hits);
    }
    if (hits.length) a.send({ t: 'hit', hits }); this.noise(a, 12); this.sound(a, 'melee', f.pos, 34);
    if (a.augs.has('w_wave') && k === 2) this.loose(a, 5, eye.clone().addScaledVector(f.forward(), 0.9), f.forward(), 19, 0.74, 72, 0, { pierce: new Set() });
    if (a.augs.has('r_quake') && ++a.blows % 3 === 0) { const p = f.pos.clone().addScaledVector(f.forward().setY(0).normalize(), 1.8); p.y += 0.6; this.blast(a, p, 5, 72, 'slam'); }
  }
  /** 放出一枚不经客户端预测的弹道，所有人都由服务器通知 */
  private loose(a: Agent, k: OrbKind, p: THREE.Vector3, d: THREE.Vector3, speed: number, life: number, dmg: number, turn: number, o: { pierce?: Set<number>; child?: boolean; tg?: number }) { const b: Orb = { n: this.uid++, k, team: a.team, by: a, mon: null, p, d: d.clone().normalize(), speed, life, dmg, turn, tg: o.tg ?? 0, pierce: o.pierce, child: o.child }; this.orbs.push(b); this.field({ t: 'orb', n: b.n, id: a.id, k, p: v3(p), v: v3(b.d.clone().multiplyScalar(speed)), tg: b.tg }); }
  /** 直线弹道的起手：k 1 普攻 2 三重低语 */
  private cast(a: Agent, c: Cmd, k: number) {
    const f = a.f, lamp = f.hero === 'lantern', S = lamp ? SPELL.lantern : SPELL.binder, base = f.forward(), n = f.mods.twin ? 2 : 1, up = new V(0, 1, 0), eye = f.eye(), tg = this.homing(a, eye, base);
    for (let i = 0; i < n; i++) { const off = (k === 2 ? (f.queue - (f.mods.volley - 1) / 2) * 0.05 : 0) + (n > 1 ? (i - 0.5) * 0.05 : 0), o: Orb = { n: a.id * 1e7 + (c.q % 1e6) * 4 + i, k: lamp ? 2 : k === 2 ? 1 : 0, team: a.team, by: a, mon: null, p: eye.clone().addScaledVector(base, 0.5), d: base.clone().applyAxisAngle(up, off), speed: S.speed * f.mods.reach, life: S.life, dmg: k === 2 ? SPELL.whisper.dmg : S.dmg, turn: k === 2 ? S.turn * 1.6 : S.turn, tg }; this.orbs.push(o); this.field({ t: 'orb', n: o.n, id: a.id, k: o.k, p: v3(o.p), v: v3(o.d.clone().multiplyScalar(o.speed)), tg }, a); }
    this.field({ t: 'act', id: a.id, k: 'cast', n: k }, a); this.noise(a, 20); this.sound(a, 'spell', f.pos, 46);
  }
  private homing(a: Agent, eye: THREE.Vector3, f: THREE.Vector3) { let best = 0, bs = 0.985; for (const t of this.foesOf(a.team)) { if (t.x instanceof Agent && t.x.f.cloakT > 0) continue; const d = t.c.clone().sub(eye), l = d.length(); if (l > 45) continue; const s = d.dot(f) / l; if (s > bs && this.world.sees(eye, t.c)) { bs = s; best = t.x.id; } } return best; }
  private unit(id: number): Unit | null { return this.agents.find(a => a.id === id && a.alive) ?? this.monsters.find(m => m.id === id) ?? null; }
  private moveOrbs() {
    const to = new V(), flying = this.orbs; this.orbs = []; // 命中时可能放出新的弹道，不能边遍历边改同一个数组
    const keep = flying.filter(o => {
      o.life -= STEP; const t = o.tg ? this.unit(o.tg) : null; if (t && o.turn > 0) { to.copy(t instanceof Agent ? t.f.chest() : t.chest).sub(o.p).normalize(); if (to.dot(o.d) > (o.child ? -0.9 : 0.2)) o.d.lerp(to, Math.min(1, o.turn * STEP * 2.2)).normalize(); }
      let len = o.speed * STEP; const wall = this.world.ray(o.p, o.d, len), w = this.blockedBy(o.team, o.p, o.d, wall?.t ?? len); let who: Unit | null = null; if (wall) len = wall.t; if (w) len = Math.min(len, w.t);
      if (o.pierce && o.by) { for (const f of this.foesOf(o.team)) { if (o.pierce.has(f.x.id) || rayBody(f.p, f.s, o.p, o.d, 0.75, f.h) === null || rayBody(f.p, f.s, o.p, o.d, 0.75, f.h)! > len) continue; o.pierce.add(f.x.id); const e = this.strike(o.by, f.x, o.dmg, o.p); o.by.send({ t: 'hit', hits: [[...v3(f.c), Math.round(e.n), e.dead ? 2 : e.guard ? 3 : 1]] }); } o.p.addScaledVector(o.d, len); if (!wall && !w && o.life > 0) return true; if (w && !wall) this.hitWall(w.wall, o.dmg); this.field({ t: 'orbEnd', n: o.n, p: v3(o.p) }); return false; }
      for (const f of this.foesOf(o.team)) { const h = rayBody(f.p, f.s, o.p, o.d, 0.12, f.h); if (h !== null && h <= len) { len = h; who = f.x; } } if (o.k === 2 && o.by) for (const x of this.living) if (x.team === o.team && x !== o.by && x.hp < x.f.mods.hp) { const h = rayBody(x.f.pos, 1, o.p, o.d, 0.2); if (h !== null && h <= len) { len = h; who = x; } }
      o.p.addScaledVector(o.d, len); if (!who && !wall && !w && o.life > 0) return true; const at = v3(o.p), end = () => this.field({ t: 'orbEnd', n: o.n, p: at });
      if (!who) { if (w && !wall) this.hitWall(w.wall, o.dmg); end(); return false; }
      if (who instanceof Agent && who.team === o.team) { who.hp = Math.min(who.f.mods.hp, who.hp + o.dmg); o.by!.send({ t: 'hit', hits: [[...at, Math.round(o.dmg), 4]] }); who.send({ t: 'fx', k: 'heal', p: at, id: who.id }); end(); return false; }
      const foe = who; if (foe instanceof Agent && foe.f.hero === 'warden' && foe.member && !foe.f.parrying) { this.defer(foe, 0, () => { if (foe.alive && this.land(o, foe)) this.orbs.push(o); }); return false; } return this.land(o, foe);
    }); this.orbs = [...keep, ...this.orbs];
  }
  /** 弹道打在敌人身上；返回 true 表示被弹回，继续飞行 */
  private land(o: Orb, who: Unit): boolean {
      const at = v3(o.p), src = o.by ?? o.mon, end = () => this.field({ t: 'orbEnd', n: o.n, p: at });
      if (who instanceof Agent && this.guard(who, o.p) === 2) { o.team = who.team; o.by = who; o.mon = null; if (src) o.d.copy(src instanceof Agent ? src.f.chest() : src.chest).sub(o.p).normalize(); else o.d.negate(); o.tg = src?.id ?? 0; o.turn = 0.8; o.life = 1.6; o.dmg *= 1.5; o.speed *= 1.25; o.n = this.uid++; end(); this.field({ t: 'fx', k: 'parry', p: at, id: who.id }); this.field({ t: 'orb', n: o.n, id: who.id, k: o.k, p: at, v: v3(o.d.clone().multiplyScalar(o.speed)), tg: o.tg }); return true; } // 弹回法术
      if (o.by) { const r = this.strike(o.by, who, o.dmg, o.p); o.by.send({ t: 'hit', hits: [[...at, Math.round(r.n), r.dead ? 2 : r.guard ? 3 : o.k === 1 ? 1 : 0]] }); if (!r.dead) this.stagger(who, who instanceof Monster ? 0.1 : 0); this.after(o, who); } else if (who instanceof Agent && o.mon) { this.hurt(who, o.dmg, o.p, null, o.mon); this.scare(who, o.k === 4 ? 6 : 3); } end(); return false;
  }
  /** 觉醒对法术命中的改造：分裂虚空、爆燃 */
  private after(o: Orb, who: Unit) {
    const a = o.by!; if (!a.alive || o.child) return; const near = (r: number) => this.foesOf(a.team).filter(t => t.x !== who && t.c.distanceTo(o.p) < r && this.world.sees(o.p, t.c)).sort((x, y) => x.c.distanceTo(o.p) - y.c.distanceTo(o.p));
    if (a.augs.has('b_split') && o.k < 2) { const list = near(12), side = new V(-o.d.z, 0.15, o.d.x), at = o.p.clone().addScaledVector(o.d, -0.7); for (const s of [1, -1]) this.loose(a, 0, at.clone().addScaledVector(side, s * 0.4), side.clone().multiplyScalar(s).addScaledVector(o.d, -0.2), 20, 1, o.dmg * 0.55, 7, { child: true, tg: (list[s > 0 ? 0 : 1] ?? list[0])?.x.id ?? who.id }); }
    if (a.augs.has('l_flare') && o.k === 2) { this.field({ t: 'boom', p: v3(o.p), r: 3.5, k: 'flare' }); const hits: [number, number, number, number, number][] = []; for (const t of near(3.5)) { const e = this.strike(a, t.x, o.dmg * 0.6, o.p); hits.push([...v3(t.c), Math.round(e.n), e.dead ? 2 : 0]); } if (hits.length) a.send({ t: 'hit', hits }); }
  }
  /** 挨打一方看到的画面比服务器晚一个往返延迟：等他当时的输入到了再结算，看准了格挡就算数。extra 是画面额外落后的毫秒数 */
  private defer(x: Agent, extra: number, run: () => void) { const ms = x.member?.online ? Math.min(PARRY.maxDelay * 1000, x.ping + extra) : 0; if (ms < STEP * 1000) run(); else this.later.push({ at: this.time + ms, run }); }
  private settleHits() { if (!this.later.length) return; const due = this.later.filter(q => q.at <= this.time); if (!due.length) return; this.later = this.later.filter(q => q.at > this.time); for (const q of due) q.run(); }
  /** 0 未格挡 1 格挡 2 弹反 */
  private guard(x: Agent, from: THREE.Vector3): 0 | 1 | 2 { if (!x.f.blocking) return 0; const dx = from.x - x.f.pos.x, dz = from.z - x.f.pos.z, l = Math.hypot(dx, dz) || 1; if ((-dx * Math.sin(x.f.yaw) - dz * Math.cos(x.f.yaw)) / l < 0.15) return 0; return x.f.parrying ? 2 : 1; }
  private strike(a: Agent, x: Unit, base: number, from?: THREE.Vector3): { n: number; dead: boolean; guard: boolean } {
    a.hits++; a.exposed = 8; const echo = !this.nested; base *= Reactor.bonus(a, x); if (echo) base *= this.windup(a, x); let res: { n: number; dead: boolean; guard: boolean };
    if (x instanceof Agent) { if (!x.alive) return { n: 0, dead: false, guard: false }; const m = x.f.mods, g = this.guard(x, from ?? a.f.pos), n = base * (a.member ? 1 : !x.member ? 0.55 : this.rival) * this.damageMul(a, { hp: x.hp, max: m.hp, full: x.hp >= m.hp && x.shield >= m.shield }), dealt = this.hurt(x, n, from ?? a.f.pos, a, null); this.reward(a, dealt, x); res = { n: g === 2 || (x.invul > 0 && !dealt) ? 0 : g ? n * 0.3 : n, dead: !x.alive, guard: g > 0 }; if (a.augs.has('frost')) x.f.slowT = 1.5; }
    else { if (x.hp <= 0) return { n: 0, dead: false, guard: false }; const sneak = x.unaware && !this.nested; if (sneak) { base *= (from ? STEALTH.spell : STEALTH.melee) * a.f.mods.sneak; a.send({ t: 'fx', k: 'sneak', p: v3(x.chest), id: a.id }); this.job(a, 'sneak'); } else if (x.tiredT > 0.25 && !this.nested) { base *= 1.45; a.send({ t: 'fx', k: 'open', p: v3(x.chest), id: a.id }); } const n = base * this.damageMul(a, { hp: x.hp, max: x.maxHp, full: x.hp >= x.maxHp }); this.reward(a, Math.min(n, x.hp), x); x.hp -= n; x.provoke(a.id, a.f.eye()); if (a.augs.has('frost')) x.slowT = 1.5; if (x.hp <= 0) this.slay(x, a); res = { n, dead: x.hp <= 0, guard: false }; }
    if (echo && a.alive && !res.guard) this.marks.hit(a, x);
    if (echo && a.alive) { this.nested = true; const c = x instanceof Agent ? x.f.chest() : x.chest;
      if (a.augs.has('chain') && a.hits % 4 === 0) { const near = this.foesOf(a.team).filter(f => f.x !== x && f.c.distanceTo(c) < 10 && this.world.sees(c, f.c)).sort((p, q) => p.c.distanceTo(c) - q.c.distanceTo(c)).slice(0, 2); for (const f of near) { this.field({ t: 'chain', a: v3(c), b: v3(f.c) }); const k = this.strike(a, f.x, base * 0.6); a.send({ t: 'hit', hits: [[...v3(f.c), Math.round(k.n), k.dead ? 2 : 0]] }); } }
      if (a.augs.has('tentacle') && a.hits % 6 === 0) this.addZone('tent', a, new V(c.x, this.floorAt(c), c.z), 2.4, 1.6); this.nested = false; }
    return res;
  }
  /** 蓄好的一击：以血还血、影袭、高压。返回伤害倍率 */
  private windup(a: Agent, x: Unit): number {
    let k = 1; const say = (n: string, c: string) => a.send({ t: 'pop', m: n, c }); if (a.duelT > 0) { a.duelT = 0; k *= 2.2; this.marks.add(x, 'blood', a, 3); say('以血还血', '#ff6a60'); } if (a.shadowT > 0) { a.shadowT = 0; k *= 1.8; say('影袭', '#c0a0ff'); }
    if (a.charged) { a.charged = false; a.dist = 0; k *= 2; say('高压释放', '#a0e8f0'); const c = a.f.chest(); this.field({ t: 'boom', p: v3(c), r: 4.5, k: 'steam' }); for (const t of this.foesOf(a.team)) if (t.c.distanceTo(c) < 4.5) { this.push(t.x, t.p.x - a.f.pos.x, t.p.z - a.f.pos.z, 9, null, 3); this.stagger(t.x, 0.35); this.marks.add(t.x, 'steam', a, 2); } } return k;
  }
  /** 印记与反应 */
  private readonly marks = new Reactor({
    foes: team => this.foesOf(team), center: x => (x instanceof Agent ? x.f.chest() : x.chest), alive: x => (x instanceof Agent ? x.alive : x.hp > 0), life: x => (x instanceof Agent ? x.hp / x.f.mods.hp : x.hp / x.maxHp), sees: (p, q) => this.world.sees(p, q),
    harm: (by, x, n) => { if (x instanceof Agent) { if (!x.alive) return 0; const d = this.hurt(x, n * (by.member ? 1 : !x.member ? 0.55 : this.rival), by.f.pos, by, null, true); this.reward(by, d, x); return d; } if (x.hp <= 0) return 0; this.reward(by, Math.min(n, x.hp), x); x.hp -= n; x.provoke(by.id, by.f.eye()); if (x.hp <= 0) this.slay(x, by); return n; },
    push: (x, from, v) => { const p = x instanceof Agent ? x.f.pos : x.pos; this.push(x, p.x - from.x, p.z - from.z, v, null, 3); }, stagger: (x, t) => this.stagger(x, t), root: (x, t) => { if (x instanceof Agent) x.f.rootT = Math.max(x.f.rootT, t); else x.rootT = Math.max(x.rootT, x.boss ? t * 0.3 : t); },
    bless: (by, hp, san) => { for (const a of this.living) if (a.team === by.team && a.f.pos.distanceTo(by.f.pos) < 14) { a.hp = Math.min(a.f.mods.hp, a.hp + hp); a.san = Math.min(a.sanMax, a.san + san); a.send({ t: 'fx', k: 'heal', p: v3(a.f.pos), id: a.id }); } },
    burst: (x, by, n) => { const p = v3(x instanceof Agent ? x.f.chest() : x.chest); this.field({ t: 'boom', p, r: 1.8, k: 'steam' }); by.send({ t: 'hit', hits: [[...p, Math.round(n), 1]] }); },
    tell: (k, x, by, n, combo) => { const p = v3(x instanceof Agent ? x.f.chest() : x.chest); for (const a of this.agents) if (a === by || a.team === by.team || a.f.pos.distanceTo(by.f.pos) < 60) a.send({ t: 'react', k, p, n: Math.round(n), me: a === by || (combo && a.team === by.team), co: combo }); this.sound(by, 'skill', by.f.pos, 45); },
  });
  /** AI 调查员打真人的伤害倍率 */
  private get rival() { const full = TIER_RIVAL[this.opts.diff]; return Math.min(full, RIVAL_START + ((full - RIVAL_START) * (MATCH.time - this.left)) / RIVAL_RAMP); }
  private nested = false;
  private reward(a: Agent, dealt: number, x?: Unit) { const m = a.f.mods; if (a.f.ultT <= 0) a.f.ult = Math.min(1, a.f.ult + (dealt / PLAYER.ultCharge) * m.ultRate); const k = (a.augs.has('leech') ? (x?.marks.blood.n ? 0.16 : 0.08) : 0) + (a.f.hunting ? 0.4 : 0); if (k && a.alive) a.hp = Math.min(m.hp, a.hp + dealt * k); }
  private scare(a: Agent, n: number) { a.san = Math.max(0, a.san - n * a.f.mods.calm); }
  /** 对调查员造成伤害，返回实际扣除量 */
  private hurt(x: Agent, n: number, from: THREE.Vector3, by: Agent | null, mon: Monster | null, reflect = false, why = '死于疯狂'): number {
    if (!x.alive || x.invul > 0) return 0; const g = reflect ? 0 : this.guard(x, from);
    if (g === 2) { x.send({ t: 'hurt', p: v3(from), n: 0, b: 2 }); this.field({ t: 'fx', k: 'parry', p: v3(x.f.chest()), id: x.id }); if (by && by.f.pos.distanceTo(x.f.pos) < 5) this.stagger(by, 0.75); if (mon) mon.stagger(1.4); x.f.atkCd = 0; x.f.guardCd = 0; x.f.ult = Math.min(1, x.f.ult + 0.04); if (x.augs.has('w_duel')) { x.duelT = 4; x.hp = Math.min(x.f.mods.hp, x.hp + 35); } return 0; }
    if (g) n *= 0.3; if (n > 0 && this.walls.some(w => w.team === x.team && w.by.augs.has('r_fort') && w.p.distanceTo(x.f.pos) < 6.5)) n *= 0.65; let left = n; x.sinceHit = 0; x.medT = 0; for (const k of ['shield', 'armor', 'hp'] as const) { const d = Math.min(x[k], left); x[k] -= d; left -= d; } if (this.drill && x.member) x.hp = Math.max(1, x.hp); x.send({ t: 'hurt', p: v3(from), n: Math.round(n), b: g }); if (by) x.lastFoe = by.id; else if (mon) x.lastFoe = mon.id;
    if (!reflect && x.augs.has('thorns')) { if (by) this.hurt(by, n * 0.35, x.f.pos, x, null, true); else if (mon) { mon.hp -= n * 0.35; if (mon.hp <= 0) this.slay(mon, x); } const foe = by ?? mon; if (foe) this.marks.add(foe, 'blood', x, 2); } if (x.hp > 0 && x.grit && x.hp < x.f.mods.hp * 0.3 && x.member?.profile.talents.grit) { x.grit = false; x.shield = x.f.mods.shield; x.send({ t: 'pop', m: '困兽：护盾回满', c: '#ffb070' }); } if (x.hp > 0 || !x.alive) return n - left;
    if (x.augs.has('phoenix') && x.phoenix) { x.phoenix = false; x.hp = x.f.mods.hp * 0.6; x.invul = 1.5; this.field({ t: 'fx', k: 'phoenix', p: v3(x.f.pos), id: x.id }); this.ignite(x, 7, 4); return n - left; } this.eliminate(x, by, mon ? `被${mon.def.name}撕碎` : by ? `被 ${by.name} 击倒` : why); return n - left;
  }
  private ignite(a: Agent, r: number, n: number) { for (const t of this.foesOf(a.team)) if (t.c.distanceTo(a.f.pos) < r) this.marks.add(t.x, 'fire', a, n); }
  private onKill(a: Agent, at: THREE.Vector3) {
    if (a.augs.has('frenzy')) { a.f.fury = Math.min(5, a.f.fury + 1); a.f.furyT = 12; } if (a.augs.has('w_shadow')) { a.f.shift = a.f.mods.shiftMax; a.f.shiftCd = 0; } if (a.augs.has('b_pact') && this.zones.some(z => z.k === 'tent' && z.by === a && Math.hypot(z.p.x - at.x, z.p.z - at.z) < z.r + 1)) { a.f.skill = a.f.mods.skillMax; a.f.skillCd = 0; a.send({ t: 'pop', m: '触手饱食', c: '#c090ff' }); }
    if (a.relic === 'goat' && a.alive) { a.hp = Math.min(a.f.mods.hp, a.hp + 35); a.san = Math.min(a.sanMax, a.san + 6); a.send({ t: 'fx', k: 'heal', p: v3(a.f.pos), id: a.id }); }
    if (a.f.hunting) { a.f.shift = a.f.mods.shiftMax; a.f.shiftCd = 0; } if (a.augs.has('midas')) { let id = 'gear'; while (ITEMS[id].rarity < 1) id = rollLoot(2, 1)[0]; this.spill('黄衣赠礼', 2, at.clone().add(new V(0.7, -at.y, 0.7)), [id]); }
    if (a.augs.has('boom')) this.blast(a, at, 4.5, 60, 'corpse');
  }
  private slay(m: Monster, a: Agent) {
    const i = this.monsters.indexOf(m); if (i < 0) return; this.monsters.splice(i, 1); a.mons++; this.field({ t: 'monGone', id: m.id, p: v3(m.pos), kind: MONSTER_IDS.indexOf(m.kind) }); const ids = m.boss ? [...rollLoot(3, 4), 'tome', `r_${RELIC_IDS[Math.floor(Math.random() * RELIC_IDS.length)]}`] : m.kind === 'lure' ? rollLoot(2, 3) : m.kind === 'fry' ? (Math.random() < 0.16 ? rollLoot(0, 1) : []) : Math.random() < 0.7 ? rollLoot(Math.min(2, m.def.tier + Math.floor(this.threat / 2)), 1 + m.def.tier) : [];
    this.spill(`${m.def.name}的遗骸`, m.boss ? 3 : m.def.tier, m.pos, ids); if (m.boss) this.field({ t: 'note', m: `${a.name} 放逐了修格斯！`, c: '#e8c06b', big: true }); if (m.kind === 'shog') { a.boss++; this.job(a, 'boss'); } else if (m.kind !== 'fry') this.job(a, m.kind); this.shareXp(a, m.def.xp); this.marks.spill(m, a); this.onKill(a, m.chest);
  }
  private eliminate(x: Agent, by: Agent | null, reason: string) {
    if (!x.alive) return; const pos = x.f.pos.clone(), g = x.gear; x.killer = by; if (x.member && !this.drill) { x.kept = salvage(safeRoom(x.member.profile), x.bag.map(i => i[1])); for (const id of x.kept) x.bag.splice(x.bag.findIndex(i => i[1] === id), 1); } // 保住的不会再掉在地上
    const drop: (string | Item)[] = [...x.bag, ...g.c.filter(c => c !== null), ...(g.pack ? [g.pack] : []), ...(g.r ? [g.r] : [])]; if (g.armor && x.armor > 5) drop.push([this.uid++, g.armor, Math.round(x.armor)]);
    this.settle(x, false, reason); if (by) { by.kills++; this.shareXp(by, 110); }
    this.spill(`${x.name}的遗物`, 2, new V(pos.x, Math.max(0, this.floorAt(pos)), pos.z), drop);
    for (const a of this.agents) if (a !== x) a.send({ t: 'gone', id: x.id, how: 'dead', p: v3(pos), a: by?.name ?? '', b: x.name, h: by ? by.f.hero : '', you: a === by ? 1 : 0 }); if (by) this.onKill(by, pos.clone().setY(pos.y + 1));
  }
  private floorAt(p: THREE.Vector3) { const h = this.world.ray(new V(p.x, p.y + 0.5, p.z), new V(0, -1, 0), 20); return h ? p.y + 0.5 - h.t : 0; }
  private settle(x: Agent, win: boolean, reason: string) {
    x.alive = false; x.state = win ? 'out' : 'dead'; x.open = null; x.queue = []; let s: Settle | null = null; const time = MATCH.time - this.left;
    if (win) { if ((x.gear.r || x.bag.some(i => ITEMS[i[1]].kind === 'relic'))) this.job(x, 'relic'); if (x.san < 40) this.job(x, 'brink'); if (x.kills === 0) this.job(x, 'quiet'); this.job(x, 'rich', x.value); }
    if (x.member && !this.drill) { s = endRaid(x.member.profile, { win, hero: x.f.hero, boss: x.boss, kept: x.kept, kills: x.kills, mons: x.mons, gear: x.gear, bag: x.bag.map(i => i[1]), time, jobs: x.jobs.map(j => ({ id: j.id, ok: j.done })) }); this.onSave(x.member); x.send({ t: 'profile', p: x.member.profile }); }
    x.send({ t: 'over', win, reason, items: [...x.bag.map(i => i[1]), ...(x.gear.r ? [x.gear.r] : [])], kills: x.kills, mons: x.mons, time, augs: [...x.augs], settle: s }); this.lobby();
  }
  /** 附近的队友分得六成经验 */
  private shareXp(a: Agent, n: number) { this.gainXp(a, n); for (const x of this.living) if (x !== a && x.team === a.team && x.f.pos.distanceTo(a.f.pos) < 45) this.gainXp(x, n * 0.6); }
  /** 声纹：让听得见的真人知道大致方位。只给出方向和远近，不给坐标 */
  private sound(src: Agent | Monster | null, k: EarKind, p: THREE.Vector3, r: number, gap = 400) {
    if (src instanceof Agent) { if (src.quiet && k === 'step') return; if (src.f.pos.distanceTo(p) < 2.5) { src.loudAt = this.time; src.loudR = r; } if (this.time - (src.earT[k] ?? -1e9) < gap) return; src.earT[k] = this.time; } else if (src) { src.loudAt = this.time; src.loudR = r; if (this.time - src.earT < gap) return; src.earT = this.time; }
    const from = src && (src instanceof Agent ? src.f.pos : src.pos).distanceTo(p) < 2.5 ? src.id : 0;
    for (const v of this.living) { if (!v.member || v === src || (src instanceof Agent && src.team === v.team)) continue; const dx = p.x - v.f.pos.x, dz = p.z - v.f.pos.z, d = Math.hypot(dx, dz); if (d > r || d < 0.5) continue; const [x, z, h] = this.whereabouts(v, p); v.send({ t: 'ear', s: from, k, x, z, h, d: Math.round((1 - d / r) * 4) / 4 }); }
  }
  /** 听声辨位：14 米内准确，再远只知道方向和大约几个 5 米 */
  private whereabouts(v: Agent, p: THREE.Vector3): [number, number, number] { const o = v.f.pos, dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), k = d < 14 ? 1 : (Math.round(d / 5) * 5) / d, h = p.y - o.y; return [Math.round((o.x + dx * k) * 10) / 10, Math.round((o.z + dz * k) * 10) / 10, h > 2.6 ? 1 : h < -2.6 ? -1 : 0]; }
  /** 声音响着的时候，方向要一直跟着声源走，不能停在上一声的位置 */
  private trail() {
    if (this.ticks % 7) return; for (const v of this.living) { if (!v.member?.online) continue; const l: { d: number; e: [number, number, number, number] }[] = [];
      const add = (id: number, p: THREE.Vector3, at: number, r: number, keep: number) => { if (this.time - at > keep) return; const d = Math.hypot(p.x - v.f.pos.x, p.z - v.f.pos.z); if (d < r && d > 0.5) l.push({ d, e: [id, ...this.whereabouts(v, p)] }); };
      for (const a of this.living) if (a.team !== v.team) add(a.id, a.f.pos, a.loudAt, a.loudR, a.quiet ? 0 : 600); for (const m of this.monsters) add(m.id, m.pos, m.loudAt, m.loudR, 200); if (l.length) v.send({ t: 'track', l: l.sort((p, q) => p.d - q.d).slice(0, 10).map(x => x.e) }); }
  }
  private noise(a: Agent, r: number) { if (a.quiet) r *= 0.35; for (const m of this.monsters) if (m.state === 'patrol' && Math.hypot(m.pos.x - a.f.pos.x, m.pos.z - a.f.pos.z) < r) m.alert(a.f.pos); }
  private blast(by: Agent, p: THREE.Vector3, r: number, dmg: number, k: 'corpse' | 'slam') { this.sound(by, 'skill', p, 60);
    this.field({ t: 'boom', p: v3(p), r, k }); const hits: [number, number, number, number, number][] = [];
    for (const { x, c } of this.foesOf(by.team)) { const d = c.distanceTo(p); if (d >= r || !this.world.sees(p, c)) continue; const e = this.strike(by, x, dmg * (1 - (d / r) * 0.6)); hits.push([...v3(c), Math.round(e.n), e.dead ? 2 : 0]); if (k === 'slam' && !e.dead) { this.push(x, c.x - p.x, c.z - p.z, 13, by, 8); this.stagger(x, 0.6); } }
    if (hits.length) by.send({ t: 'hit', hits });
  }

  // ---------- 技能 ----------
  private addZone(k: ZoneKind, a: Agent, p: THREE.Vector3, r: number, left: number) { const z: Zone = { id: this.uid++, k, team: a.team, by: a, p, r, left, tick: 0, age: 0 }; this.zones.push(z); for (const x of this.agents) x.send({ t: 'zone', z: this.zoneInfo(z, x) }); }
  /** 准星指向的地面位置 */
  private aimSpot(a: Agent, max: number) { const e = a.f.eye(), f = a.f.forward(), h = this.world.ray(e, f, max), p = e.addScaledVector(f, Math.max(0.5, (h?.t ?? max) - 0.4)); p.y = this.floorAt(p); return p; }
  private useSkill(a: Agent) {
    const f = a.f; this.sound(a, 'skill', f.pos, 45); this.field({ t: 'act', id: a.id, k: 'skill', n: 0 }, a);
    if (f.hero === 'warden') { a.hp = Math.max(1, a.hp - 25); a.send({ t: 'fx', k: 'mad', p: v3(f.pos), id: a.id }); }
    if (f.hero === 'rivet') { const p = f.pos.clone().add(new V(-Math.sin(f.yaw) * 2, 0, -Math.cos(f.yaw) * 2)), w: Wall = { id: this.uid++, by: a, team: a.team, p, yaw: f.yaw, hp: WALL.hp, left: WALL.time }; this.walls.push(w); for (const x of this.agents) x.send({ t: 'wall', w: this.wallInfo(w, x) }); }
    if (f.hero === 'binder') { this.scare(a, 5); const big = a.augs.has('b_pact'); this.addZone('tent', a, this.aimSpot(a, 24), 3.6 * (big ? 1.35 : 1), 3.6 * (big ? 1.6 : 1)); } if (f.hero === 'lantern') this.addZone('light', a, f.pos.clone(), 5.2, 7);
  }
  /** 主动使用执掌的遗物 */
  private useRelic(a: Agent) {
    const k = a.relic; if (!k || !RELICS[k].cd || a.relicT > 0 || a.gateT > 0) return; const f = a.f;
    if (k === 'bell') { a.relicT = RELICS.bell.cd; this.toll(f.pos.clone(), 8); }
    if (k === 'glass') { const q = a.past[0]; if (!q) return; a.relicT = RELICS.glass.cd; this.field({ t: 'act', id: a.id, k: 'shift', n: 1, p: v3(f.pos) }, a); f.teleport(q.x, q.y, q.z); f.vel.set(0, 0, 0); a.hp = Math.max(a.hp, Math.min(f.mods.hp, q.hp)); a.shield = Math.max(a.shield, Math.min(f.mods.shield, q.sh)); a.slam = null; this.scare(a, 15); a.past = []; a.send({ t: 'fx', k: 'rewind', p: v3(f.pos), id: a.id }); }
    if (k === 'key') { a.gateT = 0.01; this.noise(a, 30); for (const x of this.agents) if (x !== a && x.f.pos.distanceTo(f.pos) < 60) x.send({ t: 'note', m: '附近有人打开了一道不该存在的门', c: '#c8a0ff' }); a.send({ t: 'fx', k: 'gate', p: v3(f.pos), id: a.id }); }
  }
  /** 幻钟：持续吸引周围的怪物 */
  private toll(p: THREE.Vector3, left: number) { this.tolls.push({ p, left }); this.field({ t: 'toll', p: v3(p), left }); }
  private useUlt(a: Agent) {
    const f = a.f; this.sound(a, 'skill', f.pos, 80); if (a.augs.has('surge')) this.ignite(a, 10, 3); this.field({ t: 'fx', k: 'ult', p: v3(f.pos), id: a.id });
    if (f.hero === 'rivet') this.blast(a, f.chest(), 9, 150, 'slam'); if (f.hero === 'binder') { this.scare(a, 12); const p = this.aimSpot(a, 16); p.y += 2; this.addZone('eye', a, p, 8.5, 4); }
    if (f.hero === 'lantern') { for (const x of this.living) if (x.team === a.team && x.f.pos.distanceTo(f.pos) < 15) { x.hp = x.f.mods.hp; x.shield = x.f.mods.shield; x.san = x.sanMax; x.invul = 2; this.field({ t: 'fx', k: 'pulse', p: v3(x.f.pos), id: x.id }); } for (const m of this.monsters) if (m.pos.distanceTo(f.pos) < 13) m.stagger(2.5); }
  }
  private beam(a: Agent) {
    const e = a.f.eye(), f = a.f.forward(), S = SPELL.beam; let best: Unit | null = null, bs = 0.965, at = e; for (const x of this.living) { if (x === a || x.team !== a.team || x.hp >= x.f.mods.hp) continue; const c = x.f.chest(), d = c.clone().sub(e), l = d.length(), s = d.dot(f) / l + 0.02; if (l < S.range && s > bs && this.world.sees(e, c)) { bs = s; best = x; at = c; } } for (const t of this.foesOf(a.team)) { const d = t.c.clone().sub(e), l = d.length(), s = d.dot(f) / l; if (l < S.range && s > bs && this.world.sees(e, t.c)) { bs = s; best = t.x; at = t.c; } }
    if (!best) return; const ally = best instanceof Agent && best.team === a.team; if (ally) (best as Agent).hp = Math.min((best as Agent).f.mods.hp, (best as Agent).hp + S.heal * STEP); if (++a.beamT % 8) return; this.field({ t: 'beam', id: a.id, to: v3(at), heal: ally }); if (ally) { a.f.ult = Math.min(1, a.f.ult + 0.004); return; } const judge = a.augs.has('l_judge'), r = this.strike(a, best, S.dmg * STEP * 8 * (judge ? 1.25 : 1)); a.send({ t: 'hit', hits: [[...v3(at), Math.round(r.n), r.dead ? 2 : 0]] }); if (judge) for (const t of this.foesOf(a.team).filter(t => t.x !== best && t.c.distanceTo(at) < 7 && this.world.sees(at, t.c)).slice(0, 2)) { this.field({ t: 'chain', a: v3(at), b: v3(t.c) }); const q = this.strike(a, t.x, S.dmg * STEP * 8); a.send({ t: 'hit', hits: [[...v3(t.c), Math.round(q.n), q.dead ? 2 : 0]] }); }
  }
  /** 蒸汽冲拳途中撞到的第一个敌人 */
  private punch(a: Agent) {
    const f = a.f, e = f.chest(); for (const t of this.foesOf(a.team)) { const d = t.c.clone().sub(e); if (Math.hypot(d.x, d.z) > 1.5 + 0.4 * t.s || Math.abs(d.y) > 2 * t.s || d.x * f.mx + d.z * f.mz < -0.3) continue; const r = this.strike(a, t.x, SPELL.punch.dmg + SPELL.punch.bonus * f.my); a.send({ t: 'hit', hits: [[...v3(t.c), Math.round(r.n), r.dead ? 2 : 1]] }); if (!r.dead) { this.push(t.x, f.mx, f.mz, 14 + 9 * f.my, a, 4); this.stagger(t.x, 0.4); if (a.augs.has('r_engine')) this.marks.add(t.x, 'steam', a, 3); if (t.x instanceof Monster) t.x.slammedBy = a; } f.moveT = 0; f.moveK = 0; f.vel.multiplyScalar(0.2); this.field({ t: 'boom', p: v3(t.c), r: 2, k: 'wall' }); return; }
  }
  private wallInfo(w: Wall, a: Agent): WallInfo { return { id: w.id, p: v3(w.p), yaw: w.yaw, ally: w.team === a.team, hp: w.hp / WALL.hp, left: w.left }; }
  private zoneInfo(z: Zone, a: Agent): ZoneInfo { return { id: z.id, k: z.k, p: v3(z.p), r: z.r, left: z.left, ally: z.team === a.team }; }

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
    this.settleHits(); this.moveMonsters(); this.moveOrbs(); this.fields(); this.reveal(); this.trail(); if (this.drill) this.lesson(); else { this.director(); this.reinforce(); this.escort(); }
    if (!this.drill && (this.left -= STEP) <= 0) for (const a of this.living) this.eliminate(a, null, '行动超时，未能撤离');
    if (this.over()) { this.finish(); return; }
    if (this.ticks % 2 === 0) this.snapshot();
  }
  /** 没有真人存活时结束对局；平衡模拟会覆盖它 */
  protected over() { return !this.agents.some(a => a.member && a.alive); }
  private run(a: Agent, c: Cmd) {
    const f = a.f, r = f.step(c); a.ack = c.q; if (a.member) a.ping += (clamp(this.time - c.r - MATCH.interp, 0, 400) - a.ping) * 0.1; a.quiet = !!(c.b & BTN.sneak) && !f.running; if (r.swing >= 0) { a.medT = 0; this.field({ t: 'act', id: a.id, k: 'swing', n: r.swing }, a); } if (r.strike >= 0) this.swing(a, c, r.strike); if (r.volley) this.scare(a, SPELL.whisper.san); if (r.cast) { a.medT = 0; this.cast(a, c, r.cast); } if (r.beam) { a.medT = 0; this.beam(a); } if (r.pad) { a.lift = true; this.sound(a, 'skill', f.pos, 40); } else if (a.lift && f.grounded) { a.lift = false; if (f.pos.y > 5 && a.scoutCd <= 0) { a.scoutT = 7; a.scoutCd = 30; a.send({ t: 'note', m: '居高临下：7 秒内看清 45 米内的敌人', c: '#a8e0dc', big: true }); } } if (r.punch) { this.sound(a, 'skill', f.pos, 40); this.field({ t: 'act', id: a.id, k: 'punch', n: 0 }, a); }
    if (r.shift && a.augs.has('w_shadow')) { a.shadowT = 3.5; f.cloakT = Math.max(f.cloakT, 2.5); } if (r.shift) this.sound(a, 'skill', f.pos, 32); if (r.shift) this.field({ t: 'act', id: a.id, k: 'shift', n: 0, p: v3(r.blink ?? new V(f.mx, f.my, f.mz)) }, a); if (!a.alive) return; if (f.moveK === MOVE.punch) this.punch(a); if (r.skill) this.useSkill(a); if (r.ult) this.useUlt(a); if (c.b & BTN.relic) this.useRelic(a); if (c.b & BTN.med) this.medicate(a, 'med'); if (c.b & BTN.tonic) this.medicate(a, 'tonic');
  }
  private upkeep(a: Agent) {
    const m = a.f.mods, p = a.f.pos; this.marks.tick(a, STEP); if (!a.alive) return; a.duelT = Math.max(0, a.duelT - STEP); a.scoutT = Math.max(0, a.scoutT - STEP); a.scoutCd = Math.max(0, a.scoutCd - STEP); a.shadowT = Math.max(0, a.shadowT - STEP); if (a.marks.steam.n >= 3) a.f.slowT = Math.max(a.f.slowT, 0.2); const walk = a.f.grounded ? Math.hypot(a.f.vel.x, a.f.vel.z) : 0; if (a.augs.has('pressure') && !a.charged && (a.dist += walk * STEP) >= 16) { a.charged = true; a.send({ t: 'pop', m: '高压就绪', c: '#a0e8f0' }); } if (walk > 1.2) this.sound(a, 'step', p, a.f.running ? 38 : 20, a.f.running ? 330 : 480); a.sinceHit += STEP; a.invul = Math.max(0, a.invul - STEP); if (a.sinceHit > m.shieldDelay && a.relic !== 'goat') a.shield = Math.min(m.shield, a.shield + PLAYER.shieldRegen * STEP); if (a.f.ultT <= 0) a.f.ult = Math.min(1, a.f.ult + PLAYER.ultPassive * STEP * m.ultRate);
    const relic = a.relic; a.relicT = Math.max(0, a.relicT - STEP); a.exposed = Math.max(0, a.exposed - STEP); if (this.ticks % 15 === 0) { a.past.push({ x: p.x, y: p.y, z: p.z, hp: a.hp, sh: a.shield }); if (a.past.length > 16) a.past.shift(); } if (relic === 'bell' && (a.tollT -= STEP) <= 0) { a.tollT = 38 + Math.random() * 14; this.toll(p.clone(), 3); }
    if (a.gateT > 0) { if (relic !== 'key' || Math.hypot(a.f.vel.x, a.f.vel.z) > 1.2 || a.sinceHit < 0.1) { a.gateT = 0; a.relicT = 4; a.send({ t: 'note', m: '门合上了', c: '#e09070' }); } else if ((a.gateT += STEP) >= 5) { a.gear.r = null; const keep = a.bag.filter(() => Math.random() < 0.5); a.bag = keep.length || !a.bag.length ? keep : [a.bag[0]]; this.settle(a, true, '穿过银钥匙之门离开，一半的东西留在了门里'); for (const x of this.agents) if (x !== a) x.send({ t: 'gone', id: a.id, how: 'out', p: v3(p), a: '', b: a.name, h: '', you: 0 }); return; } }
    if (a.f.running && (a.loudT -= STEP) <= 0) { a.loudT = 0.6; this.noise(a, 11); } // 奔跑的脚步会惊动附近的怪物
    if (a.medT > 0 && (a.medT -= STEP) <= 0) {
      a.medT = 0; const i = a.bag.findIndex(x => ITEMS[x[1]].kind === a.medKind); if (i >= 0) { a.bag.splice(i, 1); if (a.medKind === 'med') a.hp = Math.min(m.hp, a.hp + PLAYER.medHeal * m.medHeal); else a.san = Math.min(a.sanMax, a.san + PLAYER.tonicSan * m.medHeal); a.send({ t: 'fx', k: 'heal', p: v3(p), id: a.id }); this.sendInv(a); }
    }
    // 理智：黑暗、怪物和禁忌遗物会消耗它，灯光能让人平静
    let near = 0; for (const q of this.monsters) { const d = q.pos.distanceTo(p); if (d < SANITY.nearDist) near = Math.max(near, q.def.fear * (1 - d / SANITY.nearDist)); } a.dread = near; const on = this.world.lit(p.x, p.z), ember = relic === 'ember', lit = on && relic !== 'tide', bad = (SANITY.drain * (on || ember ? 0 : 1) + near * SANITY.near + madness([...a.bag.map(i => i[1]), ...(a.gear.r ? [a.gear.r] : [])]) / 60) * m.calm; a.san = clamp(a.san + ((lit && near < 0.3 ? SANITY.light : ember && near < 0.3 ? 0.25 : 0) - bad) * STEP, 0, a.sanMax); if (a.san <= 0) { a.hp -= SANITY.broken * STEP; if (a.hp <= 0) { a.hp = 0.01; this.hurt(a, 1, p, null, null, true); if (!a.alive) return; } }
    if (a.slam) { const v = a.f.vel, e = a.f.chest(), d = new V(v.x, 0, v.z), l = d.length(); if ((a.slam.t -= STEP) <= 0 || l < 3) a.slam = null; else if (this.world.ray(e, d.divideScalar(l), 0.75)) { const by = a.slam.by; a.slam = null; this.field({ t: 'boom', p: v3(e), r: 2.4, k: 'wall' }); const r = this.strike(by, a, SPELL.punch.wall); by.send({ t: 'hit', hits: [[...v3(e), Math.round(r.n), r.dead ? 2 : 1]] }); if (a.alive) this.stagger(a, 0.8); else return; } }
    if (p.y < -2.5) { const q = this.world.shore(p); a.f.teleport(q.x, 0.1, q.z); a.f.vel.set(0, 0, 0); this.scare(a, 18); a.send({ t: 'note', m: '有什么东西把你从海里推了上来……', c: '#7fb0c0' }); this.hurt(a, 30, p, null, null, true, '被海水吞没'); if (!a.alive) return; }
    if (a.open && !this.reach(a, a.open)) { a.open = null; a.send({ t: 'shut' }); }
    const i = this.extractOpen ? this.extracts.findIndex(e => Math.hypot(e.x - p.x, e.z - p.z) < MATCH.extractRadius) : -1; if (i < 0) { a.extractT = Math.max(0, a.extractT - STEP * 2); return; }
    if (this.time - a.warned > 25000) { a.warned = this.time; for (const x of this.agents) if (x !== a) x.send({ t: 'note', m: x.team === a.team ? `${a.name} 正在撤离点 ${'ABC'[i]} 撤离` : `有人正在撤离点 ${'ABC'[i]} 撤离！`, c: '#ff8a7a' }); if (a.member) this.ambush(this.extracts[i], a); }
    if ((a.extractT += STEP) < MATCH.extractHold * m.extract) return;
    this.settle(a, true, `从撤离点 ${'ABC'[i]} 安全撤离`); for (const x of this.agents) if (x !== a) x.send({ t: 'gone', id: a.id, how: 'out', p: v3(p), a: '', b: a.name, h: '', you: 0 });
  }

  // ---------- 怪物与场地效果 ----------
  private spawn(kind: MonsterId, home: { x: number; z: number }, roam: number, near = roam) { const p = this.world.nav.randomNear(home.x, home.z, 0, near) ?? home, m = new Monster(this.uid++, kind, p, home, roam, (1 + this.threat * THREAT.hp) * TIER_HP[this.opts.diff] * (this.mate ? THREAT.mate : 1), (1 + this.threat * THREAT.damage) * TIER_DMG[this.opts.diff]); m.wind = TIER_WIND[this.opts.diff]; m.pack = TIER_PACK[this.opts.diff]; this.monsters.push(m); return m; }
  private readonly ctx: MonsterCtx = {
    world: this.world, prey: [],
    claw: m => { const reach = m.def.melee, light = m.kind === 'deep' || m.kind === 'fry'; if (!light) this.field({ t: 'boom', p: v3(m.pos.clone().add(new V(Math.sin(m.yaw) * reach * 0.55, 0, Math.cos(m.yaw) * reach * 0.55))), r: reach * 0.75, k: 'wall' }); const at = m.pos.clone(), yaw = m.yaw, eye = m.chest; for (const a of this.living) if (a.f.pos.distanceTo(at) < reach + 4) this.defer(a, 0, () => { if (!a.alive || m.hp <= 0 || m.stunT > 0.2) return; const dx = a.f.pos.x - at.x, dz = a.f.pos.z - at.z, d = Math.hypot(dx, dz); if (d > reach + 0.4 || a.f.pos.y > 2.4 * m.def.scale || (d > 1.2 && (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / d < 0.25) || !this.world.sees(eye, a.f.chest())) return; this.hurt(a, m.def.damage * m.damageMul, at, null, m); if (a.alive && a.sinceHit === 0) { this.scare(a, 5 * m.def.fear); if (!light) this.push(a, dx, dz, m.boss ? 12 : 8, null, 5); } }); },
    pounce: (m, id) => { const a = this.living.find(x => x.id === id); if (!a) return; const at = m.pos.clone(); this.defer(a, MATCH.interp, () => { if (!a.alive || m.hp <= 0 || m.stunT > 0.2) return; if (Math.hypot(a.f.pos.x - at.x, a.f.pos.z - at.z) > 2.9 * m.def.scale || a.f.pos.y > 2) { m.tiredT = 1.05; return; } const was = a.hp + a.shield + a.armor; this.hurt(a, m.def.pounce * m.damageMul, m.pos, null, m); if (a.alive && a.hp + a.shield + a.armor < was) { this.scare(a, 9 * m.def.fear); this.push(a, a.f.pos.x - m.pos.x, a.f.pos.z - m.pos.z, 9, null, 4); this.stagger(a, 0.25); } }); },
    sound: (m, k) => { for (const a of this.agents) if (a.member && Math.hypot(a.f.pos.x - m.pos.x, a.f.pos.z - m.pos.z) < 45) a.send({ t: 'cry', k, m: MONSTER_IDS.indexOf(m.kind), x: Math.round(m.pos.x), z: Math.round(m.pos.z) }); }, busy: id => this.monsters.reduce((n, m) => n + +(m.state === 'combat' && m.target === id && m.def.melee > 0 && m.kind !== 'fry'), 0),
    spit: (m, from, dir) => { const o: Orb = { n: this.uid++, k: m.boss ? 4 : 3, team: -1, by: null, mon: m, p: from, d: dir, speed: m.def.bolt, life: 2.4, dmg: (m.boss ? 24 : m.def.damage) * m.damageMul, turn: m.boss ? 0 : 0.5, tg: m.target }; this.orbs.push(o); this.field({ t: 'orb', n: o.n, id: m.id, k: o.k, p: v3(from), v: v3(dir.clone().multiplyScalar(o.speed)), tg: o.tg }); },
    howl: m => { this.field({ t: 'boom', p: v3(m.pos), r: 14, k: 'howl' }); for (const a of this.living) { const d = m.pos.clone().sub(a.f.pos).setY(0), l = d.length(); if (l > 14 || !this.world.sees(m.eye, a.f.eye())) continue; this.scare(a, 14); if (l > 4) this.push(a, d.x, d.z, 9, null, 4); } }, // 尖啸：把周围的人拖向自己并重创理智
  };
  /** 成群的怪物互相让开，不会叠在一起 */
  private spread() { const L = this.monsters.filter(m => m.state !== 'patrol' && m.leapT <= 0), nav = this.world.nav; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const p = L[i], q = L[j], dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z, min = 0.62 * (p.def.scale + q.def.scale); if (Math.abs(dx) > min || Math.abs(dz) > min) continue; const d = Math.hypot(dx, dz) || 0.01; if (d >= min) continue; const k = Math.min((min - d) / 2, 5 * STEP) / d; if (nav.isFree(p.pos.x - dx * k, p.pos.z - dz * k)) { p.pos.x -= dx * k; p.pos.z -= dz * k; } if (nav.isFree(q.pos.x + dx * k, q.pos.z + dz * k)) { q.pos.x += dx * k; q.pos.z += dz * k; } } }
  private moveMonsters() {
    this.spread();
    this.ctx.prey = this.living.map(a => ({ id: a.id, eye: a.f.eye(), cloaked: a.f.cloakT > 0 && !this.zones.some(z => z.k === 'light' && z.team !== a.team && z.p.distanceTo(a.f.pos) < z.r), detect: (a.augs.has('greed') ? 1.25 : 1) * (a.san < 30 ? 1.35 : 1) * (a.quiet ? STEALTH.detect : a.f.running ? STEALTH.run : 1) * (a.relic === 'ember' ? 1.6 : 1), fx: -Math.sin(a.f.yaw), fz: -Math.cos(a.f.yaw), weak: a.san < 30, hidden: a.relic === 'mask' && a.exposed <= 0 }));
    this.tolls = this.tolls.filter(q => { if (Math.floor(q.left * 2) !== Math.floor((q.left - STEP) * 2)) for (const m of this.monsters) if (!m.boss && Math.hypot(m.pos.x - q.p.x, m.pos.z - q.p.z) < 35) m.lured(q.p); return (q.left -= STEP) > 0; });
    for (const m of [...this.monsters]) { if (m.hp <= 0) continue; this.marks.tick(m, STEP); if (m.hp <= 0) continue; if (m.marks.steam.n >= 3) m.slowT = Math.max(m.slowT, 0.2); /* 没发现你的怪物也有脚步和喘息；伪装成街灯的除外 */ if (m.state !== 'patrol' || m.boss) this.sound(m, 'beast', m.pos, m.state === 'stalk' ? 18 : m.boss ? 40 : 28, 400); else if (m.kind !== 'lure') this.sound(m, 'beast', m.pos, m.roaming ? 20 : 13, m.roaming ? 500 : 900); m.update(STEP, this.ctx); this.apart(m); if (m.slammed) { m.slammed = false; const by = m.slammedBy; if (by?.alive) { this.field({ t: 'boom', p: v3(m.chest), r: 2.4, k: 'wall' }); const r = this.strike(by, m, SPELL.punch.wall); by.send({ t: 'hit', hits: [[...v3(m.chest), Math.round(r.n), r.dead ? 2 : 1]] }); m.stagger(1); } m.slammedBy = null; } m.track.push({ ts: this.time, p: m.pos.clone() }); if (m.track.length > 40) m.track.shift(); }
  }
  /** 怪物不会挤进人的身体里：贴得太近就被推开，保证看得清它的动作 */
  private apart(m: Monster) {
    if (m.leapT > 0) return; const min = m.boss ? 2.6 : 0.75 + 0.8 * m.def.scale; for (const a of this.living) { let dx = m.pos.x - a.f.pos.x, dz = m.pos.z - a.f.pos.z, d = Math.hypot(dx, dz); if (d >= min || a.f.pos.y > 1.6) continue; if (d < 0.05) { dx = -Math.sin(a.f.yaw); dz = -Math.cos(a.f.yaw); d = 1; } const k = Math.min(min - d, 9 * STEP) / d; if (this.world.nav.isFree(m.pos.x + dx * k, m.pos.z + dz * k)) { m.pos.x += dx * k; m.pos.z += dz * k; } }
  }
  private fields() {
    this.walls = this.walls.filter(w => { w.left -= STEP; if (w.left > 0 && w.hp > 0) return true; this.field({ t: 'wallSet', id: w.id, hp: 0 }); if (w.by.alive && w.by.augs.has('r_fort')) this.blast(w.by, w.p.clone().setY(w.p.y + 1), 5.5, 95, 'slam'); return false; });
    const live = this.zones; this.zones = []; this.nested = true; // 持续伤害不触发“每第 N 次命中”类契约
    const keep = live.filter(z => {
      z.left -= STEP; z.age += STEP; const beat = (z.tick -= STEP) <= 0; if (beat) z.tick = 0.25;
      if (z.k === 'light' && beat && z.by.augs.has('l_sanct')) for (const t of this.foesOf(z.team)) if (t.c.distanceTo(z.p) < z.r + 0.5) { const e = this.strike(z.by, t.x, 7, z.p); z.by.send({ t: 'hit', hits: [[...v3(t.c), Math.max(1, Math.round(e.n)), e.dead ? 2 : 0]] }); if (!e.dead) this.marks.add(t.x, 'fire', z.by, 1); }
      if (z.k === 'light') for (const a of this.living) { if (a.f.pos.distanceTo(z.p) > z.r) continue; if (a.team === z.team) { a.hp = Math.min(a.f.mods.hp, a.hp + 20 * STEP); a.san = Math.min(a.sanMax, a.san + 9 * STEP); } else if (a.f.cloakT > 0) a.f.cloakT = 0; }
      else { const eye = z.k === 'eye'; for (const t of this.foesOf(z.team)) { const d = z.p.clone().sub(t.c), l = Math.hypot(d.x, d.z); if (l > z.r + 0.3 * t.s || Math.abs(d.y) > 4) continue;
        if (eye) { if (t.x instanceof Agent) { if (l > 1.2) { t.x.f.vel.x += (d.x / l) * 46 * STEP; t.x.f.vel.z += (d.z / l) * 46 * STEP; t.x.f.slowT = 0.3; } } else if (l > 1.2 && !t.x.boss) { const nx = t.x.pos.x + (d.x / l) * 5.5 * STEP, nz = t.x.pos.z + (d.z / l) * 5.5 * STEP; if (this.world.nav.isFree(nx, nz)) { t.x.pos.x = nx; t.x.pos.z = nz; } } } else if (z.age < 1.8) { if (t.x instanceof Agent) t.x.f.rootT = Math.max(t.x.f.rootT, 0.15); else if (!t.x.boss) t.x.rootT = 0.15; } else if (t.x instanceof Agent) t.x.f.slowT = 0.2; else t.x.slowT = 0.2;
        if (beat) { const r = this.strike(z.by, t.x, (eye ? 44 : 26) * 0.25, z.p); z.by.send({ t: 'hit', hits: [[...v3(t.c), Math.max(1, Math.round(r.n)), r.dead ? 2 : 0]] }); if (t.x instanceof Agent) this.scare(t.x, eye ? 1.5 : 0.8); if (!r.dead && Math.random() < 0.5) this.marks.add(t.x, 'curse', z.by, 1); } } } return z.left > 0;
    }); this.nested = false; this.zones = [...keep, ...this.zones];
  }
  private reveal() {
    for (const b of new Set(this.living.map(a => a.open))) { if (!b || b.revealed >= b.items.length) continue; b.t += STEP * Math.max(...this.living.filter(a => a.open === b).map(a => a.f.mods.search)); if (b.t > MATCH.searchTime) { b.t = 0; b.revealed++; this.sendBox(b); } }
  }
  /** 导演：太久没有动静，就让什么东西开始跟踪你；刚挨过一顿打则多给一点喘息 */
  private pace(t: number) {
    for (const a of this.living) { if (!a.member) continue; if (a.sinceHit < 5 || a.exposed > 4) { a.calm = a.hp < a.f.mods.hp * 0.4 ? -PACE.relief : Math.min(0, a.calm); continue; } if ((a.calm += STEP) < Math.max(PACE.min, PACE.gap - (t / 60) * PACE.step) * PACE.diff[this.opts.diff] * (a.san < 35 ? 0.8 : 1) || this.monsters.length >= MATCH.monsterCap) continue; const due = a.calm; a.calm = 0; let made = 0;
      if (Math.random() < 0.55) { this.swarm(a, 3 + this.threat + Math.floor(Math.random() * 2), t > 300 && Math.random() < 0.5 ? 'deep' : null); continue; }
      const n = t > 330 ? 2 + +(Math.random() < 0.4) : t > 200 ? 1 + +(Math.random() < 0.6) : 1, kind: MonsterId = t > 420 && Math.random() < 0.25 ? 'brute' : 'deep'; for (let i = 0, k = 0; i < 26 && k < n; i++) { const p = this.world.nav.randomNear(a.f.pos.x, a.f.pos.z, 17, 32); if (!p || this.living.some(x => this.world.sees(x.f.eye(), new V(p.x, 1.5, p.z)))) continue; const w = this.world.nav.path(p, a.f.pos).at(-1); if (!w || Math.hypot(w.x - a.f.pos.x, w.z - a.f.pos.z) > 3) continue; k++; made++; this.spawn(k > 1 ? 'deep' : kind, p, 8, 0.1).stalkOn(a.id, a.f.eye()); } if (!made) a.calm = due - 3; } // 周围没有隐蔽处：过几秒再试
  }
  /** 训练场的课程：一次一只，打倒后换下一种 */
  private lesson() {
    for (const a of this.living) { a.san = Math.max(a.san, 70); if (a.sinceHit > 1.5) a.hp = Math.min(a.f.mods.hp, a.hp + 70 * STEP); if (this.monsters.length) { for (const m of this.monsters) if (m.state !== 'combat' && m.state !== 'stalk') m.provoke(a.id, a.f.eye()); continue; } if ((this.rest -= STEP) > 0) continue;
      const [kind, name, tip] = LESSONS[this.course++ % LESSONS.length], p = this.world.nav.randomNear(a.f.pos.x, a.f.pos.z, 7, 10); if (!p) continue; this.rest = 2; for (let i = 0; i < (kind === 'fry' ? 6 : 1); i++) this.spawn(kind, p, 6, kind === 'fry' ? 2.5 : 0.1).provoke(a.id, a.f.eye()); a.send({ t: 'note', m: `${name}：${tip}`, c: '#cfe6ff', big: true }); }
  }
  /** 一群幼体从同一个看不见的角落涌出来 */
  private swarm(a: Agent, n: number, lead: MonsterId | null) {
    for (let i = 0; i < 26; i++) { const p = this.world.nav.randomNear(a.f.pos.x, a.f.pos.z, 15, 28); if (!p || this.living.some(x => this.world.sees(x.f.eye(), new V(p.x, 1.2, p.z)))) continue; const w = this.world.nav.path(p, a.f.pos).at(-1); if (!w || Math.hypot(w.x - a.f.pos.x, w.z - a.f.pos.z) > 3) continue; for (let k = 0; k < Math.min(8, n) && this.monsters.length < MATCH.monsterCap; k++) this.spawn('fry', p, 8, 2.4).stalkOn(a.id, a.f.eye()); if (lead) this.spawn(lead, p, 8, 1).stalkOn(a.id, a.f.eye()); return; }
  }
  /** 威胁升级、追兵和空投 */
  private director() {
    const t = MATCH.time - this.left; this.pace(t);
    if (this.threat < MATCH.threatMax && t >= (this.threat + 1) * MATCH.threatStep) {
      this.threat++; this.field({ t: 'threat', n: this.threat }); for (const b of this.boxes) if (b.fresh) b.items.push(this.item(rollLoot(Math.min(3, b.info.tier + 1), 1)[0]));
      const prey = this.living[Math.floor(Math.random() * this.living.length)], kinds: MonsterId[] = this.threat >= 4 ? ['brute', 'deep', 'deep'] : this.threat >= 2 ? ['deep', 'deep', 'cult'] : ['deep', 'cult'];
      if (prey) for (const k of kinds) { if (this.monsters.length >= MATCH.monsterCap) break; const z = this.world.lairs.filter(z => !z.kinds.includes('shog') && !this.living.some(a => Math.hypot(a.f.pos.x - z.p.x, a.f.pos.z - z.p.z) < 22 || this.world.sees(a.f.eye(), new V(z.p.x, 1.6, z.p.z)))); if (!z.length) break; const s = z[Math.floor(Math.random() * z.length)]; this.spawn(k, s.p, s.r).alert(prey.f.pos); } for (const a of this.living) if (a.member) this.swarm(a, 2 + this.threat, null);
    }
    if (!this.opened && this.extractOpen) { this.opened = true; this.field({ t: 'note', m: '撤离点已开放', c: '#7dffb0', big: true }); }
    for (const d of this.drops) {
      if (!d.eta && t >= d.at) { d.eta = 15; this.field({ t: 'drop', x: d.x, z: d.z, eta: d.eta }); this.field({ t: 'note', m: '天上有东西正在降临……地图上已标出位置', c: '#ffcf6b', big: true }); }
      if (d.eta > 0 && (d.eta -= STEP) <= 0) { d.eta = -1; this.field({ t: 'boxAdd', b: this.addBox('星之祭品', 3, new V(d.x, 0, d.z), [...rollLoot(3, 4), `r_${RELIC_IDS[Math.floor(Math.random() * RELIC_IDS.length)]}`], 2).info }); }
    }
  }
  private ambush(p: { x: number; z: number }, a: Agent) { for (let i = 0; i < 2 && this.monsters.length < MATCH.monsterCap; i++) { const q = this.world.nav.randomNear(p.x * 0.55, p.z * 0.55, 0, 7); if (q && !this.world.sees(a.f.eye(), new V(q.x, 1.6, q.z))) this.spawn('deep', q, 4, 1).alert(a.f.pos); } this.swarm(a, 3 + this.threat, null); }

  // ---------- 快照：只发送看得见或听得见的单位，防止透视外挂 ----------
  private visible(a: Agent, id: number, p: THREE.Vector3, h: number, wide: number): boolean {
    const eye = a.f.eye(), d = eye.distanceTo(p); if (d < wide) return true; if (d > 72) return false; const key = a.id * 100003 + id, last = this.sight.get(key) ?? -1e9; if (this.time - last < 700) return true;
    if (((this.ticks >> 1) + id) % 3) return false; const top = new V(p.x, p.y + h, p.z), side = new V(-(p.z - eye.z), 0, p.x - eye.x).normalize().multiplyScalar(1.1); // 左右各探出一点，避免贴墙探头时对手突然冒出来
    for (const k of [0, 1, -1]) if (this.world.sees(eye.clone().addScaledVector(side, k), top.clone().addScaledVector(side, k * 0.4))) { this.sight.set(key, this.time); return true; } return false;
  }
  private snapshot() {
    const marks: [number, number, number][] = this.living.filter(a => a.augs.has('greed') && a.value > 2000).map(a => [a.id, a.f.pos.x, a.f.pos.z]);
    for (const v of this.agents) {
      if (!v.member?.online) continue; const seen = v.alive ? v : this.living.find(x => x.team === v.team) ?? (v.killer?.alive ? v.killer : this.living[0]); if (!seen) continue;
      const f = seen.f, rev = f.hunting, eyes = seen.scoutT > 0 ? 45 : seen.relic === 'eye' ? 24 : 0, ps: Pose[] = [], ms: MonsterPose[] = [];
      for (const x of this.living) {
        if (x === v) continue; const ally = x.team === v.team, d = x.f.pos.distanceTo(f.pos), r = (rev && d < 60) || d < eyes; if (!ally && !r && x !== seen && !this.visible(seen, x.id, x.f.pos, 1.5 - STEALTH.low * x.f.crouch, 20)) continue; const g = x.f;
        ps.push([x.id, r3(g.pos.x), r3(g.pos.y), r3(g.pos.z), r3(g.yaw), r3(g.pitch), (g.cloakT > 0 ? FLAG.cloak : 0) | (x.invul > 0 ? FLAG.invul : 0) | (g.ultT > 0 ? FLAG.ult : 0) | (r && !ally ? FLAG.reveal : 0) | (ally ? FLAG.ally : 0) | (g.slowT > 0 ? FLAG.slow : 0) | (g.blocking ? FLAG.block : 0) | (g.hero === 'rivet' && g.altT > 0 ? FLAG.charge : 0) | (g.rageT > 0 ? FLAG.rage : 0) | (g.stunT > 0 ? FLAG.stun : 0) | (g.hero === 'lantern' && g.altT > 0.3 ? FLAG.beam : 0) | (g.rootT > 0 ? FLAG.root : 0) | (g.crouch > 0.5 ? FLAG.low : 0), r3((x.hp + x.shield + x.armor) / (g.mods.hp + g.mods.shield + x.armorMax)), packMarks(x.marks)]);
      }
      for (const m of this.monsters) { const dm = m.pos.distanceTo(f.pos), r = (rev && dm < 60) || dm < eyes; if (!r && !this.visible(seen, m.id, m.pos, 1.5 * m.def.scale, 18)) continue; ms.push([m.id, MONSTER_IDS.indexOf(m.kind), r3(m.pos.x), r3(m.pos.z), r3(m.yaw), r3(m.hp / m.maxHp), (m.windT > 0 ? 1 : 0) | (m.state !== 'patrol' ? 2 : 0) | (m.state === 'stalk' ? 4 : 0) | (r ? 8 : 0) | (m.leapT > 0 ? 16 : 0) | (m.tiredT > 0.4 ? 32 : 0) | (m.pouncing ? 64 : 0) | (m.windT > 0 && m.windT <= PARRY.cue && !m.pouncing && m.def.melee ? 128 : 0) | (m.stunT > 0 ? FLAG.stun : 0) | (m.rootT > 0 ? FLAG.root : 0), packMarks(m.marks)]); }
      v.send({ t: 's', ts: this.time, ack: v.ack, left: r3(this.left), sp: v.alive ? 0 : seen.id, ps, ms, mk: marks.filter(k => k[0] !== v.id && Math.hypot(k[1] - f.pos.x, k[2] - f.pos.z) < 50).map(k => [k[0], Math.round(k[1]), Math.round(k[2])]),
        me: v.alive ? { f: f.snap(), hp: [r3(v.hp), r3(v.shield), r3(v.armor)], mx: [f.mods.hp, f.mods.shield, v.armorMax], san: r3(v.san), dread: r3(v.dread), med: [r3(v.medT), r3(v.medMax)], ex: [r3(v.extractT), r3(MATCH.extractHold * f.mods.extract)], k: v.kills, rl: [r3(v.relicT), v.relic ? RELICS[v.relic].cd : 0, r3(v.gateT / 5)], lv: v.level, xp: r3(v.xp / xpNeed(v.level)), inv: v.invul > 0, mk: packMarks(v.marks), bf: (v.duelT > 0 ? 1 : 0) | (v.shadowT > 0 ? 2 : 0) | (v.charged ? 4 : 0) } : null });
    }
  }
}
