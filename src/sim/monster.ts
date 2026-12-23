import * as THREE from 'three';
import { MONSTERS, type MonsterDef, type MonsterId } from './config';
import { newMarks } from './marks';
import type { P2 } from './nav';
import type { Agent } from './room';
import type { World } from './world';

/** fx/fz 是视线方向；weak 表示理智低，怪物会更大胆 */
export interface Prey { id: number; eye: THREE.Vector3; cloaked: boolean; detect: number; fx: number; fz: number; weak: boolean; hidden: boolean }
export type Cry = 'stalk' | 'notice' | 'chant';
export interface MonsterCtx { world: World; prey: Prey[]; claw(m: Monster): void; pounce(m: Monster, id: number): void; spit(m: Monster, from: THREE.Vector3, dir: THREE.Vector3): void; howl(m: Monster): void; sound(m: Monster, k: Cry): void; /** 正在正面攻击这个目标的怪物数量 */ busy(id: number): number }
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** 巡逻 → 察觉 →（潜伏者先跟踪，躲开视线再突袭）→ 交战 → 丢失目标后搜寻 */
export class Monster {
  readonly def: MonsterDef; readonly pos: THREE.Vector3; yaw = Math.random() * 6; hp: number; readonly maxHp: number; state: 'patrol' | 'search' | 'stalk' | 'combat' = 'patrol'; readonly track: { ts: number; p: THREE.Vector3 }[] = [];
  /** 身上的印记，见 marks.ts */ readonly marks = newMarks(); reactT = 0; dotT = 0; spread = false; earT = 0; loudAt = -1e9; loudR = 0;
  /** 出手前摇剩余时间；大于 0 时客户端播放蓄力动作 */
  windT = 0; slowT = 0; rootT = 0; stunT = 0; leapT = 0; tiredT = 0; /** 随难度变化：前摇倍率、允许几只近战同时动手 */ wind = 1; pack = 2; slammed = false; slammedBy: Agent | null = null; target = 0;
  private windK: 'claw' | 'pounce' = 'claw'; private leap = new THREE.Vector3(); private pounceCd = 0; private stalkT = 0; private patience = rnd(5, 11); private cryT = rnd(2, 6); private knock = new THREE.Vector3(); private path: P2[] = []; private last = new THREE.Vector3(); private seeT = 0; private lostT = 0; private repath = 0; private wait = Math.random() * 2; private cd = 0.6; private shots = 0; private gap = 0; private visible = false; private senseT = Math.random() * 0.15; private special = 4;
  constructor(readonly id: number, readonly kind: MonsterId, p: P2, private home: P2, private roam: number, hpMul: number, readonly damageMul: number) { this.def = MONSTERS[kind]; this.hp = this.maxHp = this.def.hp * hpMul; this.pos = new THREE.Vector3(p.x, 0, p.z); }
  get eye() { return new THREE.Vector3(this.pos.x, 1.6 * this.def.scale, this.pos.z); }
  get chest() { return new THREE.Vector3(this.pos.x, 1.05 * this.def.scale, this.pos.z); }
  get boss() { return this.kind === 'shog'; }
  /** 还没发现任何人：此时可以被暗杀 */
  /** 巡逻时正在走动 */
  get roaming() { return this.path.length > 0; }
  get unaware() { return this.state === 'patrol' && this.stunT <= 0; }
  get pouncing() { return this.windT > 0 && this.windK === 'pounce'; }
  /** 听到动静，过去看看 */
  alert(p: THREE.Vector3) { if (this.state === 'combat' || this.state === 'stalk' || this.kind === 'lure') return; this.state = 'search'; this.last.copy(p); this.path = []; this.repath = this.lostT = this.wait = 0; }
  /** 一出现就盯上某个人 */
  stalkOn(id: number, p: THREE.Vector3) { this.target = id; this.last.copy(p); this.state = this.def.stalk ? 'stalk' : 'search'; this.stalkT = 0; this.patience = rnd(9, 16); this.cryT = rnd(1.5, 3.5); this.lostT = 0; }
  /** 被幻钟吸引：放下手头的事走过去 */
  lured(p: THREE.Vector3) { if (this.windT > 0 || this.leapT > 0) return; this.state = 'search'; this.visible = false; this.seeT = -0.6; this.last.copy(p); this.lostT = 0; if (this.repath > 0.5 || !this.path.length) this.repath = 0; }
  /** 被打中：立刻锁定攻击者 */
  provoke(id: number, p: THREE.Vector3) { this.target = id; this.last.copy(p); this.lostT = 0; if (this.state !== 'combat') { this.state = 'combat'; this.path = []; this.repath = 0; this.cd = Math.max(this.cd, 0.35); } }
  /** 击退；体型越大越难推动 */
  push(dx: number, dz: number, v: number) { const k = this.boss ? 0.1 : this.kind === 'brute' ? 0.45 : 1; this.knock.set(dx, 0, dz).normalize().multiplyScalar(v * k); this.slammed = false; }
  stagger(t: number) { if (this.boss) t *= 0.25; this.stunT = Math.max(this.stunT, t); if (t > 0.2) { this.windT = 0; this.shots = 0; this.leapT = 0; } }

  private sense(c: MonsterCtx) {
    this.visible = false; let best = Infinity; const idle = this.state === 'patrol';
    for (const q of c.prey) {
      const dx = q.eye.x - this.pos.x, dz = q.eye.z - this.pos.z, dist = Math.hypot(dx, dz); if (q.hidden && dist > 4 && this.target !== q.id) continue; if (q.hidden && dist > 6) continue; if (dist > (idle ? this.def.sense * q.detect : 36) || (q.cloaked && dist > 3.5)) continue;
      if (idle && this.kind !== 'lure' && dist > 2.5 && (dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)) / dist < 0.25) continue; const s = dist * (q.id === this.target ? 0.7 : 1); if (s >= best || !c.world.sees(this.eye, q.eye)) continue; best = s; this.visible = true; this.target = q.id; this.last.copy(q.eye);
    }
  }
  private walk(dt: number, speed: number, look = true) {
    const t = this.path[0]; if (!t || this.rootT > 0) return; const dx = t.x - this.pos.x, dz = t.z - this.pos.z, d = Math.hypot(dx, dz), step = speed * dt * (this.slowT > 0 ? 0.6 : 1);
    if (d <= step) { this.pos.x = t.x; this.pos.z = t.z; this.path.shift(); } else { this.pos.x += (dx / d) * step; this.pos.z += (dz / d) * step; } if (look) this.face(dx, dz, dt);
  }
  private face(dx: number, dz: number, dt: number) { const d = Math.atan2(dx, dz) - this.yaw; this.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * (this.boss ? 4 : 9)); }
  private hunt(c: MonsterCtx) { this.state = 'combat'; this.path = []; this.repath = 0; this.cd = Math.max(this.cd, 0.3); c.sound(this, 'notice'); if (this.kind === 'lure') { this.windK = 'pounce'; this.windT = 0.5 * this.wind; } }

  update(dt: number, c: MonsterCtx) {
    const nav = c.world.nav, def = this.def; this.slowT -= dt; this.rootT -= dt; this.stunT -= dt; this.pounceCd -= dt; const kv = this.knock.length();
    if (kv > 0.4) { const nx = this.pos.x + this.knock.x * dt, nz = this.pos.z + this.knock.z * dt; if (nav.isFree(nx, nz)) { this.pos.x = nx; this.pos.z = nz; } else { if (kv > 8) this.slammed = true; this.knock.set(0, 0, 0); } this.knock.multiplyScalar(Math.exp(-4.5 * dt)); }
    if (this.leapT > 0) { // 扑击途中：撞到人就结算，扑空会露出破绽
      this.leapT -= dt; const nx = this.pos.x + this.leap.x * dt, nz = this.pos.z + this.leap.z * dt; if (nav.isFree(nx, nz) || !nav.isFree(this.pos.x, this.pos.z)) { this.pos.x = nx; this.pos.z = nz; } else this.leapT = 0;
      for (const q of c.prey) if (Math.hypot(q.eye.x - this.pos.x, q.eye.z - this.pos.z) < 1.35 * def.scale && Math.abs(q.eye.y - 1.6) < 1.5) { this.leapT = 0; this.tiredT = 0.35; c.pounce(this, q.id); return; } if (this.leapT <= 0) { this.leapT = 0; this.tiredT = 1.05; } return;
    }
    if (this.stunT > 0) return; if (this.tiredT > 0) { this.tiredT -= dt; return; } if ((this.senseT -= dt) <= 0) { this.senseT = 0.12; this.sense(c); } this.repath -= dt; this.cd -= dt; const q = c.prey.find(x => x.id === this.target);
    if (this.visible) { this.seeT += dt; this.lostT = 0; if ((this.state === 'patrol' || this.state === 'search') && this.seeT > (this.kind === 'lure' ? 0.05 : this.state === 'patrol' ? 0.55 : 0.25)) { const d = Math.hypot(this.last.x - this.pos.x, this.last.z - this.pos.z); if (def.stalk && d > 7) { this.state = 'stalk'; this.stalkT = 0; this.path = []; this.repath = 0; c.sound(this, 'stalk'); } else this.hunt(c); } } else { this.seeT = 0; this.lostT += dt; }
    if (this.state === 'patrol') { if (this.kind === 'cult' && (this.cryT -= dt) <= 0) { this.cryT = rnd(5, 9); c.sound(this, 'chant'); } if (this.path.length) this.walk(dt, def.speed * 0.3); else if ((this.wait -= dt) <= 0) { this.wait = rnd(2, 7); const p = this.roam < 1 ? (Math.hypot(this.pos.x - this.home.x, this.pos.z - this.home.z) > 1 ? this.home : null) : nav.randomNear(this.home.x, this.home.z, 1, this.roam); if (p) this.path = nav.path(this.pos, p); } return; }
    const leash = this.boss && Math.hypot(this.last.x - this.home.x, this.last.z - this.home.z) > 20; // 首领不离开大教堂
    if (this.state === 'search') { if (this.repath <= 0) { this.repath = 3; this.path = nav.path(this.pos, leash ? this.home : this.last); } this.walk(dt, def.speed * (this.seeT < 0 ? 0.9 : 0.6)); if (this.lostT > 12) { this.state = 'patrol'; this.path = []; } return; }

    const dx = this.last.x - this.pos.x, dz = this.last.z - this.pos.z, dist = Math.hypot(dx, dz);
    if (this.state === 'stalk') {
      if (!q || dist > 40 || this.lostT > 16) { this.state = 'search'; this.repath = 0; return; } if (dist < 30) this.last.copy(q.eye); this.stalkT += dt; if ((this.cryT -= dt) <= 0) { this.cryT = rnd(3.5, 7); c.sound(this, 'stalk'); }
      const free = c.busy(q.id) < this.pack, watched = this.visible && (-dx * q.fx - dz * q.fz) / Math.max(dist, 0.1) > 0.8; if (free && (dist < 6 || this.stalkT > this.patience || (q.weak && this.stalkT > 2.5))) { this.patience = rnd(5, 11); this.pounceCd = 0; this.hunt(c); return; }
      if (watched) { if (this.repath <= 0) { this.repath = 1.1; let go: P2 | null = null; const at = new THREE.Vector3(); for (let i = 0; i < 9 && !go; i++) { const p = nav.randomNear(this.pos.x, this.pos.z, 3, 11); if (!p) continue; const d = Math.hypot(p.x - q.eye.x, p.z - q.eye.z); if (d > 8 && d < 24 && !c.world.sees(q.eye, at.set(p.x, 1.3, p.z))) go = p; } this.path = nav.path(this.pos, go ?? { x: this.pos.x - (dx / dist) * 4, z: this.pos.z - (dz / dist) * 4 }); } this.walk(dt, def.speed * 0.95); }
      else { if (this.repath <= 0) { this.repath = 0.5; this.path = free || dist > 9 ? nav.path(this.pos, this.last) : []; } this.walk(dt, def.speed * 0.6); if (!this.path.length) this.face(dx, dz, dt); } return;
    }

    if (this.windT > 0) {
      this.face(dx, dz, dt * 0.6); if ((this.windT -= dt) > 0) return; this.windT = 0; this.cd = def.cooldown * rnd(0.85, 1.25);
      if (this.windK === 'pounce') { this.windK = 'claw'; const v = Math.min(16.5, Math.max(7, dist / 0.52 + 1.5)); this.leap.set((dx / Math.max(dist, 0.1)) * v, 0, (dz / Math.max(dist, 0.1)) * v); this.leapT = 0.6; this.yaw = Math.atan2(dx, dz); return; }
      if (def.melee && (!def.burst || dist < def.melee * 1.2)) { c.claw(this); if (def.stalk && Math.random() < 0.4) { this.state = 'stalk'; this.stalkT = this.patience - rnd(2.5, 4); this.path = []; this.repath = 0; } } else { this.shots = def.burst; this.gap = 0; } return;
    }
    if (this.shots > 0) { this.face(dx, dz, dt); if ((this.gap -= dt) <= 0) { this.gap = 0.2; this.shots--; const s = def.scale, from = new THREE.Vector3(this.pos.x + Math.sin(this.yaw) * 0.6 * s, 1.35 * s, this.pos.z + Math.cos(this.yaw) * 0.6 * s), d = this.last.clone().sub(from); d.y -= 0.4; d.normalize(); const e = this.boss ? 0.16 : 0.05; for (const k of ['x', 'y', 'z'] as const) d[k] += (Math.random() - 0.5) * e; c.spit(this, from, d.normalize()); } return; }
    if (!this.visible) { if (this.repath <= 0) { this.repath = 0.8; this.path = nav.path(this.pos, leash ? this.home : this.last); } this.walk(dt, def.speed); if (this.lostT > 6) { this.state = 'search'; this.repath = 0; } return; }
    this.face(dx, dz, dt); if (this.boss && (this.special -= dt) <= 0 && dist < 16) { this.special = 9; c.howl(this); }
    if (def.pounce && this.pounceCd <= 0 && this.cd <= 0 && dist > 3.2 && dist < 9 && nav.clearLine(this.pos, this.last)) { this.pounceCd = rnd(4.5, 8); this.windK = 'pounce'; this.windT = 0.72 * this.wind; return; }
    if (this.cd <= 0 && (dist < def.range || (def.burst > 0 && dist < (def.melee ? 24 : def.range)))) { this.windK = 'claw'; this.windT = def.windup * this.wind; return; }
    if (this.repath <= 0) { this.repath = def.melee ? 0.35 : rnd(0.9, 1.9); const near = def.melee ? this.last : dist > def.range * 0.8 ? this.last : dist < 7 ? { x: this.pos.x - dx, z: this.pos.z - dz } : nav.randomNear(this.pos.x, this.pos.z, 2, 5); if (near && !leash) this.path = def.melee && dist > 1 && nav.clearLine(this.pos, this.last) ? [{ x: this.last.x, z: this.last.z }] : nav.path(this.pos, near); else if (leash) this.path = nav.path(this.pos, this.home); }
    if (!def.melee || dist > def.range * 0.86) this.walk(dt, def.speed, false);
  }
}
