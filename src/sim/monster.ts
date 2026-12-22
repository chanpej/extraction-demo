import * as THREE from 'three';
import { MONSTERS, type MonsterDef, type MonsterId } from './config';
import type { P2 } from './nav';
import type { Agent } from './room';
import type { World } from './world';

export interface Prey { id: number; eye: THREE.Vector3; cloaked: boolean; detect: number }
export interface MonsterCtx { world: World; prey: Prey[]; claw(m: Monster): void; spit(m: Monster, from: THREE.Vector3, dir: THREE.Vector3): void; howl(m: Monster): void }

export class Monster {
  readonly def: MonsterDef; readonly pos: THREE.Vector3; yaw = Math.random() * 6; hp: number; readonly maxHp: number; state: 'patrol' | 'search' | 'combat' = 'patrol'; readonly track: { ts: number; p: THREE.Vector3 }[] = [];
  /** 出手前摇剩余时间；大于 0 时客户端播放抬手动作 */
  windT = 0; slowT = 0; rootT = 0; stunT = 0; private knock = new THREE.Vector3(); slammed = false; slammedBy: Agent | null = null; target = 0;
  private path: P2[] = []; private last = new THREE.Vector3(); private seeT = 0; private lostT = 0; private repath = 0; private wait = Math.random() * 2; private cd = 0.6; private shots = 0; private gap = 0; private visible = false; private senseT = Math.random() * 0.15; private special = 4;
  constructor(readonly id: number, readonly kind: MonsterId, p: P2, private home: P2, private roam: number, hpMul: number, readonly damageMul: number) { this.def = MONSTERS[kind]; this.hp = this.maxHp = this.def.hp * hpMul; this.pos = new THREE.Vector3(p.x, 0, p.z); }
  get eye() { return new THREE.Vector3(this.pos.x, 1.6 * this.def.scale, this.pos.z); }
  get chest() { return new THREE.Vector3(this.pos.x, 1.05 * this.def.scale, this.pos.z); }
  get boss() { return this.kind === 'shog'; }
  alert(p: THREE.Vector3) { if (this.state === 'combat') return; this.state = 'search'; this.last.copy(p); this.path = []; this.repath = this.lostT = this.wait = 0; }
  /** 击退；体型越大越难推动 */
  push(dx: number, dz: number, v: number) { const k = this.boss ? 0.1 : this.kind === 'brute' ? 0.45 : 1; this.knock.set(dx, 0, dz).normalize().multiplyScalar(v * k); this.slammed = false; }
  stagger(t: number) { if (this.boss) t *= 0.25; this.stunT = Math.max(this.stunT, t); if (t > 0.2) { this.windT = 0; this.shots = 0; } }

  private sense(c: MonsterCtx) {
    this.visible = false; let best = Infinity;
    for (const q of c.prey) {
      const dx = q.eye.x - this.pos.x, dz = q.eye.z - this.pos.z, dist = Math.hypot(dx, dz); if (dist > (this.state === 'patrol' ? 20 : 36) * q.detect || (q.cloaked && dist > 3.5)) continue;
      if (this.state === 'patrol' && dist > 5 && (dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)) / dist < 0.2) continue; const s = dist * (q.id === this.target ? 0.7 : 1); if (s >= best || !c.world.sees(this.eye, q.eye)) continue; best = s; this.visible = true; this.target = q.id; this.last.copy(q.eye);
    }
  }
  private follow(dt: number, speed: number) {
    const t = this.path[0]; if (!t || this.rootT > 0) return; const dx = t.x - this.pos.x, dz = t.z - this.pos.z, d = Math.hypot(dx, dz), step = speed * dt * (this.slowT > 0 ? 0.6 : 1);
    if (d <= step) { this.pos.x = t.x; this.pos.z = t.z; this.path.shift(); } else { this.pos.x += (dx / d) * step; this.pos.z += (dz / d) * step; } if (this.state !== 'combat' || !this.visible) this.face(dx, dz, dt);
  }
  private face(dx: number, dz: number, dt: number) { const d = Math.atan2(dx, dz) - this.yaw; this.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * (this.boss ? 4 : 9)); }

  update(dt: number, c: MonsterCtx) {
    const nav = c.world.nav, def = this.def; this.slowT -= dt; this.rootT -= dt; this.stunT -= dt; const kv = this.knock.length();
    if (kv > 0.4) { const nx = this.pos.x + this.knock.x * dt, nz = this.pos.z + this.knock.z * dt; if (nav.isFree(nx, nz)) { this.pos.x = nx; this.pos.z = nz; } else { if (kv > 8) this.slammed = true; this.knock.set(0, 0, 0); } this.knock.multiplyScalar(Math.exp(-4.5 * dt)); }
    if (this.stunT > 0) return; if ((this.senseT -= dt) <= 0) { this.senseT = 0.12; this.sense(c); } this.repath -= dt; this.cd -= dt;
    if (this.visible) { this.seeT += dt; this.lostT = 0; if (this.state !== 'combat' && this.seeT > (this.state === 'patrol' ? 0.5 : 0.2)) { this.state = 'combat'; this.path = []; this.repath = 0; this.cd = Math.max(this.cd, 0.3); } } else { this.seeT = 0; this.lostT += dt; }
    if (this.state === 'patrol') { if (this.path.length) this.follow(dt, def.speed * 0.32); else if ((this.wait -= dt) <= 0) { this.wait = 1.5 + Math.random() * 4; const p = nav.randomNear(this.home.x, this.home.z, 1, this.roam); if (p) this.path = nav.path(this.pos, p); } return; }
    const leash = this.boss && Math.hypot(this.last.x - this.home.x, this.last.z - this.home.z) > 20; // 首领不离开大教堂
    if (this.state === 'search') { if (this.repath <= 0) { this.repath = 3; this.path = nav.path(this.pos, leash ? this.home : this.last); } this.follow(dt, def.speed * 0.7); if (this.lostT > 12) { this.state = 'patrol'; this.path = []; } return; }

    const dx = this.last.x - this.pos.x, dz = this.last.z - this.pos.z, dist = Math.hypot(dx, dz);
    if (this.windT > 0) { this.face(dx, dz, dt * 0.45); if ((this.windT -= dt) <= 0) { this.windT = 0; if (def.melee && (!def.burst || dist < def.melee * 1.2)) c.claw(this); else { this.shots = def.burst; this.gap = 0; } this.cd = def.cooldown * (0.8 + Math.random() * 0.4); } return; }
    if (this.shots > 0) { this.face(dx, dz, dt); if ((this.gap -= dt) <= 0) { this.gap = 0.16; this.shots--; const s = def.scale, from = new THREE.Vector3(this.pos.x + Math.sin(this.yaw) * 0.6 * s, 1.35 * s, this.pos.z + Math.cos(this.yaw) * 0.6 * s), d = this.last.clone().sub(from); d.y -= 0.4; d.normalize(); const e = this.boss ? 0.16 : 0.05; for (const k of ['x', 'y', 'z'] as const) d[k] += (Math.random() - 0.5) * e; c.spit(this, from, d.normalize()); } return; }
    if (!this.visible) { if (this.repath <= 0) { this.repath = 0.8; this.path = nav.path(this.pos, leash ? this.home : this.last); } this.follow(dt, def.speed); if (this.lostT > 6) { this.state = 'search'; this.repath = 0; } return; }
    this.face(dx, dz, dt); if (this.boss && (this.special -= dt) <= 0 && dist < 16) { this.special = 9; c.howl(this); }
    if (this.cd <= 0 && (dist < def.range || (def.burst > 0 && dist < (def.melee ? 24 : def.range)))) { this.windT = def.windup; return; }
    if (this.repath <= 0) { this.repath = def.melee ? 0.35 : 0.9 + Math.random(); const near = def.melee ? this.last : dist > def.range * 0.8 ? this.last : dist < 7 ? { x: this.pos.x - dx, z: this.pos.z - dz } : nav.randomNear(this.pos.x, this.pos.z, 2, 5); if (near && !leash) this.path = def.melee && dist > 1 && nav.clearLine(this.pos, this.last) ? [{ x: this.last.x, z: this.last.z }] : nav.path(this.pos, near); else if (leash) this.path = nav.path(this.pos, this.home); }
    if (!def.melee || dist > def.range * 0.7) this.follow(dt, def.speed);
  }
}
