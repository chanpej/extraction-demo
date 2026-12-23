import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { HEROES, PARRY, PLAYER, SPELL, STEALTH, SWINGS, type HeroId } from './config';
import { buildMods, type Mods } from './build';
import type { World } from './world';

export const STEP = 1 / 60, EYE = 1.62;
export const BTN = { fire: 1, alt: 4, jump: 8, shift: 16, reload: 32, skill: 64, ult: 128, med: 256, tonic: 512, sneak: 1024, relic: 2048, run: 4096 };
const HALF_H = 0.5, RADIUS = 0.4, CENTER = HALF_H + RADIUS, clamp = THREE.MathUtils.clamp;
/** 一个固定步长的输入。q 序号，x/z 移动，a/p 视角，b 按键位，r 出手时画面对应的服务器时间 */
export interface Cmd { q: number; x: number; z: number; a: number; p: number; b: number; r: number }
/** 预测所需的全部状态；n 的顺序见 KEYS */
export interface FighterState { p: number[]; v: number[]; g: number; n: number[] }
export interface StepResult { swing: number; strike: number; cast: number; volley: boolean; punch: number; beam: boolean; shift: boolean; skill: boolean; ult: boolean; jumped: boolean; pad: boolean; reloading: boolean; guard: boolean; landed: number; blink: THREE.Vector3 | null }
/** 位移动作种类 */
export const MOVE = { none: 0, slide: 1, hook: 2, punch: 3 };
const KEYS = ['mag', 'reloadT', 'atkCd', 'combo', 'comboT', 'swingT', 'swingK', 'altT', 'altCd', 'queue', 'queueT', 'shift', 'shiftCd', 'skill', 'skillCd', 'ult', 'ultT', 'moveT', 'moveK', 'mx', 'my', 'mz', 'airJ', 'cloakT', 'slowT', 'rootT', 'stunT', 'rageT', 'padCd', 'runT', 'jetT', 'parryT', 'guardCd', 'crouch', 'fury', 'furyT', 'landT'] as const;
type Nums = Record<(typeof KEYS)[number], number>;
export const ULT_KEY = KEYS.indexOf('ult'), ULTT_KEY = KEYS.indexOf('ultT');

/** 移动、攻击和技能计时的确定性模拟：客户端用来预测，服务器用来裁定，两边必须跑同一份代码 */
export class Fighter implements Nums {
  readonly pos = new THREE.Vector3(); readonly vel = new THREE.Vector3(); yaw = 0; pitch = 0; grounded = false; mods: Mods;
  mag = 0; reloadT = 0; atkCd = 0; combo = 0; comboT = 0; swingT = 0; swingK = 0; altT = 0; altCd = 0; queue = 0; queueT = 0; shift = 0; shiftCd = 0; skill = 0; skillCd = 0; ult = 0; ultT = 0; moveT = 0; moveK = 0; mx = 0; my = 0; mz = 0; airJ = 0; cloakT = 0; slowT = 0; rootT = 0; stunT = 0; rageT = 0; padCd = 0; runT = 0; jetT = 0; parryT = 0; guardCd = 0; crouch = 0; fury = 0; furyT = 0; landT = 0;
  private body: RAPIER.RigidBody; private col: RAPIER.Collider; private kcc: RAPIER.KinematicCharacterController;
  constructor(private world: World, public hero: HeroId) {
    this.mods = buildMods(hero, new Set(), {}, { pack: null, c: [null, null] }); const w = world.physics;
    this.body = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()); this.col = w.createCollider(RAPIER.ColliderDesc.capsule(HALF_H, RADIUS), this.body); this.kcc = w.createCharacterController(0.02); this.kcc.setMaxSlopeClimbAngle(Math.PI / 4); this.kcc.enableAutostep(0.4, 0.2, false); this.kcc.enableSnapToGround(0.3);
  }
  dispose() { this.world.physics.removeCharacterController(this.kcc); this.world.physics.removeRigidBody(this.body); }
  reset(x: number, z: number, mods: Mods, ultStart = 0) { this.mods = mods; for (const k of KEYS) this[k] = 0; this.mag = mods.mag; this.shift = mods.shiftMax; this.skill = mods.skillMax; this.ult = ultStart; this.vel.set(0, 0, 0); this.pitch = 0; this.yaw = Math.atan2(x, z); this.grounded = false; this.teleport(x, 0.05, z); }
  teleport(x: number, y: number, z: number) { this.pos.set(x, y, z); this.body.setTranslation({ x, y: y + CENTER, z }, true); this.world.physics.propagateModifiedBodyPositionsToColliders(); }
  eye(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + EYE - STEALTH.low * this.crouch, this.pos.z); }
  chest(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + 1.1 - 0.4 * this.crouch, this.pos.z); }
  /** 身高；潜行时蹲低，矮墙就能挡住 */
  get tall() { return 1.85 - 0.55 * this.crouch; }
  forward(out = new THREE.Vector3()) { const c = Math.cos(this.pitch); return out.set(-Math.sin(this.yaw) * c, Math.sin(this.pitch), -Math.cos(this.yaw) * c); }
  private wish(mx: number, mz: number) { const s = Math.sin(this.yaw), c = Math.cos(this.yaw), v = new THREE.Vector3(mx * c - mz * s, 0, -mx * s - mz * c); return v.lengthSq() > 1 ? v.normalize() : v; }
  /** 正在疾跑；runT 从 0 到 1 表示起步的程度 */
  get running() { return this.runT > 0.55; }
  get blocking() { return this.hero === 'warden' && this.altT > 0; }
  /** 刚举起格挡的一瞬间算弹反；连续乱按不会一直处于弹反状态 */
  get parrying() { return this.blocking && this.parryT > 0; }
  get hunting() { return this.hero === 'warden' && this.ultT > 0; }
  /** 攻击间隔倍率 */
  get haste() { return this.mods.atk * (1 - this.fury * 0.08) * (this.rageT > 0 ? 0.69 : 1) * (this.hunting ? 0.85 : 1); }

  /** 用碰撞控制器移动一段位移 */
  /** 贴地行走。物理引擎偶尔会把平地当成障碍，让人顿一下：没走够时抬高几厘米重走这一步，再落回地面；真撞上墙时两次都走不动 */
  private walk(dx: number, dy: number, dz: number) {
    const x = this.pos.x, y = this.pos.y, z = this.pos.z, was = this.grounded, m = { ...this.slide(dx, dy, dz) }, want = Math.hypot(dx, dz), got = Math.hypot(m.x, m.z); if (!was || dy > 0 || want < 1e-3 || got > want * 0.98) return m;
    const x1 = this.pos.x, y1 = this.pos.y, z1 = this.pos.z; this.teleport(x, y + 0.06, z); const r = { ...this.slide(dx, 0, dz) }, far = Math.hypot(r.x, r.z) > got + want * 0.02; if (!far) this.teleport(x1, y1 + 0.001, z1); const d = this.slide(0, far ? dy - 0.06 : -0.001, 0); return far ? { x: r.x, y: r.y + d.y + 0.06, z: r.z } : m;
  }
  private slide(dx: number, dy: number, dz: number) { this.kcc.computeColliderMovement(this.col, { x: dx, y: dy, z: dz }, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC); const m = this.kcc.computedMovement(); this.teleport(this.pos.x + m.x, this.pos.y + m.y, this.pos.z + m.z); return m; }

  step(c: Cmd): StepResult {
    const m = this.mods, h = HEROES[this.hero], on = (b: number) => (c.b & b) !== 0, out: StepResult = { swing: -1, strike: -1, cast: 0, volley: false, punch: 0, beam: false, shift: false, skill: false, ult: false, jumped: false, pad: false, reloading: false, guard: false, landed: 0, blink: null };
    this.yaw = c.a; this.pitch = c.p; this.crouch = clamp(this.crouch + (on(BTN.sneak) ? 1 : -1) * STEP * 7, 0, 1); for (const k of ['atkCd', 'altCd', 'comboT', 'cloakT', 'slowT', 'rootT', 'stunT', 'rageT', 'ultT', 'padCd', 'jetT', 'parryT', 'guardCd', 'furyT', 'landT'] as const) this[k] = Math.max(0, this[k] - STEP); if (this.furyT <= 0) this.fury = 0;
    if (this.shift < m.shiftMax && (this.shiftCd -= STEP) <= 0) { this.shift++; this.shiftCd = this.shift < m.shiftMax ? m.shiftCd : 0; } if (this.skill < m.skillMax && (this.skillCd -= STEP) <= 0) { this.skill++; this.skillCd = this.skill < m.skillMax ? m.skillCd : 0; }
    const free = this.stunT <= 0, mobile = free && this.rootT <= 0; if (this.comboT <= 0) this.combo = 0;

    // —— 右键：格挡 / 蓄力拳 / 三重低语 / 光链 ——
    const alt = on(BTN.alt) && free && this.moveK !== MOVE.punch; let busy = false;
    if (this.hero === 'warden') { if (alt) { this.swingT = 0; if (this.altT <= 0) { out.guard = true; this.parryT = this.guardCd <= 0 ? PARRY.window : 0; this.guardCd = PARRY.cd; } this.altT += STEP; busy = true; } else this.altT = 0; }
    else if (this.hero === 'rivet') { if (alt && this.altCd <= 0 && mobile) { this.altT = Math.min(1, this.altT + STEP * m.charge); busy = true; } else { if (this.altT > 0.12 && mobile) { const f = this.forward().setY(0).normalize(); this.mx = f.x; this.mz = f.z; this.my = this.altT; this.moveK = MOVE.punch; this.moveT = SPELL.punch.time * (0.45 + this.altT * 0.55); this.altCd = 4.5 * (m.shiftCd / HEROES.rivet.shift.cd) * m.punchCd; out.punch = this.altT; } this.altT = 0; } }
    else if (this.hero === 'binder') { if (alt && this.altCd <= 0 && this.reloadT <= 0) { this.altT += STEP; busy = true; if (this.altT >= SPELL.whisper.charge) { this.altT = 0; this.altCd = SPELL.whisper.cd * (m.volley > 3 ? 0.75 : 1); this.queue = m.volley; this.queueT = 0; out.volley = true; } } else this.altT = 0; }
    else if (alt) { out.beam = true; busy = true; this.altT = Math.min(1, this.altT + STEP * 3); } else this.altT = Math.max(0, this.altT - STEP * 4);

    // —— 位移技能 ——
    if (on(BTN.jump) && mobile && this.moveK === 0 && this.landT <= 0 && (this.grounded || this.airJ < m.airJumps)) { if (!this.grounded) this.airJ++; this.vel.y = PLAYER.jump; this.grounded = false; out.jumped = true; }
    if (on(BTN.shift) && mobile && this.shift > 0 && this.moveK === 0) {
      const d = c.x || c.z ? this.wish(c.x, c.z).normalize() : this.wish(0, 1).normalize(); let ok = true;
      if (this.hero === 'warden') { const e = this.eye(), f = this.forward(), hit = this.world.ray(e, f, SPELL.hook.range); if (hit && hit.t > 3) { const t = e.addScaledVector(f, hit.t - 0.7); this.mx = t.x; this.my = Math.max(0.4, t.y - 0.6); this.mz = t.z; this.moveK = MOVE.hook; this.moveT = SPELL.hook.time; } else ok = false; }
      else if (this.hero === 'rivet') { this.vel.set(d.x * SPELL.leap[0], SPELL.leap[1], d.z * SPELL.leap[0]); this.grounded = false; this.jetT = 0.9; }
      else if (this.hero === 'binder') { out.blink = this.pos.clone(); this.slide(0, 0.45, 0); for (let i = 0; i < SPELL.blink; i++) this.slide(d.x, 0, d.z); this.vel.set(d.x * 4, 0, d.z * 4); }
      else { this.mx = d.x; this.mz = d.z; this.moveK = MOVE.slide; this.moveT = 0.36; this.cloakT = Math.max(this.cloakT, 0.7); }
      if (ok) { this.shift--; if (this.shiftCd <= 0) this.shiftCd = m.shiftCd; if (m.ghost) this.cloakT = Math.max(this.cloakT, 1.5); out.shift = true; }
    }

    // —— 移动 ——
    const was = this.grounded, fall = this.vel.y;
    if (this.moveK && (!mobile || (this.moveT -= STEP) <= 0)) { if (this.moveK !== MOVE.hook) this.vel.multiplyScalar(0.35); this.moveK = 0; this.moveT = 0; }
    if (this.moveK === MOVE.slide) this.vel.set(this.mx * SPELL.glide, -2, this.mz * SPELL.glide); else if (this.moveK === MOVE.punch) this.vel.set(this.mx * SPELL.punch.speed, -1, this.mz * SPELL.punch.speed);
    else if (this.moveK === MOVE.hook) { const d = new THREE.Vector3(this.mx, this.my, this.mz).sub(this.pos), l = d.length(); if (l < 1.6 || on(BTN.jump)) { this.moveK = 0; this.vel.multiplyScalar(0.45); this.vel.y = Math.max(this.vel.y, 6); } else this.vel.copy(d.divideScalar(l)).multiplyScalar(SPELL.hook.speed); }
    else {
      // 跑步按真人的节奏来：起步要蹬地加速，松手会滑半步，侧移和后退明显更慢，出手时脚步放慢
      const rush = on(BTN.run) && c.z > 0.5 && !on(BTN.sneak) && !busy && this.swingT <= 0 && this.atkCd <= 0.05 && this.landT <= 0; this.runT = clamp(this.runT + (rush ? STEP / PLAYER.runUp : -STEP / 0.22), 0, 1);
      const moving = c.x !== 0 || c.z !== 0, ramp = this.runT * this.runT * (3 - 2 * this.runT), side = c.z < -0.1 ? 0.7 : c.z < 0.1 ? 0.88 : 1, act = this.swingT > 0 || this.atkCd > 0.12 ? (h.melee ? 0.62 : 0.8) : 1;
      const sp = !mobile ? 0 : m.speed * side * act * (on(BTN.sneak) ? STEALTH.speed : 1) * (1 + (PLAYER.runMul - 1) * ramp) * (this.landT > 0.1 ? 0.55 : 1) * (this.slowT > 0 ? 0.65 : 1) * (busy ? (this.hero === 'warden' ? 0.55 : 0.75) : 1) * (this.hunting ? 1.25 : 1) * (this.cloakT > 0 ? 1.12 : 1), w = this.wish(c.x, c.z).multiplyScalar(sp);
      const dx = w.x - this.vel.x, dz = w.z - this.vel.z, l = Math.hypot(dx, dz), grip = this.grounded ? (moving ? PLAYER.accel : PLAYER.brake) : this.jetT > 0 ? 5 : moving ? 8 : 0.6, k = Math.min(1, (Math.max(grip, this.grounded ? l * 6.5 : 0) * STEP) / Math.max(l, 1e-4)); this.vel.x += dx * k; this.vel.z += dz * k; this.vel.y -= PLAYER.gravity * STEP;
      if (this.swingT > 0 && h.melee && this.grounded) { const f = this.forward().setY(0).normalize(), go = moving ? 16 : 9; this.vel.x += f.x * go * STEP; this.vel.z += f.z * go * STEP; } // 挥砍时身体前送
    }
    const want = this.vel.y * STEP, mv = this.walk(this.vel.x * STEP, want, this.vel.z * STEP); this.grounded = this.kcc.computedGrounded() && this.vel.y <= 0.01;
    if (this.grounded) { if (!was && fall < -3) { out.landed = -fall; this.landT = fall < -8 ? 0.4 : 0.1; } if (this.moveK === 0) this.vel.y = -1; this.airJ = 0; this.jetT = 0; } else if (this.vel.y > 0 && mv.y < want * 0.3) this.vel.y = 0;
    if (this.grounded && this.padCd <= 0) for (const p of this.world.pads) if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < 1.1 && Math.abs(p.y - this.pos.y) < 0.5) { this.vel.set(p.vx, p.vy, p.vz); this.grounded = false; this.padCd = 0.5; this.moveK = 0; out.pad = true; }

    // —— 普攻 ——
    if (this.reloadT > 0 && (this.reloadT -= STEP) <= 0) { this.reloadT = 0; this.mag = m.mag; }
    if (this.swingT > 0 && (this.swingT -= STEP) <= 0) { this.swingT = 0; out.strike = this.swingK; }
    if (this.queue > 0 && (this.queueT -= STEP) <= 0) { this.queue--; this.queueT = 0.09; out.cast = 2; this.cloakT = 0; }
    if (on(BTN.fire) && free && !busy && this.atkCd <= 0 && this.swingT <= 0 && this.queue <= 0) {
      if (h.melee) { const set = SWINGS[this.hero as 'warden' | 'rivet'], s = set[this.combo % set.length]; this.swingK = this.combo % set.length; this.swingT = s.windup * this.haste; this.atkCd = s.gap * this.haste; this.combo = (this.combo + 1) % set.length; this.comboT = this.atkCd + 0.55; this.cloakT = 0; out.swing = this.swingK; }
      else if (this.reloadT <= 0) { if (this.mag > 0) { this.mag--; this.atkCd = SPELL[this.hero as 'binder' | 'lantern'].gap * this.haste; this.cloakT = 0; out.cast = 1; } else { this.reloadT = h.reload * m.atk; out.reloading = true; } }
    } else if (on(BTN.reload) && m.mag > 0 && this.reloadT <= 0 && this.mag < m.mag) { this.reloadT = h.reload * m.atk; out.reloading = true; }

    // —— 技能与大招 ——
    if (on(BTN.skill) && free && this.skill > 0) { this.skill--; if (this.skillCd <= 0) this.skillCd = m.skillCd; if (this.hero === 'warden') this.rageT = 5; out.skill = true; }
    if (on(BTN.ult) && free && m.ultOn && this.ult >= 1 && this.ultT <= 0) { this.ult = 0; this.ultT = h.ult.time; out.ult = true; }
    return out;
  }
  snap(): FighterState { return { p: this.pos.toArray(), v: this.vel.toArray(), g: +this.grounded, n: KEYS.map(k => this[k]) }; }
  restore(s: FighterState) { this.vel.fromArray(s.v); this.grounded = !!s.g; KEYS.forEach((k, i) => { this[k] = s.n[i]; }); this.teleport(s.p[0], s.p[1], s.p[2]); }
}
const LOOSE = new Set([ULT_KEY]); // 大招充能的细微差异不值得校正
export function differs(a: FighterState, b: FighterState) { const far = (u: number[], v: number[], e: number) => u.some((x, i) => Math.abs(x - v[i]) > e); return far(a.p, b.p, 0.01) || far(a.v, b.v, 0.05) || a.n.some((x, i) => !LOOSE.has(i) && Math.abs(x - b.n[i]) > 0.03); }

/** 射线与人形的命中检测；pos 是脚底位置，pad 放宽判定（法术比子弹宽容） */
export function rayBody(pos: THREE.Vector3, s: number, o: THREE.Vector3, d: THREE.Vector3, pad = 0, tall = 1.85): number | null {
  const w = 0.42 * s + pad, hit = new THREE.Ray(o, d).intersectBox(new THREE.Box3(new THREE.Vector3(pos.x - w, pos.y - pad, pos.z - w), new THREE.Vector3(pos.x + w, pos.y + tall * s + pad, pos.z + w)), new THREE.Vector3()); return hit ? hit.distanceTo(o) : null;
}
/** 近战锥形判定：目标是否在身前 reach 米、夹角余弦大于 arc 的范围内 */
export function inSwing(eye: THREE.Vector3, yaw: number, pitch: number, pos: THREE.Vector3, scale: number, reach: number, arc: number) {
  const dx = pos.x - eye.x, dz = pos.z - eye.z, flat = Math.hypot(dx, dz), edge = flat - 0.42 * scale; if (edge > reach) return false; const top = pos.y + 1.9 * scale, aimY = eye.y + Math.tan(clamp(pitch, -1.2, 1.2)) * Math.min(flat, reach); if (aimY < pos.y - 1.1 || aimY > top + 1.1) return false; return flat < 0.7 * scale || (-dx * Math.sin(yaw) - dz * Math.cos(yaw)) / flat > arc;
}
/** 齿轮力场：宽 4.2 高 2.8 的立面 */
export const WALL = { w: 4.2, h: 2.8, hp: 420, time: 7 };
export function rayWall(p: { x: number; y: number; z: number }, yaw: number, o: THREE.Vector3, d: THREE.Vector3): number | null {
  const nx = Math.sin(yaw), nz = Math.cos(yaw), den = d.x * nx + d.z * nz; if (Math.abs(den) < 1e-5) return null; const t = ((p.x - o.x) * nx + (p.z - o.z) * nz) / den; if (t < 0) return null;
  const side = (o.x + d.x * t - p.x) * nz - (o.z + d.z * t - p.z) * nx, y = o.y + d.y * t - p.y; return Math.abs(side) < WALL.w / 2 && y > 0 && y < WALL.h ? t : null;
}
