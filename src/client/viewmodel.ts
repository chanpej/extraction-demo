import * as THREE from 'three';
import type { AgentId } from '../sim/config';
import { ITEMS, type WeaponId } from '../sim/items';
import type { Probe } from './gi';
import { hardSurface } from './kit';
import { SUN_DIR, SUN_E } from './palette';
import { gunOf } from './guns';
import { Arms, FORE } from './soldier';

/** 第一人称武器的光照取自玩家所在位置 */
const PROBE: Probe = { value: new THREE.Vector4(0, 0, 0, 1) }, SKIN = hardSurface(4.5, PROBE, 0.4, 0.62), SCALE = 0.9;
/** 第一人称武器，单独一层渲染，不会插进墙里 */
export class ViewModel {
  readonly scene = new THREE.Scene(); readonly camera = new THREE.PerspectiveCamera(52, 1, 0.01, 10);
  private sun = new THREE.DirectionalLight(0xffffff, 0); private root = new THREE.Group(); private gun = new THREE.Group(); private mag = new THREE.Group(); private arms: Arms | null = null; private left = new THREE.Vector3(0, -0.05, -0.3); private flash: THREE.Sprite; private light = new THREE.PointLight(0xffc070, 0, 3); private muzzleZ = -0.7; private sight = 0.1; private id = ''; private type: WeaponId = 'rifle';
  private kick = 0; private swap = 0; private bob = 0; private flashT = 0; private sx = 0; private sy = 0; private land = 0; private throwT = 0; private air = 0;
  constructor(env: THREE.Texture | null, dot: THREE.Texture) {
    this.scene.environment = env; this.sun.color.setRGB(1, SUN_E[1] / SUN_E[0], SUN_E[2] / SUN_E[0]); this.scene.add(this.sun, this.root); this.root.add(this.gun, this.light); this.root.scale.setScalar(SCALE);
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: new THREE.Color(0xffb050).multiplyScalar(3), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); this.root.add(this.flash);
  }
  setAgent(id: AgentId) { this.arms ??= this.addArms(); this.arms.setAgent(id); }
  private addArms() { const a = new Arms(PROBE); this.scene.add(a.root); return a; }
  setGun(id: string) { if (id === this.id) return; this.id = id; this.type = ITEMS[id].weapon!; this.gun.clear(); this.mag.clear(); const p = gunOf(id), g = p.build(SKIN, undefined, PROBE); this.mag.add(g.mag); this.gun.add(g.body, this.mag); this.muzzleZ = p.muzzle; this.sight = p.sight; this.swap = 1; }
  fire(p: number) { this.kick = Math.min(1.8, this.kick + p); this.flashT = 0.05; this.flash.material.rotation = Math.random() * 6; }
  toss() { this.throwT = 1; }
  landed(v: number) { this.land = Math.min(1, v / 14); }
  sway(dx: number, dy: number) { this.sx = THREE.MathUtils.clamp(this.sx + dx * 0.00018, -0.035, 0.035); this.sy = THREE.MathUtils.clamp(this.sy + dy * 0.00018, -0.035, 0.035); }
  /** 让武器与周围环境受同样的光：lit 表示玩家是否站在阳光下 */
  relight(cam: THREE.Camera, lit: boolean, dt: number) { const p = cam.position; PROBE.value.set(p.x, p.y - 0.2, p.z, 1); this.sun.intensity += ((lit ? SUN_E[0] : 0) - this.sun.intensity) * (1 - Math.exp(-10 * dt)); this.sun.position.copy(SUN_DIR).applyQuaternion(cam.quaternion.clone().invert()); this.scene.environmentRotation.setFromQuaternion(cam.quaternion.clone().invert()); }
  update(dt: number, speed: number, ads: number, reload: number, grounded: boolean, vy: number) {
    const L = THREE.MathUtils.lerp, e = (k: number) => Math.exp(-k * dt); this.kick *= e(13); this.swap = Math.max(0, this.swap - dt * 4.5); this.throwT = Math.max(0, this.throwT - dt * 3); this.flashT -= dt; this.sx *= e(9); this.sy *= e(9); this.land *= e(8); this.air += ((grounded ? 0 : THREE.MathUtils.clamp(vy * 0.004, -0.04, 0.03)) - this.air) * (1 - e(8)); this.bob += speed * dt * 1.55;
    const b = Math.min(1, speed / 6) * (1 - ads * 0.88), rl = reload > 0 ? reload : 0, dip = Math.sin(Math.min(1, rl * 1.15) * Math.PI), lefty = new THREE.Vector3(...FORE[this.type]); if (this.type === 'shotgun') lefty.z += Math.sin(Math.min(1, this.kick) * 3.1) * 0.07;
    const magOut = rl > 0.12 && rl < 0.72 ? Math.sin(((rl - 0.12) / 0.6) * Math.PI) : 0; if (this.type !== 'shotgun' && this.type !== 'cannon') this.mag.position.set(0, -magOut * 0.28, magOut * 0.04); else this.mag.position.set(0, 0, this.type === 'shotgun' ? (rl > 0 ? Math.max(0, Math.sin(rl * 25)) * 0.07 : Math.sin(Math.min(1, this.kick) * 3.1) * 0.07) : 0); if (this.type === 'cannon') this.mag.rotation.z = rl * 6;
    if (magOut) lefty.lerp(new THREE.Vector3(-0.02, -0.2 - magOut * 0.26, -0.08), 0.95); if (this.throwT > 0) lefty.add(new THREE.Vector3(-0.1, 0.22 * Math.sin(this.throwT * 3.1), -0.25 * Math.sin(this.throwT * 3.1))); this.left.lerp(lefty, 1 - e(18));
    const z0 = this.type === 'cannon' ? -0.44 : -0.37; this.root.position.set(L(this.type === 'cannon' ? 0.1 : 0.125, 0, ads) - this.sx + Math.cos(this.bob) * 0.009 * b, L(this.type === 'cannon' ? -0.135 : -0.155, -this.sight * SCALE, ads) + this.sy + Math.abs(Math.sin(this.bob)) * 0.013 * b - this.swap * this.swap * 0.3 - dip * 0.05 - this.land * 0.05 + this.air, L(z0, this.type === 'cannon' ? -0.42 : -0.3, ads) + this.kick * 0.05);
    this.root.rotation.set(this.kick * 0.065 - dip * 0.22 - this.swap * 0.6 + this.air * 1.5, L(0.05, 0, ads) + this.sx * 1.6 + dip * 0.25, dip * 0.4 + this.sx * 1.2 + Math.cos(this.bob) * 0.01 * b);
    this.root.updateMatrixWorld(true); this.arms?.hold(this.gun, this.left); if (this.arms) this.arms.root.visible = !(this.type === 'rail' && ads > 0.9); const f = this.flashT > 0; this.flash.visible = f; this.flash.position.set(0, 0.015, this.muzzleZ); this.flash.scale.setScalar(this.type === 'shotgun' || this.type === 'rail' ? 0.55 : 0.32); this.light.position.set(0, 0.05, this.muzzleZ); this.light.intensity = f ? 2.2 : 0; this.root.visible = !(this.type === 'rail' && ads > 0.9);
  }
  /** 枪口在世界坐标中的近似位置 */
  muzzle(cam: THREE.Camera, ads: number) { return new THREE.Vector3(THREE.MathUtils.lerp(0.19, 0, ads), THREE.MathUtils.lerp(-0.14, -0.09, ads), this.muzzleZ - 0.45).applyMatrix4(cam.matrixWorld); }
}
