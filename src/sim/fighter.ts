import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { AGENTS, PLAYER, type AgentId } from './config';
import { buildMods, type Mods } from './build';
import { FREE_KIT, gun } from './items';
import type { World } from './world';

export const STEP = 1 / 60, EYE = 1.62;
export const BTN = { fire: 1, click: 2, aim: 4, jump: 8, dash: 16, reload: 32, skill: 64, ult: 128, med: 256, cell: 512 };
const HALF_H = 0.5, RADIUS = 0.4, CENTER = HALF_H + RADIUS;

/** 一个固定步长的输入。q 序号，x/z 移动，a/p 视角，b 按键位，w 武器槽，r 开枪时画面对应的服务器时间 */
export interface Cmd { q: number; x: number; z: number; a: number; p: number; b: number; w: number; r: number }
/** 预测所需的全部状态；数字数组顺序见 snap() */
export interface FighterState { p: number[]; v: number[]; n: number[]; am: number[]; sl: [string, string] }
export interface Shot { origin: THREE.Vector3; dirs: THREE.Vector3[]; gun: string; burst: boolean; air: boolean }
export interface StepResult { shot: Shot | null; skill: boolean; ult: boolean; dashed: boolean; jumped: boolean; pad: boolean; reloading: boolean; landed: number }

function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** 移动、武器和技能计时的确定性模拟：客户端用来预测，服务器用来裁定，两边必须跑同一份代码 */
export class Fighter {
  readonly pos = new THREE.Vector3(); readonly vel = new THREE.Vector3(); yaw = 0; pitch = 0; grounded = false;
  slots: [string, string] = [...FREE_KIT]; ammo = [{ mag: 0, reserve: 0 }, { mag: 0, reserve: 0 }]; wi = 0;
  reloadT = 0; fireCd = 0; bloom = 0; ads = 0;
  dashT = 0; dashes = 0; dashCd = 0; airJumps = 0; skill = 0; skillCd = 0; ult = 0; ultT = 0; galeT = 0; cloakT = 0; slowT = 0; shots = 0; padCd = 0; runT = 0;
  mods: Mods;
  private dir = new THREE.Vector3(); private body: RAPIER.RigidBody; private col: RAPIER.Collider; private kcc: RAPIER.KinematicCharacterController;

  constructor(private world: World, public agent: AgentId) {
    this.mods = buildMods(agent, new Set(), {}, { pack: null });
    const w = world.physics;
    this.body = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()); this.col = w.createCollider(RAPIER.ColliderDesc.capsule(HALF_H, RADIUS), this.body);
    this.kcc = w.createCharacterController(0.02); this.kcc.setMaxSlopeClimbAngle(Math.PI / 4); this.kcc.enableAutostep(0.4, 0.2, false); this.kcc.enableSnapToGround(0.3);
  }
  dispose() { this.world.physics.removeCharacterController(this.kcc); this.world.physics.removeRigidBody(this.body); }

  reset(x: number, z: number, slots: [string, string], mods: Mods, ultStart = 0) {
    this.mods = mods; this.slots = [...slots]; this.vel.set(0, 0, 0); this.pitch = 0; this.yaw = Math.atan2(x, z); this.grounded = false;
    this.ammo = slots.map((_, i) => ({ mag: this.magOf(i), reserve: this.reserveOf(i) }));
    this.wi = this.reloadT = this.fireCd = this.bloom = this.ads = this.dashT = this.dashCd = this.airJumps = this.skillCd = this.ultT = this.galeT = this.cloakT = this.slowT = this.shots = this.padCd = this.runT = 0;
    this.dashes = mods.dashMax; this.skill = mods.skillMax; this.ult = ultStart; this.teleport(x, 0.05, z);
  }
  teleport(x: number, y: number, z: number) { this.pos.set(x, y, z); this.body.setTranslation({ x, y: y + CENTER, z }, true); this.world.physics.propagateModifiedBodyPositionsToColliders(); }
  gun(i = this.wi) { return gun(this.slots[i]); }
  magOf(i: number) { return Math.round(gun(this.slots[i]).mag * this.mods.mag); }
  reserveOf(i: number) { return gun(this.slots[i]).mag * 5; }
  addAmmo(k: number) { this.ammo.forEach((a, i) => { a.reserve = Math.min(this.reserveOf(i), a.reserve + Math.ceil(gun(this.slots[i]).mag * k)); }); }
  setSlot(i: number, id: string) { this.slots[i] = id; this.ammo[i] = { mag: this.magOf(i), reserve: this.reserveOf(i) }; if (this.wi === i) { this.reloadT = 0; this.fireCd = 0.35; this.bloom = 0; } }
  eye(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + EYE, this.pos.z); }
  chest(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + 1.1, this.pos.z); }
  forward(out = new THREE.Vector3()) { const c = Math.cos(this.pitch); return out.set(-Math.sin(this.yaw) * c, Math.sin(this.pitch), -Math.cos(this.yaw) * c); }
  private wish(mx: number, mz: number) { const s = Math.sin(this.yaw), c = Math.cos(this.yaw), v = new THREE.Vector3(mx * c - mz * s, 0, -mx * s - mz * c); return v.lengthSq() > 1 ? v.normalize() : v; }

  get running() { return this.runT >= PLAYER.runDelay; }
  get overload() { return this.agent === 'gale' && this.ultT > 0; }
  get hunting() { return this.agent === 'shade' && this.ultT > 0; }
  spread() { const d = this.gun(); return THREE.MathUtils.lerp(d.spread, d.adsSpread, this.ads) + this.bloom + (this.mods.twin ? 0.012 : 0) + (this.grounded || this.mods.aerial ? 0 : 0.012); }

  step(c: Cmd): StepResult {
    const m = this.mods, on = (b: number) => (c.b & b) !== 0, out: StepResult = { shot: null, skill: false, ult: false, dashed: false, jumped: false, pad: false, reloading: false, landed: 0 };
    this.yaw = c.a; this.pitch = c.p;
    if (c.w !== this.wi) { this.wi = c.w; this.reloadT = 0; this.fireCd = 0.22; this.bloom = 0; }
    for (const k of ['ultT', 'galeT', 'cloakT', 'slowT', 'padCd', 'fireCd'] as const) this[k] = Math.max(0, this[k] - STEP);
    if (this.dashes < m.dashMax) { if ((this.dashCd -= STEP) <= 0) { this.dashes++; this.dashCd = this.dashes < m.dashMax ? m.dashCd : 0; } }
    if (this.skill < m.skillMax) { if ((this.skillCd -= STEP) <= 0) { this.skill++; this.skillCd = this.skill < m.skillMax ? m.skillCd : 0; } }

    // 移动
    if (on(BTN.jump) && (this.grounded || this.airJumps < m.airJumps)) { if (!this.grounded) this.airJumps++; this.vel.y = PLAYER.jump; this.grounded = false; out.jumped = true; }
    if (on(BTN.dash) && this.dashes > 0 && this.dashT <= 0) {
      this.dir = (c.x || c.z ? this.wish(c.x, c.z) : this.wish(0, 1)).normalize(); this.dashes--; this.dashT = PLAYER.dashTime; if (this.dashCd <= 0) this.dashCd = m.dashCd;
      if (m.gale) this.galeT = 2; if (m.ghost) this.cloakT = Math.max(this.cloakT, 1.5); out.dashed = true;
    }
    const d = this.gun(), a = this.ammo[this.wi], aim = on(BTN.aim) && this.reloadT <= 0; this.ads += (+aim - this.ads) * (1 - Math.exp(-16 * STEP));
    if (this.dashT > 0) { this.dashT -= STEP; this.vel.copy(this.dir).multiplyScalar(PLAYER.dashSpeed); if (this.dashT <= 0) { this.dashT = 0; this.vel.multiplyScalar(0.3); } } else {
      // 向前跑一小段后进入疾跑；开火、开镜、换弹会打断
      this.runT = c.z > 0.5 && !aim && this.fireCd <= 0 && this.reloadT <= 0 ? Math.min(PLAYER.runDelay, this.runT + STEP) : 0;
      const sp = m.speed * (this.running ? PLAYER.runMul : 1) * (aim ? PLAYER.adsSpeed : 1) * (this.slowT > 0 ? 0.65 : 1) * (this.cloakT > 0 && this.agent === 'shade' ? 1.25 : 1) * (this.hunting ? 1.25 : 1), moving = c.x !== 0 || c.z !== 0;
      const w = this.wish(c.x, c.z).multiplyScalar(sp), k = 1 - Math.exp(-(this.grounded ? 14 : moving ? 3.5 : 0.15) * STEP); this.vel.x += (w.x - this.vel.x) * k; this.vel.z += (w.z - this.vel.z) * k; this.vel.y -= PLAYER.gravity * STEP;
    }
    const want = { x: this.vel.x * STEP, y: this.vel.y * STEP, z: this.vel.z * STEP }, fall = this.vel.y, was = this.grounded;
    this.kcc.computeColliderMovement(this.col, want, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC); const mv = this.kcc.computedMovement();
    this.grounded = this.kcc.computedGrounded() && this.vel.y <= 0.01;
    if (this.grounded) { if (!was && fall < -3) out.landed = -fall; this.vel.y = -1; this.airJumps = 0; } else if (this.vel.y > 0 && mv.y < want.y * 0.3) this.vel.y = 0;
    this.teleport(this.pos.x + mv.x, this.pos.y + mv.y, this.pos.z + mv.z);
    if (this.grounded && this.padCd <= 0) for (const p of this.world.pads) if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < 1.1 && Math.abs(p.y - this.pos.y) < 0.5) { this.vel.set(p.vx, p.vy, p.vz); this.grounded = false; this.padCd = 0.5; this.dashT = 0; out.pad = true; }

    // 武器
    const over = this.overload; this.bloom *= Math.exp(-5 * STEP);
    if (this.reloadT > 0 && (this.reloadT -= STEP) <= 0) { this.reloadT = 0; const n = Math.min(this.magOf(this.wi) - a.mag, a.reserve); a.mag += n; a.reserve -= n; }
    const wants = on(BTN.click) || (d.auto && on(BTN.fire));
    if (wants && this.fireCd <= 0 && (a.mag > 0 || over)) {
      if (!over) a.mag--; this.reloadT = 0; this.cloakT = 0; this.fireCd = 60 / d.rpm / (over ? 1.5 : 1) / (this.galeT > 0 ? 1.4 : 1); this.shots = (this.shots + 1) % 6;
      const f = this.forward(), right = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize(), up = new THREE.Vector3().crossVectors(right, f), spread = this.spread(), rand = rng(c.q * 7919);
      const dirs = Array.from({ length: d.pellets * (m.twin ? 2 : 1) }, () => { const r = Math.sqrt(rand()) * spread, th = rand() * Math.PI * 2; return f.clone().addScaledVector(right, Math.cos(th) * r).addScaledVector(up, Math.sin(th) * r).normalize(); });
      out.shot = { origin: this.eye(), dirs, gun: this.slots[this.wi], burst: this.shots === 0, air: !this.grounded }; this.bloom = Math.min(0.035, this.bloom + d.bloom);
    } else if ((on(BTN.reload) || (wants && a.mag <= 0)) && this.reloadT <= 0 && a.mag < this.magOf(this.wi) && a.reserve > 0) { this.reloadT = d.reload * m.reload; out.reloading = true; }

    // 技能
    if (on(BTN.skill) && this.skill > 0) { this.skill--; if (this.skillCd <= 0) this.skillCd = m.skillCd; if (this.agent === 'shade') this.cloakT = 4; out.skill = true; }
    if (on(BTN.ult) && this.ult >= 1 && this.ultT <= 0) { this.ult = 0; this.ultT = AGENTS[this.agent].ultTime + m.ultBonus; if (this.overload) this.reloadT = 0; out.ult = true; }
    return out;
  }

  snap(): FighterState {
    return { p: this.pos.toArray(), v: this.vel.toArray(), am: this.ammo.flatMap(a => [a.mag, a.reserve]), sl: [...this.slots],
      n: [+this.grounded, this.wi, this.reloadT, this.fireCd, this.bloom, this.ads, this.dashT, this.dashes, this.dashCd, this.airJumps, this.skill, this.skillCd, this.ult, this.ultT, this.galeT, this.cloakT, this.slowT, this.shots, this.padCd, this.dir.x, this.dir.z, this.runT] };
  }
  restore(s: FighterState) {
    this.vel.fromArray(s.v); this.slots = [...s.sl]; this.ammo = [{ mag: s.am[0], reserve: s.am[1] }, { mag: s.am[2], reserve: s.am[3] }];
    let g = 0, x = 0, z = 0;
    [g, this.wi, this.reloadT, this.fireCd, this.bloom, this.ads, this.dashT, this.dashes, this.dashCd, this.airJumps, this.skill, this.skillCd, this.ult, this.ultT, this.galeT, this.cloakT, this.slowT, this.shots, this.padCd, x, z, this.runT] = s.n;
    this.grounded = !!g; this.dir.set(x, 0, z); this.teleport(s.p[0], s.p[1], s.p[2]);
  }
}

const LOOSE = new Set([4, 5, 12]); // 散布、开镜、大招充能的细微差异不值得校正
export function differs(a: FighterState, b: FighterState) {
  const far = (u: number[], v: number[], e: number) => u.some((x, i) => Math.abs(x - v[i]) > e);
  return far(a.p, b.p, 0.01) || far(a.v, b.v, 0.05) || far(a.am, b.am, 0) || a.sl[0] !== b.sl[0] || a.sl[1] !== b.sl[1] || a.n.some((x, i) => !LOOSE.has(i) && Math.abs(x - b.n[i]) > 0.03);
}

/** 射线与人形的命中检测，头部优先；pos 是脚底位置 */
export function rayBody(pos: THREE.Vector3, s: number, o: THREE.Vector3, d: THREE.Vector3): { t: number; head: boolean } | null {
  const ray = new THREE.Ray(o, d), out = new THREE.Vector3(), head = ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(pos.x, pos.y + 1.63 * s, pos.z), 0.25 * s), out);
  if (head) return { t: head.distanceTo(o), head: true };
  const w = 0.45 * s, body = ray.intersectBox(new THREE.Box3(new THREE.Vector3(pos.x - w, pos.y, pos.z - w), new THREE.Vector3(pos.x + w, pos.y + 1.45 * s, pos.z + w)), out);
  return body ? { t: body.distanceTo(o), head: false } : null;
}
/** 力场护盾：宽 4.2 高 2.8 的立面 */
export const WALL = { w: 4.2, h: 2.8, hp: 420, time: 7 };
export function rayWall(p: { x: number; y: number; z: number }, yaw: number, o: THREE.Vector3, d: THREE.Vector3): number | null {
  const nx = Math.sin(yaw), nz = Math.cos(yaw), den = d.x * nx + d.z * nz; if (Math.abs(den) < 1e-5) return null;
  const t = ((p.x - o.x) * nx + (p.z - o.z) * nz) / den; if (t < 0) return null;
  const side = (o.x + d.x * t - p.x) * nz - (o.z + d.z * t - p.z) * nx, y = o.y + d.y * t - p.y;
  return Math.abs(side) < WALL.w / 2 && y > 0 && y < WALL.h ? t : null;
}
export function shotDamage(id: string, t: number, head: boolean) { const d = gun(id); return d.damage * (t <= d.falloff ? 1 : Math.max(0.35, 1 - (t - d.falloff) / d.falloff)) * (head ? d.head : 1); }
