import * as THREE from 'three';
import { AGENTS, type AgentId } from '../sim/config';
import { ITEMS, type WeaponId } from '../sim/items';
import { Kit, mesh } from './kit';
import { gunParts } from './models';

const ADS: Record<WeaponId, number> = { rifle: -0.084, shotgun: -0.062, smg: -0.084, cannon: -0.092, rail: -0.092 };
/** 第一人称武器，单独一层渲染，不会插进墙里 */
export class ViewModel {
  readonly scene = new THREE.Scene(); readonly camera = new THREE.PerspectiveCamera(52, 1, 0.01, 10);
  private root = new THREE.Group(); private gun = new THREE.Group(); private mag = new THREE.Group(); private hands = new THREE.Group(); private left = new THREE.Group(); private flash: THREE.Sprite; private light = new THREE.PointLight(0xffc070, 0, 3); private muzzleZ = -0.7; private id = ''; private type: WeaponId = 'rifle';
  private kick = 0; private swap = 0; private bob = 0; private flashT = 0; private sx = 0; private sy = 0; private land = 0; private throwT = 0; private air = 0;
  constructor(env: THREE.Texture | null, dot: THREE.Texture) {
    this.scene.environment = env; this.scene.environmentIntensity = 0.7; this.scene.add(new THREE.HemisphereLight(0xcfe6ff, 0xb08a62, 1.3)); const sun = new THREE.DirectionalLight(0xffe2ba, 2.6); sun.position.set(2, 4, 2.5); this.scene.add(sun, this.root); this.root.add(this.gun, this.hands, this.light); this.root.scale.setScalar(0.8);
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: new THREE.Color(0xffb050).multiplyScalar(3), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); this.root.add(this.flash);
  }
  setAgent(id: AgentId) {
    this.hands.clear(); this.left.clear(); const c = AGENTS[id].color, r = new Kit(), l = new Kit();
    r.box(0x2f3843, 0.07, 0.085, 0.09, { x: 0.005, y: -0.1, z: 0.07, r: 0.025 }); for (let i = 0; i < 4; i++) r.box(0x3d4855, 0.074, 0.02, 0.03, { x: -0.003, y: -0.068 - i * 0.022, z: 0.018, r: 0.009 }); r.box(0xe9edf0, 0.095, 0.1, 0.2, { x: 0.03, y: -0.155, z: 0.21, rx: 0.35, ry: 0.18, r: 0.03 }); r.box(c, 0.1, 0.035, 0.16, { x: 0.03, y: -0.105, z: 0.23, rx: 0.35, ry: 0.18, r: 0.012 }); r.box(0x39434f, 0.09, 0.095, 0.3, { x: 0.065, y: -0.235, z: 0.42, rx: 0.35, ry: 0.18, r: 0.03 });
    l.box(0x2f3843, 0.085, 0.06, 0.1, { r: 0.025 }); for (let i = 0; i < 4; i++) l.box(0x3d4855, 0.02, 0.045, 0.022, { x: 0.045, y: 0.03, z: -0.036 + i * 0.024, r: 0.008 }); l.box(0xe9edf0, 0.095, 0.095, 0.2, { x: -0.045, y: -0.06, z: 0.14, rx: 0.4, ry: -0.35, r: 0.03 }); l.box(c, 0.1, 0.03, 0.15, { x: -0.05, y: -0.013, z: 0.155, rx: 0.4, ry: -0.35, r: 0.012 }); l.box(0x39434f, 0.09, 0.09, 0.34, { x: -0.13, y: -0.165, z: 0.37, rx: 0.4, ry: -0.35, r: 0.03 });
    this.hands.add(mesh(r.geo())); this.left.add(mesh(l.geo())); this.hands.add(this.left);
  }
  setGun(id: string) { if (id === this.id) return; this.id = id; this.type = ITEMS[id].weapon!; this.gun.clear(); this.mag.clear(); const p = gunParts(id); this.mag.add(mesh(p.mag)); this.gun.add(mesh(p.body), this.mag); this.muzzleZ = p.muzzle; this.swap = 1; }
  fire(p: number) { this.kick = Math.min(1.8, this.kick + p); this.flashT = 0.05; this.flash.material.rotation = Math.random() * 6; }
  toss() { this.throwT = 1; }
  landed(v: number) { this.land = Math.min(1, v / 14); }
  sway(dx: number, dy: number) { this.sx = THREE.MathUtils.clamp(this.sx + dx * 0.00018, -0.035, 0.035); this.sy = THREE.MathUtils.clamp(this.sy + dy * 0.00018, -0.035, 0.035); }
  update(dt: number, speed: number, ads: number, reload: number, grounded: boolean, vy: number) {
    const L = THREE.MathUtils.lerp, e = (k: number) => Math.exp(-k * dt); this.kick *= e(13); this.swap = Math.max(0, this.swap - dt * 4.5); this.throwT = Math.max(0, this.throwT - dt * 3); this.flashT -= dt; this.sx *= e(9); this.sy *= e(9); this.land *= e(8); this.air += ((grounded ? 0 : THREE.MathUtils.clamp(vy * 0.004, -0.04, 0.03)) - this.air) * (1 - e(8)); this.bob += speed * dt * 1.55;
    const b = Math.min(1, speed / 6) * (1 - ads * 0.88), rl = reload > 0 ? reload : 0, dip = Math.sin(Math.min(1, rl * 1.15) * Math.PI), short = this.type === 'cannon' || this.type === 'smg', lefty = this.type === 'cannon' ? new THREE.Vector3(-0.03, -0.13, 0.03) : this.type === 'smg' ? new THREE.Vector3(0, -0.12, -0.2) : this.type === 'shotgun' ? new THREE.Vector3(0, -0.085, -0.33 + Math.sin(Math.min(1, this.kick) * 3.1) * 0.07) : new THREE.Vector3(0, -0.075, this.type === 'rail' ? -0.24 : -0.33);
    const magOut = rl > 0.12 && rl < 0.72 ? Math.sin(((rl - 0.12) / 0.6) * Math.PI) : 0; if (this.type !== 'shotgun' && this.type !== 'cannon') this.mag.position.set(0, -magOut * 0.28, magOut * 0.04); else this.mag.position.set(0, 0, this.type === 'shotgun' ? (rl > 0 ? Math.max(0, Math.sin(rl * 25)) * 0.07 : Math.sin(Math.min(1, this.kick) * 3.1) * 0.07) : 0); if (this.type === 'cannon') this.mag.rotation.z = rl * 6;
    if (magOut) lefty.lerp(new THREE.Vector3(-0.02, -0.2 - magOut * 0.26, -0.08), 0.95); if (this.throwT > 0) lefty.add(new THREE.Vector3(-0.1, 0.22 * Math.sin(this.throwT * 3.1), -0.25 * Math.sin(this.throwT * 3.1))); this.left.position.lerp(lefty, 1 - e(18));
    const z0 = short ? -0.5 : -0.54; this.root.position.set(L(0.185, 0, ads) - this.sx + Math.cos(this.bob) * 0.009 * b, L(-0.165, ADS[this.type], ads) + this.sy + Math.abs(Math.sin(this.bob)) * 0.013 * b - this.swap * this.swap * 0.3 - dip * 0.05 - this.land * 0.05 + this.air, L(z0, z0 + 0.05, ads) + this.kick * 0.05);
    this.root.rotation.set(this.kick * 0.065 - dip * 0.22 - this.swap * 0.6 + this.air * 1.5, L(0.05, 0, ads) + this.sx * 1.6 + dip * 0.25, dip * 0.4 + this.sx * 1.2 + Math.cos(this.bob) * 0.01 * b);
    const f = this.flashT > 0; this.flash.visible = f; this.flash.position.set(0, 0.015, this.muzzleZ); this.flash.scale.setScalar(this.type === 'shotgun' || this.type === 'rail' ? 0.55 : 0.32); this.light.position.set(0, 0.05, this.muzzleZ); this.light.intensity = f ? 2.2 : 0; this.root.visible = !(this.type === 'rail' && ads > 0.9);
  }
  /** 枪口在世界坐标中的近似位置 */
  muzzle(cam: THREE.Camera, ads: number) { return new THREE.Vector3(THREE.MathUtils.lerp(0.19, 0, ads), THREE.MathUtils.lerp(-0.14, -0.09, ads), this.muzzleZ - 0.45).applyMatrix4(cam.matrixWorld); }
}
