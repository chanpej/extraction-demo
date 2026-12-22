import * as THREE from 'three';
import { buildMods, type AugId, type Gear } from '../sim/build';
import { AGENTS, MATCH, MECHS, MECH_IDS, PLAYER, type MechId } from '../sim/config';
import { BTN, Fighter, STEP, WALL, differs, rayBody, rayWall, type Cmd, type FighterState, type Shot } from '../sim/fighter';
import { ITEMS, WEAPON_IDS, gun, valueOf } from '../sim/items';
import { FLAG, type AgentInfo, type BoxInfo, type C2S, type Item, type S2C, type SelfState, type V3, type WallInfo, type ZoneInfo } from '../sim/protocol';
import { setHeat, listen, sfx } from './audio';
import type { Conn } from './conn';
import type { Fx } from './fx';
import { $, Hud, esc, type Blip } from './hud';
import { EMPTY, Figure, TIER_COLOR, crateModel, makeAgent, type Body } from './models';
import { Soldier } from './soldier';
import { SUN_DIR } from './palette';
import { fade, type Stage } from './scene';
import { settings } from './settings';
import type { ViewModel } from './viewmodel';

const vec = (v: V3) => new THREE.Vector3(...v), clamp = THREE.MathUtils.clamp, wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ENEMY = 0xff4a3a;
interface Sample { ts: number; p: THREE.Vector3; a: number; b: number }
interface Unit { id: number; fig: Body; mech: MechId | null; info: AgentInfo | null; buf: Sample[]; pos: THREE.Vector3; vel: THREE.Vector3; yaw: number; pitch: number; hp: number; flags: number; ally: boolean; seen: number; cloak: number; foot: number; hitT: number; laser: THREE.Mesh | null; vis: boolean }
interface CBox { info: BoxInfo; pos: THREE.Vector3; mesh: THREE.Group; light: THREE.MeshBasicMaterial; beam: THREE.Mesh | null }
export type StartMsg = Extract<S2C, { t: 'start' }>;
export interface Kit { stage: Stage; fx: Fx; view: ViewModel; hud: Hud; camera: THREE.PerspectiveCamera; canvas: HTMLCanvasElement; conn: Conn }

/** 一局对战的客户端：本地预测自己，插值显示别人，其余一切以服务器为准 */
export class Match {
  readonly f: Fighter; private me: SelfState | null = null; private phase: 'count' | 'play' | 'over' = 'count'; private agents = new Map<number, AgentInfo>(); private units = new Map<number, Unit>(); private boxes: CBox[] = []; private spare: THREE.Object3D[] = [];
  private nades = new Map<number, { m: THREE.Mesh; v: THREE.Vector3; t: number }>(); private bolts = new Map<number, { m: THREE.Mesh; v: THREE.Vector3; t: number; k: number }>(); private walls = new Map<number, { w: WallInfo; m: THREE.Mesh; hit: number }>(); private zones: { m: THREE.Group; t: number }[] = []; private drops: { x: number; z: number; t: number; eta: number; m: THREE.Group; beam: THREE.Mesh }[] = []; private beacons: THREE.Mesh[] = [];
  private gear: Gear = { w: ['rifle0', 'shotgun0'], armor: null, pack: null }; private armor = 0; private bag: Item[] = []; private cap = PLAYER.bag; private box: { name: string; items: Item[]; hidden: number } | null = null; private aug: Extract<S2C, { t: 'aug' }> | null = null; private own: AugId[] = [];
  private yaw = 0; private pitch = 0; private keys = new Set<string>(); private bits = 0; private firing = false; private aiming = false; private free = false; private want = 0; private abort = new AbortController(); private open = false; private choosing = false; paused = false;
  private q = 0; private acc = 0; private hist: { c: Cmd; s: FighterState }[] = []; private prev = new THREE.Vector3(); private err = new THREE.Vector3(); private shake = 0; private roll = 0; private eyeDip = 0; private offset: number | null = null; private wait: number; private walked = 0; private t = 0; private heat = 0; private shots: { x: number; z: number; t: number }[] = []; private marks: [number, number, number][] = []; private threat = 0; private left: number = MATCH.time; private spect = 0; private specPos = new THREE.Vector3(); private corpses: Soldier[] = []; private streak = 0; private streakT = 0; private mapT = 0; private cullT = 0; private sunT = 0; private sunlit = true; corrections = 0; scoped = false;
  onOver: (m: Extract<S2C, { t: 'over' }>) => void = () => {}; onPause: (v: boolean) => void = () => {};

  constructor(private k: Kit, private s: StartMsg) {
    this.f = new Fighter(k.stage.world, s.agent); this.f.reset(s.x, s.z, this.gear.w, this.f.mods); this.yaw = this.f.yaw; this.prev.copy(this.f.pos); this.wait = s.wait; s.agents.forEach(a => this.agents.set(a.id, a)); k.view.setAgent(s.agent); k.hud.reset(s.agent);
    s.boxes.forEach(b => this.addBox(b)); s.walls.forEach(w => this.addWall(w)); s.zones.forEach(z => this.addZone(z)); for (const e of s.ext) { const m = new THREE.Mesh(new THREE.CylinderGeometry(MATCH.extractRadius, MATCH.extractRadius, 34, 40, 1, true), fade(0x4dffa6, 0.5)); m.position.set(e.x, 17, e.z); k.stage.scene.add(m); this.beacons.push(m); this.spare.push(m); const r = new THREE.Mesh(new THREE.RingGeometry(MATCH.extractRadius - 0.2, MATCH.extractRadius, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x4dffa6).multiplyScalar(1.8), side: THREE.DoubleSide })); r.position.set(e.x, 0.05, e.z); k.stage.scene.add(r); this.spare.push(r); }
    this.input(); this.lock(); k.hud.heartbeat = sfx.beat;
  }
  get solo() { return this.s.solo; }
  private send(m: C2S) { this.k.conn.send(m); }
  private get now() { return performance.now() + (this.offset ?? 0); }
  private get scene() { return this.k.stage.scene; }

  // ---------- 消息 ----------
  receive(m: S2C) {
    const { fx, hud, view } = this.k;
    switch (m.t) {
      case 'go': this.phase = 'play'; this.acc = 0; hud.banner('行动开始', AGENTS[this.s.agent].name + ' 已就位', '#7fe9ff'); sfx.ult(); if (this.s.solo && !this.choosing) this.choose(true); break;
      case 'agentAdd': this.agents.set(m.a.id, m.a); break;
      case 's': this.snapshot(m); break;
      case 'inv': { const had = new Set(this.bag.map(i => i[0])); if (this.phase === 'play') for (const [u, id] of m.bag) if (!had.has(u)) { hud.loot(id); if (ITEMS[id].rarity >= 2) sfx.rare(); else sfx.pick(); } if (this.phase === 'play' && m.gear.w.join() !== this.gear.w.join()) sfx.reloaded(); this.gear = m.gear; this.bag = m.bag; this.cap = m.cap; this.armor = m.armor; this.remod(); this.panel(); break; }
      case 'box': if (this.phase !== 'play') break; if (this.box && m.items.length > this.box.items.length) sfx.tick(); this.box = m; if (!this.open) this.setOpen(true); this.panel(); break;
      case 'shut': this.setOpen(false); break;
      case 'boxAdd': this.addBox(m.b); if (m.b.kind === 2) { const d = this.drops.find(x => Math.hypot(x.x - m.b.p[0], x.z - m.b.p[2]) < 1); if (d) d.t = 1e9; fx.emit(vec(m.b.p), 0xffd9a0, 30, 6, 0.4, 0.8, 3); sfx.land(); } break;
      case 'boxSet': { const b = this.boxes.find(x => x.info.id === m.id); if (b) { b.info.empty = m.empty; b.light.color.setHex(m.empty ? EMPTY : TIER_COLOR[b.info.tier]).multiplyScalar(m.empty ? 1 : 1.9); if (b.beam) b.beam.visible = !m.empty; } break; }
      case 'aug': { const more = this.aug && m.pending > this.aug.pending, got = m.own.filter(i => !this.own.includes(i)); this.aug = m; this.own = m.own; this.remod(); hud.augments(m.own); if (got.length && this.phase === 'play') { sfx.aug(); } if (more) { hud.banner('升级！', '按 C 选择海克斯', '#e2b6ff'); sfx.level(); } if (this.choosing) this.choose(m.pending > 0); break; }
      case 'shot': this.otherShot(m); break;
      case 'chain': fx.tracer(vec(m.a), vec(m.b), 0xc77dff, 0.05, 0.2); fx.emit(vec(m.b), 0xc77dff, 6, 4, 0.1, 0.3); break;
      case 'hit': { let top = 3; const rank = [1, 2, 3, 0]; for (const [x, y, z, n, k] of m.hits) { hud.number(new THREE.Vector3(x, y, z), n, k); if (k !== 3) { fx.blood(new THREE.Vector3(x, y, z), k === 1); const u = this.near(x, y, z); if (u) { u.hitT = 3; u.fig.hit(); } } if (rank[k] > rank[top]) top = k; } hud.hit(top); [sfx.hit, sfx.head, sfx.kill, sfx.block][top](); this.heat = 1; if (top === 2) { this.shake = Math.max(this.shake, 0.12); this.streak = this.streakT > 0 ? this.streak + 1 : 1; this.streakT = 6; if (this.streak >= 2) hud.banner(['', '', '双杀', '三杀', '四杀', '五杀'][this.streak] ?? '势不可挡', '', '#ffcf6b'); } break; }
      case 'hurt': { const d = vec(m.p).sub(this.f.pos); hud.hurt(this.yaw - Math.atan2(-d.x, -d.z)); sfx.hurt(); this.shake = Math.min(0.5, this.shake + 0.08 + m.n / 180); this.heat = 1; break; }
      case 'nade': { const x = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x55e6ff).multiplyScalar(2) })); x.position.copy(vec(m.p)); this.scene.add(x); this.nades.set(m.n, { m: x, v: vec(m.v), t: 4 }); break; }
      case 'boom': { this.drop(this.nades, m.n); this.drop(this.bolts, m.n); const p = vec(m.p); fx.blast(p, m.r, { nade: 0x55c8ff, aug: 0xff8a3a, rocket: 0xff6a3a, slam: 0x6fa8ff }[m.k]); sfx.boom(p); const d = p.distanceTo(this.f.pos); this.shake = Math.max(this.shake, clamp(0.7 - d / 28, 0, 0.6)); break; }
      case 'bolt': { const r = m.k === 2, c = r ? 0xff5a2a : m.k === 1 ? 0x5dffd8 : 0xff7a3a, x = new THREE.Mesh(r ? new THREE.SphereGeometry(0.22, 10, 8) : new THREE.BoxGeometry(0.07, 0.07, m.k === 1 ? 2.4 : 0.8), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2.3) })), v = vec(m.v), p = vec(m.p); x.position.copy(p); x.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), v.clone().normalize()); this.scene.add(x); this.bolts.set(m.n, { m: x, v, t: 4, k: m.k }); (r ? sfx.rocket : m.k ? sfx.snipe : sfx.mech)(p); this.near(p.x, 1, p.z)?.fig.fire(); fx.emit(p, c, 2, 1.5, 0.3, 0.08, 0); break; }
      case 'boltEnd': this.drop(this.bolts, m.n); break;
      case 'wall': this.addWall(m.w); sfx.skill(vec(m.w.p)); break;
      case 'wallSet': { const w = this.walls.get(m.id); if (!w) break; w.w.hp = m.hp; w.hit = 0.15; if (m.hp <= 0) { fx.emit(w.m.position.clone().setY(w.m.position.y + 1.4), 0x7fc8ff, 26, 5, 0.18, 0.5, 6); this.scene.remove(w.m); this.walls.delete(m.id); } break; }
      case 'zone': this.addZone(m.z); sfx.skill(vec(m.z.p)); break;
      case 'fx': { const p = vec(m.p), u = m.id === this.s.id ? null : this.units.get(m.id); if (m.k === 'heal') { sfx.heal(); fx.emit(p.clone().setY(p.y + 1), 0x5dffa0, 14, 2, 0.16, 0.8, -3); } else if (m.k === 'phoenix') { fx.blast(p.clone().setY(p.y + 1), 4, 0xff9a3a); sfx.ult(p); if (!u) hud.banner('不死协议触发', '', '#ffb020'); } else if (m.k === 'pulse') { fx.shell(p.clone().setY(p.y + 1), 3.2, 0x5dffa0, 0.6, true); fx.emit(p.clone().setY(p.y + 1), 0x8dffc6, 18, 3, 0.2, 0.9, -2); } else { const i = this.agents.get(m.id), c = i ? AGENTS[i.agent].color : 0xffffff; fx.shell(p.clone().setY(p.y + 0.6), 2.6, c, 0.55, true); sfx.ult(m.id === this.s.id ? undefined : p); if (i && !u && m.id === this.s.id) hud.banner(AGENTS[i.agent].ult, '', `#${c.toString(16).padStart(6, '0')}`); else if (i && u && !u.ally && p.distanceTo(this.f.pos) < 35) hud.note(`${i.name} 使用了 ${AGENTS[i.agent].ult}`, '#ff9d7a'); } break; }
      case 'gone': { const u = this.units.get(m.id); if (m.how === 'dead') { hud.kill(m.a, m.b, m.g, m.you === 1); if (m.you === 1) hud.banner(`击倒 ${m.b}`, '去捡走对方的背包', '#ff9d7a'); if (u) this.kill(u, m.id); else fx.emit(vec(m.p), 0xffa050, 10, 4, 0.2, 0.5); } else { hud.note(`${m.b} 已撤离`, '#8dffc6'); fx.emit(vec(m.p), 0x4dffa6, 30, 3, 0.25, 1.2, -6); if (u) this.remove(u); } break; }
      case 'mechGone': { const u = this.units.get(m.id); if (u) this.kill(u, m.id); break; }
      case 'note': if (m.big) { hud.banner(m.m, '', m.c); sfx.drop(); } else hud.note(m.m, m.c); break;
      case 'threat': if (m.n > this.threat && this.phase === 'play') { hud.banner(`威胁等级 ${m.n}`, '追兵出动，未开的箱子物资升级', '#ff8a7a'); sfx.alarm(); } this.threat = m.n; break;
      case 'drop': { const c = crateModel(3, 2), beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 46, 20, 1, true), fade(0xffc23d, 0.8)); beam.position.set(m.x, 23, m.z); c.mesh.position.set(m.x, 70, m.z); this.scene.add(c.mesh, beam); this.drops.push({ x: m.x, z: m.z, t: 0, eta: m.eta, m: c.mesh, beam }); this.spare.push(beam); break; }
      case 'over': this.phase = 'over'; this.setOpen(false); this.choose(false); this.pause(false); this.release(); this.scoped = false; $('choose').classList.add('hidden'); if (document.pointerLockElement) document.exitPointerLock(); if (m.win) sfx.win(); else { sfx.lose(); fx.emit(this.f.chest(), 0xffa050, 24, 5, 0.2, 0.7); } this.onOver(m); view.fire(0); break;
    }
  }
  /** 移速、弹匣、冷却等加成要和服务器用同一份算法得出，否则预测会对不上 */
  private remod() { this.f.mods = buildMods(this.s.agent, new Set(this.own), this.s.tal, this.gear); }
  private near(x: number, y: number, z: number) { let b: Unit | null = null, d = 2.2; for (const u of this.units.values()) { const e = Math.hypot(u.pos.x - x, (u.pos.y + 1 - y) * 0.4, u.pos.z - z); if (e < d) { d = e; b = u; } } return b; }
  private otherShot(m: Extract<S2C, { t: 'shot' }>) {
    const u = this.units.get(m.id), g = gun(m.g), end = vec(m.e[0]); let from: THREE.Vector3; if (u) { u.fig.setGun(m.g); u.fig.fire(); from = u.fig.muzzle.getWorldPosition(new THREE.Vector3()); if (!u.ally) this.shots.push({ x: u.pos.x, z: u.pos.z, t: 1.4 }); this.k.fx.emit(from, 0xffc070, 2, 1, 0.5, 0.06, 0); } else from = end.clone().add(new THREE.Vector3(0, 0.4, 0));
    m.e.forEach((e, i) => { const p = vec(e); if (u) this.k.fx.tracer(from, p, u.ally ? 0x8df0ff : 0xff9a5a, g.type === 'rail' ? 0.07 : 0.025, g.type === 'rail' ? 0.35 : 0.1); if (i < 5) this.k.fx.impact(p); }); sfx.shot(g.type, u ? u.pos : end);
    if (u && !u.ally) { const a = from.clone(), d = end.clone().sub(a), l = d.length(), t = clamp(this.f.eye().sub(a).dot(d) / (l * l || 1), 0, 1); if (a.addScaledVector(d, t).distanceTo(this.f.eye()) < 2) { this.heat = 1; } }
  }
  private snapshot(m: Extract<S2C, { t: 's' }>) {
    const s = m.ts - performance.now(); if (this.offset === null || s > this.offset || s < this.offset - 300) this.offset = s; else this.offset += (s - this.offset) * 0.01; // 以最快到达的包估计服务器时钟
    this.left = m.left; this.marks = m.mk; this.spect = m.sp;
    for (const [id, x, y, z, a, b, g, fl, hp] of m.ps) { const i = this.agents.get(id); if (!i) continue; const u = this.unit(id, () => makeAgent(i.agent), null, i); u.fig.setGun(WEAPON_IDS[g >> 2] + (g & 3)); this.push(u, m.ts, new THREE.Vector3(x, y, z), a + Math.PI, b, hp, fl); u.ally = !!(fl & FLAG.ally); }
    for (const [id, ki, x, z, a, b, hp, fl] of m.ms) { const kind = MECH_IDS[ki], u = this.unit(id, () => new Figure({ mech: kind }, MECHS[kind].scale), kind, null); this.push(u, m.ts, new THREE.Vector3(x, 0, z), a, b, hp, fl); }
    if (!m.me || this.phase === 'over') { this.me = null; return; } const f = this.f; this.me = m.me;
    // 校正：预测与服务器不一致时，回到服务器状态并重放尚未确认的输入
    const at = this.hist.find(h => h.c.q === m.ack); this.hist = this.hist.filter(h => h.c.q >= m.ack); if (at) { const du = m.me.f.n[12] - at.s.n[12]; if (Math.abs(du) > 1e-4 && f.ultT <= 0 && at.s.n[13] <= 0 && m.me.f.n[13] <= 0) { f.ult = clamp(f.ult + du, 0, 1); for (const h of this.hist) h.s.n[12] += du; } if (!differs(at.s, m.me.f)) return; } else if (m.ack !== 0 && this.hist.length) return;
    const before = f.pos.clone(); f.restore(m.me.f); for (const h of this.hist) { if (h.c.q > m.ack) f.step(h.c); h.s = f.snap(); } const d = before.sub(f.pos); this.corrections++; this.prev.sub(d); if (d.length() < 3) this.err.add(d); else this.err.set(0, 0, 0); this.k.view.setGun(f.slots[f.wi]);
  }
  private unit(id: number, make: () => Body, mech: MechId | null, info: AgentInfo | null) { let u = this.units.get(id); if (!u) { const fig = make(); this.scene.add(fig.root); u = { id, fig, mech, info, buf: [], pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, pitch: 0, hp: 1, flags: 0, ally: false, seen: 0, cloak: 0, foot: 0, hitT: 0, laser: null, vis: false }; fig.root.visible = false; this.units.set(id, u); } return u; }
  private push(u: Unit, ts: number, p: THREE.Vector3, a: number, b: number, hp: number, fl: number) { if (u.buf.length && ts - u.buf[u.buf.length - 1].ts > 250) { u.buf = []; u.vis = false; } u.buf.push({ ts, p, a, b }); if (u.buf.length > 40) u.buf.shift(); u.hp = hp; u.flags = fl; u.seen = ts; }
  private remove(u: Unit) { this.scene.remove(u.fig.root); if (u.laser) this.scene.remove(u.laser); u.fig.dispose(); this.units.delete(u.id); }
  private kill(u: Unit, id: number) { this.units.delete(id); if (u.laser) this.scene.remove(u.laser); if (!u.vis) { this.scene.remove(u.fig.root); u.fig.dispose(); return; } const c = u.pos.clone(), big = u.mech === 'boss'; c.y += 1 * u.fig.scale; if (u.mech) { this.k.fx.blast(c, big ? 7 : 1.7, 0xff8a3a); sfx.boom(c); } else this.k.fx.emit(c, 0xa03a2a, 14, 2.5, 0.14, 0.5, 9, undefined, 0.6); const push = c.clone().sub(this.f.pos).setY(0).normalize(); if (u.fig instanceof Soldier) { u.fig.die(push); this.corpses.push(u.fig); return; } const f = u.fig as Figure, parts = f.shatter(push); this.scene.remove(f.root); this.k.fx.debris(parts, () => f.dispose()); }

  // ---------- 场景物件 ----------
  private addBox(b: BoxInfo) { const { mesh, light } = crateModel(b.tier, b.kind); mesh.position.copy(vec(b.p)); mesh.rotation.y = b.ry; this.scene.add(mesh); if (b.empty) light.color.setHex(EMPTY); let beam: THREE.Mesh | null = null; if (b.kind || b.tier >= 2) { beam = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.22, b.kind === 2 ? 9 : 2.6, 10, 1, true), fade(TIER_COLOR[b.tier], 0.75)); beam.position.set(b.p[0], b.p[1] + (b.kind === 2 ? 5 : 1.9), b.p[2]); beam.visible = !b.empty; this.scene.add(beam); this.spare.push(beam); } this.boxes.push({ info: b, pos: vec(b.p).setY(b.p[1] + (b.kind === 1 ? 0.2 : 0.4)), mesh, light, beam }); }
  private addWall(w: WallInfo) { const c = w.ally ? 0x4fa8ff : 0xff5a4a, m = new THREE.Mesh(new THREE.PlaneGeometry(WALL.w, WALL.h, 1, 1).translate(0, WALL.h / 2, 0), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { c: { value: new THREE.Color(c) }, hp: { value: 1 }, hit: { value: 0 }, t: { value: 0 } }, vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 u; uniform vec3 c; uniform float hp,hit,t; float hx(vec2 p){ p*=vec2(1.,1.732); vec2 a=mod(p,vec2(1.,1.732))-vec2(.5,.866), b=mod(p+vec2(.5,.866),vec2(1.,1.732))-vec2(.5,.866); vec2 g=dot(a,a)<dot(b,b)?a:b; g=abs(g); return max(g.x,dot(g,vec2(.5,.866))); } void main(){ float h=smoothstep(.42,.5,hx(u*vec2(12.,4.6))); vec2 e=min(u,1.-u)*vec2(4.2,2.8); float b=1.-smoothstep(0.,.14,min(e.x,e.y)); float a=.13+h*.34+b*.9+hit*1.6+.05*sin(u.y*30.-t*5.); gl_FragColor=vec4(mix(vec3(1.,.4,.2),c,smoothstep(0.,.5,hp))*1.5,a*.75); }' })); m.position.copy(vec(w.p)); m.rotation.y = w.yaw; this.scene.add(m); this.walls.set(w.id, { w, m, hit: 0 }); }
  private addZone(z: ZoneInfo) { const c = z.ally ? 0x4dffa6 : 0xff7a5a, g = new THREE.Group(), a = new THREE.Mesh(new THREE.CylinderGeometry(z.r, z.r, 1.7, 48, 1, true), fade(c, 0.7)), b = new THREE.Mesh(new THREE.CircleGeometry(z.r, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending })); a.position.y = 0.85; b.position.y = 0.06; g.add(a, b); g.position.copy(vec(z.p)); this.scene.add(g); this.zones.push({ m: g, t: z.left }); }
  private drop(m: Map<number, { m: THREE.Mesh }>, n: number) { const x = m.get(n); if (x) { this.scene.remove(x.m); x.m.geometry.dispose(); m.delete(n); } }
  dispose() {
    this.abort.abort(); this.corpses.forEach(c => { this.scene.remove(c.root); c.dispose(); }); [...this.units.values()].forEach(u => this.remove(u)); this.boxes.forEach(b => { this.scene.remove(b.mesh); b.light.dispose(); }); this.spare.forEach(o => { this.scene.remove(o); if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); this.drops.forEach(d => this.scene.remove(d.m)); this.walls.forEach(w => this.scene.remove(w.m)); this.zones.forEach(z => this.scene.remove(z.m)); [...this.nades.keys()].forEach(n => this.drop(this.nades, n)); [...this.bolts.keys()].forEach(n => this.drop(this.bolts, n));
    this.k.fx.clear(); this.f.dispose(); setHeat(0); this.k.hud.choices(null, true); this.k.hud.bag({ gear: this.gear, bag: [], cap: 0, armor: 0, box: null, open: false, wi: 0 }); if (document.pointerLockElement) document.exitPointerLock();
  }

  // ---------- 背包、海克斯、暂停 ----------
  private panel() { this.k.hud.bag({ gear: this.gear, bag: this.bag, cap: this.cap, armor: this.armor, box: this.box, open: this.open, wi: this.f.wi }); }
  setOpen(v: boolean) { if (!v && this.box) this.send({ t: 'close' }); if (!v) this.box = null; const was = this.open; this.open = v; if (v) { this.release(); if (this.locked) document.exitPointerLock(); } this.panel(); if (was && !v && this.phase === 'play' && !this.paused) this.lock(); }
  takeAll() { this.box?.items.forEach(i => this.send({ t: 'take', u: i[0] })); }
  bagItem(u: number, toss: boolean) { const it = this.bag.find(i => i[0] === u); if (!it) return; if (toss || (this.box && ITEMS[it[1]].kind === 'loot')) this.send({ t: 'drop', u }); else if (ITEMS[it[1]].kind === 'loot') this.k.hud.note('右键可以丢弃'); else this.send({ t: 'use', u }); }
  take(u: number) { this.send({ t: 'take', u }); }
  choose(v: boolean) { if (v && !this.aug?.pending) v = false; const was = this.choosing; this.choosing = v; this.k.hud.choices(v ? this.aug : null, this.s.solo); if (this.s.solo) { this.send({ t: 'pause', on: v || this.paused }); if (v) { this.release(); if (this.locked) document.exitPointerLock(); } else if (was && this.phase === 'play' && !this.paused) this.lock(); } }
  pick(i: number) { if (!this.choosing) return; this.send({ t: 'pick', i }); if ((this.aug?.pending ?? 0) <= 1) this.choose(false); }
  reroll() { if (this.choosing) this.send({ t: 'reroll' }); }
  pause(v: boolean) { if (v === this.paused || (v && this.phase === 'over')) return; this.paused = v; if (v) this.release(); if (this.s.solo) this.send({ t: 'pause', on: v || this.choosing }); this.onPause(v); if (v) { if (this.locked) document.exitPointerLock(); } else if (this.phase === 'play' && !this.choosing) this.lock(); }

  // ---------- 输入 ----------
  private lock() { try { (this.k.canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => { this.free = true; }); } catch { this.free = true; } }
  private get locked() { return document.pointerLockElement === this.k.canvas; }
  private release() { this.keys.clear(); this.firing = this.aiming = false; this.bits = 0; }
  private get active() { return this.phase !== 'over' && !this.open && !this.paused && !(this.choosing && this.s.solo); }
  private input() {
    const o = { signal: this.abort.signal };
    document.addEventListener('pointerlockchange', () => { if (this.locked) this.free = false; else { this.release(); if (this.active) this.pause(true); } }, o); addEventListener('blur', () => { this.release(); if (this.active) this.pause(true); }, o);
    addEventListener('mousemove', e => { if (!this.active || !(this.locked || this.free)) return; const zoom = this.k.camera.fov / settings.fov, k = 0.0021 * settings.sens * (zoom < 0.95 ? zoom * settings.ads : 1); this.yaw -= e.movementX * k; this.pitch = clamp(this.pitch - e.movementY * k, -1.54, 1.54); this.k.view.sway(e.movementX, e.movementY); }, o);
    this.k.canvas.addEventListener('mousedown', e => { if (!this.active) return; if (!this.locked) this.lock(); if (e.button === 0) { this.firing = true; this.bits |= BTN.click; } if (e.button === 2) this.aiming = true; }, o); addEventListener('mouseup', e => { if (e.button === 0) this.firing = false; if (e.button === 2) this.aiming = false; }, o);
    addEventListener('wheel', () => { if (this.active) this.select(1 - this.want); }, { ...o, passive: true }); addEventListener('keyup', e => this.keys.delete(e.code), o);
    addEventListener('keydown', e => {
      if (this.phase === 'over') return; if (['Tab', 'Space', 'KeyF', 'AltLeft'].includes(e.code)) e.preventDefault(); if (e.repeat) return; const c = e.code, digit = ['Digit1', 'Digit2', 'Digit3'].indexOf(c);
      if (this.paused) { if (c === 'Escape') this.pause(false); return; }
      if (this.choosing) { if (digit >= 0) { this.pick(digit); return; } if (c === 'KeyR') { this.reroll(); return; } if (c === 'KeyC' || c === 'Escape') { this.choose(false); return; } if (this.s.solo) return; }
      if (this.open) { if (c === 'Tab' || c === 'Escape' || c === 'KeyB') this.setOpen(false); else if (c === 'KeyF') this.takeAll(); else if (c === 'KeyH') this.bits |= BTN.med; else if (c === 'KeyG') this.bits |= BTN.cell; return; }
      this.keys.add(c); if (digit === 0 || digit === 1) this.select(digit);
      switch (c) {
        case 'Space': this.bits |= BTN.jump; break; case 'ShiftLeft': this.bits |= BTN.dash; break; case 'KeyE': this.bits |= BTN.skill; if (this.f.skill <= 0) sfx.deny(); break; case 'KeyQ': this.bits |= BTN.ult; if (this.f.ult < 1) sfx.deny(); break; case 'KeyR': this.bits |= BTN.reload; break;
        case 'KeyH': this.heal('med'); break; case 'KeyG': this.heal('cell'); break; case 'KeyC': this.choose(true); break; case 'KeyM': this.k.hud.toggleMap(); break; case 'KeyF': { const b = this.aimed(); if (b) this.send({ t: 'open', id: b.info.id }); break; } case 'Tab': case 'KeyB': this.setOpen(true); break; case 'Escape': if (this.free) this.pause(true); break;
      }
    }, o);
  }
  private heal(k: 'med' | 'cell') { if (this.bag.some(i => ITEMS[i[1]].kind === k)) this.bits |= BTN[k]; else { sfx.deny(); this.k.hud.note(k === 'med' ? '没有医疗包' : '没有护盾电池', '#ff8a7a'); } }
  private select(i: number) { if (i !== this.want) { this.want = i; sfx.swap(); } }
  private aimed() { const e = this.f.eye(), d = this.f.forward(); let best: CBox | null = null, bs = 0.4; for (const b of this.boxes) { if (b.info.empty) continue; const v = b.pos.clone().sub(e), l = v.length(); if (l > 2.9) continue; const s = v.dot(d) / l; if (s > bs) { bs = s; best = b; } } return best; }

  // ---------- 模拟 ----------
  private step() {
    const k = (c: string) => +this.keys.has(c), f = this.f, c: Cmd = { q: ++this.q, x: k('KeyD') - k('KeyA'), z: k('KeyW') - k('KeyS'), a: this.yaw, p: this.pitch, b: this.bits | (this.firing ? BTN.fire : 0) | (this.aiming ? BTN.aim : 0), w: this.want, r: this.now - MATCH.interp }, had = f.reloadT;
    this.bits = 0; this.prev.copy(f.pos); const r = f.step(c); this.hist.push({ c, s: f.snap() }); if (this.hist.length > 180) this.hist.shift(); this.send({ t: 'cmd', c }); const v = this.k.view;
    if (r.dashed) { sfx.dash(); this.k.fx.emit(f.chest(), 0x9fe8ff, 8, 3, 0.12, 0.3, 0); } if (r.jumped) sfx.jump(); if (r.pad) sfx.pad(); if (r.landed > 5) { sfx.land(); v.landed(r.landed); this.eyeDip = Math.min(0.22, r.landed * 0.014); } if (r.reloading) sfx.reload(); if (had > 0 && f.reloadT === 0 && f.ammo[f.wi].mag > 0 && !r.shot) sfx.reloaded(); if (r.skill) { v.toss(); if (this.s.agent === 'shade' || this.s.agent === 'gale') sfx.skill(); } if (c.b & BTN.click && !r.shot && f.ammo[f.wi].mag <= 0 && !f.overload) sfx.dry(); if (r.shot) this.shoot(r.shot);
    if (f.grounded) { this.walked += Math.hypot(f.pos.x - this.prev.x, f.pos.z - this.prev.z); if (this.walked > 2.3) { this.walked = 0; sfx.step(); } }
  }
  /** 自己开枪的画面立即播放；是否命中以服务器回复为准 */
  private shoot(s: Shot) {
    const g = gun(s.gun), { fx, view, stage, camera } = this.k, mz = view.muzzle(camera, this.f.ads), rail = g.type === 'rail'; sfx.shot(g.type); this.heat = Math.max(this.heat, 0.7);
    s.dirs.forEach((d, i) => { const hit = stage.world.ray(s.origin, d, g.range); let t = hit?.t ?? g.range, body = false; for (const u of this.units.values()) if (u.vis && !u.ally) { const h = rayBody(u.pos, u.fig.scale, s.origin, d); if (h && h.t < t) { t = h.t; body = true; } } for (const w of this.walls.values()) if (!w.w.ally) { const h = rayWall(w.m.position, w.w.yaw, s.origin, d); if (h !== null && h < t) { t = h; body = true; } } const e = s.origin.clone().addScaledVector(d, t); fx.tracer(mz, e, this.f.overload ? 0xffb050 : rail ? 0xb08aff : 0x9fe8ff, rail ? 0.07 : 0.018, rail ? 0.35 : 0.08); if (hit && !body && i < 8) fx.impact(e, hit.n); });
    view.fire({ rifle: 0.36, shotgun: 1.35, smg: 0.26, cannon: 1.05, rail: 1.5 }[g.type]); const k = g.recoil * (1 - this.f.ads * 0.4); this.pitch = Math.min(1.54, this.pitch + k); this.yaw += (Math.random() - 0.5) * k * 0.75; this.shake = Math.max(this.shake, g.recoil * 2.4); this.roll += (Math.random() - 0.5) * g.recoil * 0.5;
  }

  frame(dt: number) {
    const { stage, fx, view, hud, camera } = this.k, f = this.f, vis = Math.min(dt, 0.05), frozen = this.s.solo && (this.paused || this.choosing); this.t += dt; if (this.phase === 'count') this.wait = Math.max(0, this.wait - dt);
    if (this.phase === 'play' && !frozen) { this.acc = Math.min(this.acc + dt, 0.25); while (this.acc >= STEP) { this.acc -= STEP; this.step(); } }
    const live = this.phase !== 'over', step = frozen ? 0 : vis; this.err.multiplyScalar(Math.exp(-12 * dt)); this.shake = Math.max(0, this.shake - dt * 1.6); this.roll *= Math.exp(-10 * dt); this.eyeDip *= Math.exp(-9 * dt); this.heat = Math.max(0, this.heat - dt / 9); setHeat(clamp(this.heat * 1.3, 0, 1)); if (this.streakT > 0) this.streakT -= dt; view.setGun(f.slots[f.wi]);
    if (live) {
      const eye = this.prev.clone().lerp(f.pos, this.phase === 'play' ? this.acc / STEP : 1).add(this.err), s = this.shake * this.shake * 0.12, sp = f.grounded ? Math.hypot(f.vel.x, f.vel.z) : 0; eye.y += 1.62 - this.eyeDip; camera.position.copy(eye); const right = f.vel.x * Math.cos(this.yaw) - f.vel.z * Math.sin(this.yaw); camera.rotation.set(this.pitch + (Math.random() - 0.5) * s, this.yaw + (Math.random() - 0.5) * s, this.roll - right * 0.0016 + (Math.random() - 0.5) * s * 0.6);
      const g = f.gun(), base = settings.fov; this.fov(THREE.MathUtils.lerp(base, g.zoom, f.ads) + (f.dashT > 0 ? 9 : 0) + (f.ultT > 0.6 ? 3 : 0), dt); this.scoped = g.type === 'rail' && f.ads > 0.9; camera.updateMatrixWorld(); view.update(step, sp, f.ads, f.reloadT > 0 ? 1 - f.reloadT / (g.reload * f.mods.reload) : 0, f.grounded, f.vel.y); if ((this.sunT -= dt) <= 0) { this.sunT = 0.12; this.sunlit = !stage.world.ray(eye, SUN_DIR, 150); } view.relight(camera, this.sunlit, dt); f.yaw = this.yaw; f.pitch = this.pitch; listen(eye.x, eye.z, this.yaw);
    } else { const u = this.units.get(this.spect); if (u?.vis) { const fw = new THREE.Vector3(Math.sin(u.yaw), 0, Math.cos(u.yaw)); const eye = u.pos.clone().add(new THREE.Vector3(0, 1.9, 0)), want = fw.clone().multiplyScalar(-3.6).setY(0.9), h = stage.world.ray(eye, want.clone().normalize(), 3.8); this.specPos.lerp(eye.clone().addScaledVector(want.normalize(), Math.max(0.4, (h?.t ?? 3.8) - 0.3)), 1 - Math.exp(-7 * dt)); camera.position.copy(this.specPos); camera.lookAt(eye.addScaledVector(fw, 5)); } else this.specPos.copy(camera.position); this.fov(settings.fov, dt); camera.updateMatrixWorld(); }
    if ((this.cullT -= dt) <= 0) { this.cullT = 0.25; const c = camera.position; for (const b of this.boxes) b.mesh.visible = Math.hypot(b.pos.x - c.x, b.pos.z - c.z) < 58; } // 远处的箱子小到看不见，不必绘制
    this.moveUnits(step); this.moveThings(step); fx.update(step, innerHeight); stage.update(vis, camera.position); if (live) this.drawHud(vis, camera, hud);
  }
  private fov(v: number, dt: number) { const c = this.k.camera, n = c.fov + (v - c.fov) * (1 - Math.exp(-20 * dt)); if (Math.abs(n - c.fov) > 0.01) { c.fov = n; c.updateProjectionMatrix(); } }
  private moveUnits(dt: number) {
    if (dt) this.corpses = this.corpses.filter(c => { if (c.corpse(dt)) return true; this.scene.remove(c.root); c.dispose(); return false; });
    if (this.offset === null || !dt) return; const ts = this.now - MATCH.interp, ear = this.k.camera.position;
    for (const u of this.units.values()) {
      const b = u.buf; while (b.length > 2 && b[1].ts <= ts) b.shift(); const s = b[0]; if (!s) continue; const stale = ts - u.seen > 260; if (stale || ts < s.ts - 60) { u.fig.root.visible = u.vis = false; if (u.laser) u.laser.visible = false; if (ts - u.seen > 15000) this.remove(u); continue; }
      const e = b[1] ?? s, k = e === s ? 1 : clamp((ts - s.ts) / (e.ts - s.ts), 0, 1), old = u.pos.clone(); u.pos.lerpVectors(s.p, e.p, k); u.yaw = s.a + wrap(e.a - s.a) * k; u.pitch = s.b + (e.b - s.b) * k; if (!u.vis) { u.vel.set(0, 0, 0); u.vis = true; } else u.vel.lerp(u.pos.clone().sub(old).divideScalar(dt), 1 - Math.exp(-14 * dt)); const air = Math.abs(u.vel.y) > 1.6;
      u.fig.root.visible = true; u.fig.root.position.copy(u.pos); u.fig.update(dt, { vx: u.vel.x, vz: u.vel.z, yaw: u.yaw, pitch: u.pitch, air }); u.hitT -= dt; const near = u.pos.distanceTo(ear); if (!u.mech) { const c = u.flags & FLAG.cloak ? (u.ally ? 0.55 : near < 5 ? 0.6 : 0.97) : 0; u.cloak += (c - u.cloak) * (1 - Math.exp(-9 * dt)); u.fig.setCloak(u.cloak); u.fig.setXray(!!(u.flags & FLAG.reveal) || u.ally, u.ally ? 0x4fa8ff : ENEMY); if (u.flags & FLAG.ult && Math.random() < dt * 14) this.k.fx.emit(u.pos.clone().setY(u.pos.y + 1), AGENTS[u.info!.agent].color, 1, 1.2, 0.22, 0.6, -2); } else u.fig.setXray(!!(u.flags & 8));
      const sp = Math.hypot(u.vel.x, u.vel.z); if (sp > 1 && !air) { u.foot += sp * dt; if (u.foot > (u.mech ? 2 : 2.3)) { u.foot = 0; sfx.step(u.pos); } } if (sp > 22 && !u.mech && u.foot >= 0) { u.foot = -3; sfx.dash(u.pos); }
      if (u.mech === 'sniper') { const on = !!(u.flags & 1); if (on && !u.laser) { u.laser = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 1).translate(0, 0, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3a4a).multiplyScalar(2), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false })); this.scene.add(u.laser); } if (u.laser) { u.laser.visible = on; if (on) { const o = u.pos.clone().setY(1.2 * u.fig.scale), c = Math.cos(u.pitch), d = new THREE.Vector3(Math.sin(u.yaw) * c, Math.sin(u.pitch), Math.cos(u.yaw) * c); u.laser.position.copy(o); u.laser.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d); u.laser.scale.set(1, 1, this.k.stage.world.ray(o, d, 80)?.t ?? 80); } } }
    }
  }
  private moveThings(dt: number) {
    if (!dt) return; const fx = this.k.fx, w = this.k.stage.world; for (const [n, x] of this.nades) { x.v.y -= 12 * dt; x.m.position.addScaledVector(x.v, dt); fx.emit(x.m.position, 0x55e6ff, 1, 0.4, 0.2, 0.3, 0); if ((x.t -= dt) <= 0) this.drop(this.nades, n); }
    for (const [n, x] of this.bolts) { const l = x.v.length() * dt, d = x.v.clone().normalize(), h = w.ray(x.m.position, d, l); if (x.k === 2) fx.emit(x.m.position, 0xff8a3a, 2, 0.8, 0.35, 0.35, 0); if (h || (x.t -= dt) <= 0) { if (h && x.k !== 2) fx.impact(x.m.position.clone().addScaledVector(d, h.t), h.n); this.drop(this.bolts, n); } else x.m.position.addScaledVector(d, l); }
    for (const v of this.walls.values()) { v.hit = Math.max(0, v.hit - dt); const u = (v.m.material as THREE.ShaderMaterial).uniforms; u.hp.value = v.w.hp; u.hit.value = v.hit * 3; u.t.value = this.t; } this.zones = this.zones.filter(z => { z.t -= dt; z.m.scale.y = Math.min(1, z.t * 2); if (Math.random() < dt * 16) { const a = Math.random() * 6.28, r = Math.random() * 4; fx.emit(z.m.position.clone().add(new THREE.Vector3(Math.cos(a) * r, 0.2, Math.sin(a) * r)), 0x5dffa0, 1, 0.5, 0.14, 1, -3); } if (z.t > 0) return true; this.scene.remove(z.m); return false; });
    this.drops = this.drops.filter(d => { d.t += dt; if (d.t > 1e8) { this.scene.remove(d.m); d.beam.visible = false; return false; } const k = clamp(d.t / d.eta, 0, 1); d.m.position.y = 60 * (1 - k); d.m.rotation.y += dt * 0.8; return true; }); this.shots = this.shots.filter(s => (s.t -= dt) > 0); const open = MATCH.time - this.left >= MATCH.extractOpen; for (const b of this.beacons) (b.material as THREE.ShaderMaterial).uniforms.o.value = open ? 0.55 + Math.sin(this.t * 2.4) * 0.12 : 0.12;
  }
  private drawHud(dt: number, cam: THREE.PerspectiveCamera, hud: Hud) {
    const f = this.f, p = f.pos, blips: Blip[] = [], elapsed = MATCH.time - this.left, open = elapsed >= MATCH.extractOpen, dist = (x: number, z: number) => Math.round(Math.hypot(x - p.x, z - p.z)); for (const b of this.boxes) if (!b.info.empty && (b.info.tier >= 2 || b.info.kind) && dist(b.info.p[0], b.info.p[2]) < 60) blips.push({ x: b.info.p[0], z: b.info.p[2], c: `#${TIER_COLOR[b.info.tier].toString(16).padStart(6, '0')}`, s: b.info.kind === 2 ? 6 : 3, edge: b.info.kind === 2 });
    this.s.ext.forEach((e, i) => { hud.tag(`x${i}`, new THREE.Vector3(e.x, 3, e.z), cam, open ? 'ext' : 'ext off', `<i>◆</i>撤离点 ${'ABC'[i]}<br>${open ? `${dist(e.x, e.z)}m` : '未开放'}`, true); blips.push({ x: e.x, z: e.z, c: open ? '#4dffa6' : '#8a9aa5', s: 8, edge: true, label: 'ABC'[i] }); });
    for (const d of this.drops) { hud.tag(`d${d.x}${d.z}`, new THREE.Vector3(d.x, 3, d.z), cam, 'drop', `<i>▼</i>空投 ${Math.max(0, Math.ceil(d.eta - d.t))}s<br>${dist(d.x, d.z)}m`, true); blips.push({ x: d.x, z: d.z, c: '#ffc23d', s: 7, edge: true, label: '!' }); } for (const b of this.boxes) if (b.info.kind === 2 && !b.info.empty) hud.tag(`d${b.info.id}`, b.pos.clone().setY(3), cam, 'drop', `<i>▼</i>空投<br>${dist(b.pos.x, b.pos.z)}m`, true);
    for (const [id, x, z] of this.marks) { hud.tag(`m${id}`, new THREE.Vector3(x, 2.6, z), cam, 'bounty', `<i>💰</i>悬赏<br>${dist(x, z)}m`, true); blips.push({ x, z, c: '#ffc23d', s: 6, edge: true, label: '¥' }); }
    const fw = f.forward(), eye = f.eye(); for (const u of this.units.values()) { if (!u.vis) continue; const top = u.pos.clone(); top.y += 2.05 * u.fig.scale; const v = u.pos.clone().setY(u.pos.y + 1).sub(eye), l = v.length(), looking = v.dot(fw) / l > 0.997 && l < 70, name = u.info ? esc(u.info.name) : MECHS[u.mech!].name; if (u.ally || u.hitT > 0 || (looking && u.cloak < 0.3 && this.k.stage.world.sees(eye, u.pos.clone().setY(u.pos.y + 1.2)))) hud.tag(`u${u.id}`, top, cam, u.ally ? 'ally' : u.mech === 'boss' ? 'foe boss' : 'foe', `<b>${name}</b><s style="--k:${Math.round(u.hp * 100)}%"></s>`); if (u.ally) blips.push({ x: u.pos.x, z: u.pos.z, c: '#4fa8ff', s: 5, edge: true }); else if (u.flags & 8) blips.push({ x: u.pos.x, z: u.pos.z, c: '#ff4a3a', s: u.mech ? 3.5 : 5 }); } for (const s of this.shots) blips.push({ x: s.x, z: s.z, c: `rgba(255,74,58,${Math.min(1, s.t)})`, s: 5, edge: true });
    if ((this.mapT -= dt) <= 0) { this.mapT = 0.04; hud.minimap(this.k.stage.map, p.x, p.z, this.yaw, blips, this.k.stage.world.places); } const b = this.phase === 'play' ? this.aimed() : null, value = valueOf(this.bag.map(i => i[1])); const objective = !open ? `搜刮物资，活下去 · 撤离点 ${Math.ceil(MATCH.extractOpen - elapsed)} 秒后开放` : this.left < 150 ? '时间不多了，立刻撤离！' : value > 3000 ? '收获不小，考虑撤离' : '继续搜刮，或前往撤离点';
    hud.update(dt, { me: this.me, f, agent: this.s.agent, left: this.left, threat: this.threat, ping: this.k.conn.rtt, prompt: this.phase === 'count' ? `${Math.ceil(this.wait)} 秒后开始` : b ? `[F] 搜索 ${b.info.name}` : f.reloadT <= 0 && f.ammo[f.wi].mag === 0 && f.ammo[f.wi].reserve === 0 ? '弹药耗尽，切换武器或搜索箱子补充' : '', pending: this.choosing ? 0 : this.aug?.pending ?? 0, cross: 4 + (f.spread() * innerHeight) / 2 / Math.tan((cam.fov * Math.PI) / 360), scoped: this.scoped, bag: this.bag, cap: this.cap, objective, open: this.open }, cam);
  }
}
