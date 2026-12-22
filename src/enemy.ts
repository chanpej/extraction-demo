import * as THREE from 'three';
import { ENEMIES, type EnemyDef } from './config';
import type { P2 } from './nav';
import type { World } from './world';

export interface EnemyCtx {
  world: World; playerEye: THREE.Vector3; playerAlive: boolean; detect: number;
  shoot(from: THREE.Vector3, dir: THREE.Vector3, def: EnemyDef): void;
}
type State = 'patrol' | 'search' | 'combat';
const BOX = new THREE.BoxGeometry(1, 1, 1), DISC = new THREE.CircleGeometry(0.55, 20);

export class Enemy {
  readonly def: EnemyDef; readonly group = new THREE.Group(); readonly pos: THREE.Vector3;
  hp: number; readonly maxHp: number; state: State = 'patrol';
  private ghost: THREE.Mesh; private legs: THREE.Mesh[] = []; private skin: THREE.MeshStandardMaterial; private mats: THREE.Material[] = [];
  private path: P2[] = []; private lastSeen = new THREE.Vector3(); private seeT = 0; private lostT = 0; private repath = 0;
  private wait = Math.random() * 2; private cd = 1; private shots = 0; private gap = 0; private flash = 0; private walk = 0;
  private visible = false; private senseT = Math.random() * 0.15;

  constructor(readonly kind: string, p: P2, private home: P2, scene: THREE.Scene, hpMul = 1) {
    this.def = ENEMIES[kind]; this.hp = this.maxHp = this.def.hp * hpMul; this.pos = new THREE.Vector3(p.x, 0, p.z);
    const heavy = kind === 'heavy';
    this.skin = new THREE.MeshStandardMaterial({ color: this.def.color, roughness: 0.5, metalness: 0.25 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2e3640, roughness: 0.6, metalness: 0.4 }), eye = new THREE.MeshBasicMaterial({ color: 0xff3a2a });
    const add = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(BOX, m); o.scale.set(w, h, d); o.position.set(x, y, z); this.group.add(o); return o;
    };
    add(this.skin, heavy ? 0.9 : 0.66, 0.62, 0.42, 0, 1.12, 0); add(dark, 0.42, 0.22, 0.3, 0, 0.74, 0);
    add(dark, 0.34, 0.32, 0.34, 0, 1.62, 0); add(eye, 0.26, 0.07, 0.02, 0, 1.64, 0.18);
    add(this.skin, 0.22, 0.24, 0.3, -0.45, 1.33, 0); add(this.skin, 0.22, 0.24, 0.3, 0.45, 1.33, 0);
    add(dark, 0.13, 0.13, 0.5, 0.42, 1.08, 0.22); add(dark, 0.13, 0.13, 0.4, -0.36, 1.06, 0.2); add(dark, heavy ? 0.2 : 0.1, 0.14, 0.75, 0.3, 1.06, 0.6);
    this.legs = [add(this.skin, 0.2, 0.68, 0.22, -0.18, 0.34, 0), add(this.skin, 0.2, 0.68, 0.22, 0.18, 0.34, 0)];
    const gm = new THREE.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.38, depthTest: false, depthWrite: false });
    this.ghost = new THREE.Mesh(BOX, gm); this.ghost.scale.set(0.8, 1.8, 0.5); this.ghost.position.y = 0.9; this.ghost.visible = false; this.group.add(this.ghost);
    const sm = new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.32, depthWrite: false });
    const shadow = new THREE.Mesh(DISC, sm); shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.05; this.group.add(shadow);
    this.mats = [this.skin, dark, eye, gm, sm];
    this.group.scale.setScalar(this.def.scale); this.group.position.copy(this.pos); this.group.rotation.y = Math.random() * 6; scene.add(this.group);
  }
  get eye() { return this.pos.clone().setY(1.6 * this.def.scale); }
  get chest() { return this.pos.clone().setY(1.05 * this.def.scale); }

  /** 射线命中检测，头部优先 */
  hit(o: THREE.Vector3, d: THREE.Vector3): { t: number; head: boolean } | null {
    const s = this.def.scale, ray = new THREE.Ray(o, d), out = new THREE.Vector3();
    const head = ray.intersectSphere(new THREE.Sphere(this.pos.clone().setY(1.63 * s), 0.25 * s), out);
    if (head) return { t: head.distanceTo(o), head: true };
    const w = 0.45 * s, box = new THREE.Box3(new THREE.Vector3(this.pos.x - w, 0, this.pos.z - w), new THREE.Vector3(this.pos.x + w, 1.45 * s, this.pos.z + w));
    const body = ray.intersectBox(box, out);
    return body ? { t: body.distanceTo(o), head: false } : null;
  }
  damage(n: number, from: THREE.Vector3) { this.hp -= n; this.flash = 0.08; this.alert(from); return this.hp <= 0; }
  alert(p: THREE.Vector3) { if (this.state === 'combat') return; this.state = 'search'; this.lastSeen.copy(p); this.path = []; this.repath = 0; this.lostT = 0; this.wait = 0; }
  reveal(v: boolean) { this.ghost.visible = v; }
  dispose(scene: THREE.Scene) { scene.remove(this.group); this.mats.forEach(m => m.dispose()); }

  private sense(c: EnemyCtx) {
    this.visible = false;
    if (!c.playerAlive) return;
    const dx = c.playerEye.x - this.pos.x, dz = c.playerEye.z - this.pos.z, dist = Math.hypot(dx, dz);
    if (dist > (this.state === 'patrol' ? 30 : 45) * c.detect) return;
    if (this.state === 'patrol' && dist > 5) {
      const a = this.group.rotation.y;
      if ((dx * Math.sin(a) + dz * Math.cos(a)) / dist < 0.35) return;
    }
    this.visible = c.world.sees(this.eye, c.playerEye);
  }
  private follow(dt: number, speed: number) {
    const t = this.path[0];
    if (!t) return false;
    const dx = t.x - this.pos.x, dz = t.z - this.pos.z, d = Math.hypot(dx, dz), step = speed * dt;
    if (d <= step) { this.pos.x = t.x; this.pos.z = t.z; this.path.shift(); }
    else { this.pos.x += (dx / d) * step; this.pos.z += (dz / d) * step; }
    this.walk += speed * dt * 3;
    if (this.state !== 'combat' || !this.visible) this.face(dx, dz, dt);
    return true;
  }
  private face(dx: number, dz: number, dt: number) {
    const d = Math.atan2(dx, dz) - this.group.rotation.y;
    this.group.rotation.y += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 9);
  }

  update(dt: number, c: EnemyCtx) {
    const nav = c.world.nav, def = this.def;
    if ((this.senseT -= dt) <= 0) { this.senseT = 0.12; this.sense(c); }
    this.repath -= dt; this.cd -= dt;
    if (this.visible) {
      this.seeT += dt; this.lostT = 0; this.lastSeen.copy(c.playerEye);
      if (this.state !== 'combat' && this.seeT > (this.state === 'patrol' ? 0.55 : 0.25)) { this.state = 'combat'; this.path = []; this.cd = 0.35; }
    } else { this.seeT = 0; this.lostT += dt; }

    let moving = false;
    if (this.state === 'patrol') {
      if (this.path.length) moving = this.follow(dt, def.speed * 0.45);
      else if ((this.wait -= dt) <= 0) {
        this.wait = 1.5 + Math.random() * 3;
        const p = nav.randomNear(this.home.x, this.home.z, 2, 11);
        if (p) this.path = nav.path(this.pos, p);
      }
    } else if (this.state === 'search') {
      if (this.repath <= 0) { this.repath = 3; this.path = nav.path(this.pos, this.lastSeen); }
      moving = this.follow(dt, def.speed * 0.8);
      if (this.lostT > 12) { this.state = 'patrol'; this.path = []; }
    } else {
      const dx = this.lastSeen.x - this.pos.x, dz = this.lastSeen.z - this.pos.z, dist = Math.hypot(dx, dz);
      if (this.visible) {
        this.face(dx, dz, dt);
        if (this.repath <= 0) {
          this.repath = 1 + Math.random() * 1.2;
          const p = dist > def.range ? this.lastSeen : nav.randomNear(this.pos.x, this.pos.z, 2, 6);
          if (p) this.path = nav.path(this.pos, p);
        }
        moving = this.follow(dt, def.speed * (this.shots > 0 ? 0.45 : 0.85));
        if (this.shots <= 0 && this.cd <= 0 && dist < def.range * 1.5) { this.shots = def.burst; this.gap = 0; }
      } else {
        if (this.repath <= 0) { this.repath = 1; this.path = nav.path(this.pos, this.lastSeen); }
        moving = this.follow(dt, def.speed);
        this.shots = 0;
        if (this.lostT > 5) { this.state = 'search'; this.repath = 0; }
      }
      if (this.shots > 0 && (this.gap -= dt) <= 0) {
        this.gap = def.shotGap; if (--this.shots <= 0) this.cd = def.cooldown * (0.8 + Math.random() * 0.5);
        const a = this.group.rotation.y, s = def.scale;
        const from = new THREE.Vector3(this.pos.x + Math.sin(a) * 0.5 * s, 1.1 * s, this.pos.z + Math.cos(a) * 0.5 * s);
        const dir = c.playerEye.clone().sub(from); dir.y -= 0.35; dir.normalize();
        dir.x += (Math.random() - 0.5) * 2 * def.spread; dir.y += (Math.random() - 0.5) * 2 * def.spread; dir.z += (Math.random() - 0.5) * 2 * def.spread;
        c.shoot(from, dir.normalize(), def);
      }
    }
    this.flash -= dt; this.skin.emissive.setHex(this.flash > 0 ? 0xffffff : 0); this.skin.emissiveIntensity = 0.6;
    const sw = moving ? Math.sin(this.walk) * 0.5 : 0; this.legs[0].rotation.x = sw; this.legs[1].rotation.x = -sw;
    this.group.position.copy(this.pos);
  }
}
