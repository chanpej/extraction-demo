import * as THREE from 'three';
import { MECHS, type MechDef, type MechId } from './config';
import type { P2 } from './nav';
import type { World } from './world';

export interface Prey { id: number; eye: THREE.Vector3; loud: boolean; cloaked: boolean; detect: number }
export interface MechCtx {
  world: World; prey: Prey[];
  bolt(m: Mech, from: THREE.Vector3, dir: THREE.Vector3): void; rocket(m: Mech, from: THREE.Vector3, to: THREE.Vector3): void; stomp(m: Mech): void;
}

export class Mech {
  readonly def: MechDef; readonly pos: THREE.Vector3; yaw = Math.random() * 6; pitch = 0; hp: number; readonly maxHp: number; state: 'patrol' | 'search' | 'combat' = 'patrol';
  aiming = false; slowT = 0; readonly track: { ts: number; p: THREE.Vector3 }[] = [];
  private path: P2[] = []; private last = new THREE.Vector3(); private target = 0; private seeT = 0; private lostT = 0; private repath = 0; private wait = Math.random() * 2; private cd = 1; private shots = 0; private gap = 0; private visible = false; private senseT = Math.random() * 0.15; private special = 5;
  constructor(readonly id: number, readonly kind: MechId, p: P2, private home: P2, private roam: number, hpMul: number, readonly damageMul: number) {
    this.def = MECHS[kind]; this.hp = this.maxHp = this.def.hp * hpMul; this.pos = new THREE.Vector3(p.x, 0, p.z);
  }
  get eye() { return new THREE.Vector3(this.pos.x, 1.6 * this.def.scale, this.pos.z); }
  get chest() { return new THREE.Vector3(this.pos.x, 1.05 * this.def.scale, this.pos.z); }
  alert(p: THREE.Vector3) { if (this.state === 'combat') return; this.state = 'search'; this.last.copy(p); this.path = []; this.repath = this.lostT = this.wait = 0; }

  private sense(c: MechCtx) {
    this.visible = false; let best = Infinity; const boss = this.kind === 'boss';
    for (const q of c.prey) {
      const dx = q.eye.x - this.pos.x, dz = q.eye.z - this.pos.z, dist = Math.hypot(dx, dz);
      if (dist > (boss ? 24 : this.state === 'patrol' ? 28 : 44) * q.detect * (this.kind === 'sniper' ? 1.4 : 1) || (q.cloaked && dist > 4)) continue;
      if (this.state === 'patrol' && dist > 5 && (dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)) / dist < 0.3) continue;
      const score = dist * (q.id === this.target ? 0.7 : 1); if (score >= best || !c.world.sees(this.eye, q.eye)) continue;
      best = score; this.visible = true; this.target = q.id; this.last.copy(q.eye);
    }
  }
  private follow(dt: number, speed: number) {
    const t = this.path[0]; if (!t) return;
    const dx = t.x - this.pos.x, dz = t.z - this.pos.z, d = Math.hypot(dx, dz), step = speed * dt * (this.slowT > 0 ? 0.65 : 1);
    if (d <= step) { this.pos.x = t.x; this.pos.z = t.z; this.path.shift(); } else { this.pos.x += (dx / d) * step; this.pos.z += (dz / d) * step; }
    if (this.state !== 'combat' || !this.visible) this.face(dx, dz, dt);
  }
  private face(dx: number, dz: number, dt: number) { const d = Math.atan2(dx, dz) - this.yaw; this.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * (this.kind === 'boss' ? 5 : 9)); }

  update(dt: number, c: MechCtx) {
    const nav = c.world.nav, def = this.def, boss = this.kind === 'boss', sniper = this.kind === 'sniper'; this.slowT -= dt; this.aiming = false;
    if ((this.senseT -= dt) <= 0) { this.senseT = 0.12; this.sense(c); }
    this.repath -= dt; this.cd -= dt;
    if (this.visible) { this.seeT += dt; this.lostT = 0; if (this.state !== 'combat' && this.seeT > (this.state === 'patrol' ? 0.6 : 0.25)) { this.state = 'combat'; this.path = []; this.cd = 0.5; } } else { this.seeT = 0; this.lostT += dt; }
    if (this.state === 'patrol') {
      this.pitch *= 0.9;
      if (this.path.length) this.follow(dt, def.speed * 0.45);
      else if ((this.wait -= dt) <= 0) { this.wait = 1.5 + Math.random() * 3; const p = nav.randomNear(this.home.x, this.home.z, 1, this.roam); if (p) this.path = nav.path(this.pos, p); }
      return;
    }
    // 首领不离开反应堆附近
    const leash = boss && Math.hypot(this.last.x - this.home.x, this.last.z - this.home.z) > 15;
    if (this.state === 'search') {
      if (this.repath <= 0) { this.repath = 3; this.path = nav.path(this.pos, leash ? this.home : this.last); }
      this.follow(dt, def.speed * 0.8); if (this.lostT > 12) { this.state = 'patrol'; this.path = []; } return;
    }
    const dx = this.last.x - this.pos.x, dz = this.last.z - this.pos.z, dist = Math.hypot(dx, dz); this.pitch = Math.atan2(this.last.y - 0.4 - 1.2 * def.scale, Math.max(dist, 1));
    if (this.visible) {
      this.face(dx, dz, dt);
      if (this.repath <= 0) { this.repath = 1 + Math.random() * 1.2; const p = dist > def.range && !leash ? this.last : nav.randomNear(this.pos.x, this.pos.z, 2, 6); if (p) this.path = nav.path(this.pos, p); }
      if (!(sniper && this.shots > 0)) this.follow(dt, def.speed * (this.shots > 0 ? 0.45 : 0.85));
      if (this.shots <= 0 && this.cd <= 0 && dist < def.range * 1.5) { this.shots = def.burst; this.gap = sniper ? def.gap : 0; }
      if (boss && (this.special -= dt) <= 0) { if (dist < 6) { this.special = 5; c.stomp(this); } else { this.special = 6.5; c.rocket(this, this.eye, this.last.clone()); } }
    } else {
      if (this.repath <= 0) { this.repath = 1; this.path = nav.path(this.pos, leash ? this.home : this.last); }
      this.follow(dt, def.speed); this.shots = 0; if (this.lostT > 5) { this.state = 'search'; this.repath = 0; }
    }
    if (this.shots > 0) {
      this.aiming = sniper;
      if ((this.gap -= dt) <= 0) {
        this.gap = def.gap; if (--this.shots <= 0) this.cd = def.cooldown * (0.8 + Math.random() * 0.5);
        const s = def.scale, from = new THREE.Vector3(this.pos.x + Math.sin(this.yaw) * 0.5 * s, 1.15 * s, this.pos.z + Math.cos(this.yaw) * 0.5 * s), dir = this.last.clone().sub(from); dir.y -= 0.35; dir.normalize();
        for (const k of ['x', 'y', 'z'] as const) dir[k] += (Math.random() - 0.5) * 2 * def.spread; c.bolt(this, from, dir.normalize());
      }
    }
  }
}
