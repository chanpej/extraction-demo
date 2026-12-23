import * as THREE from 'three';
import { TEMPO, type HeroId } from '../sim/config';
import type { Probe } from './gi';
import { MOON_DIR, MOON_E } from './palette';
import { FREE, pose, type ActKind, type Hold } from './moves';
import { Hands } from './people';

/** 第一人称双手的光照取自玩家所在位置 */
const PROBE: Probe = { value: new THREE.Vector4(0, 0, 0, 1) };
/** 第一人称武器，单独一层渲染，不会插进墙里 */
export class ViewModel {
  readonly scene = new THREE.Scene(); readonly camera = new THREE.PerspectiveCamera(56, 1, 0.01, 10);
  private moon = new THREE.DirectionalLight(new THREE.Color(...MOON_E).multiplyScalar(1 / MOON_E[2]), 0); private fire = new THREE.PointLight(0xffa050, 0, 4, 1.4); private hands = new Hands(PROBE); private hero: HeroId = 'warden'; private kind: ActKind = 'none'; private n = 0; private at = 9; private t = 0; private stop = 0;
  private bob = 0; private sx = 0; private sy = 0; private land = 0; private air = 0; private jolt = new THREE.Vector3(); private trail: THREE.Mesh; private ribbon: { a: THREE.Vector3; b: THREE.Vector3; t: number }[] = []; private swap = 1;
  constructor(env: THREE.Texture | null) {
    this.scene.environment = env; this.scene.environmentIntensity = 1.4; this.scene.add(this.moon, this.fire, this.hands.root);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24 * 2 * 3), 3)); g.setAttribute('k', new THREE.BufferAttribute(new Float32Array(24 * 2 * 2), 2)); const I: number[] = []; for (let i = 0; i < 23; i++) I.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setIndex(I);
    this.trail = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(0.5, 0.62, 0.8) } }, vertexShader: 'attribute vec2 k; varying vec2 v; void main(){ v=k; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 v; uniform vec3 c; void main(){ gl_FragColor=vec4(c*pow(v.x,1.6)*pow(v.y,5.)*.2,1.); }' })); this.trail.frustumCulled = false; this.scene.add(this.trail);
  }
  setHero(id: HeroId) { this.hero = id; this.hands.setHero(id); this.swap = 1; this.fire.color.setHex(id === 'binder' ? 0x9a5aff : 0xffa050); }
  act(k: ActKind, n = 0) { this.kind = k; this.n = n; this.at = 0; if (k === 'swing') this.ribbon = []; }
  /** 命中的瞬间冻结动作，制造“砍进去”的阻力感 */
  freeze(t: number) { this.stop = Math.max(this.stop, t); this.jolt.set((Math.random() - 0.5) * 0.02, -0.012, 0.03); }
  tint(rage: boolean, hunt: boolean) { if (this.glowC !== null && !hunt && !rage) { (this.trail.material as THREE.ShaderMaterial).uniforms.c.value.setHex(this.glowC).multiplyScalar(1.5); return; } (this.trail.material as THREE.ShaderMaterial).uniforms.c.value.setRGB(...(hunt ? [1.3, 0.12, 0.1] : rage ? [1.1, 0.3, 0.25] : this.hero === 'rivet' ? [0.7, 0.5, 0.3] : [0.42, 0.52, 0.68]) as [number, number, number]); }
  /** 流派成形后，武器染上对应的颜色 */
  aura(c: number | null) { this.glowC = c; }
  private glowC: number | null = null; private run = 0;
  landed(v: number) { this.land = Math.min(1, v / 14); }
  sway(dx: number, dy: number) { this.sx = THREE.MathUtils.clamp(this.sx + dx * 0.00018, -0.035, 0.035); this.sy = THREE.MathUtils.clamp(this.sy + dy * 0.00018, -0.035, 0.035); }
  relight(cam: THREE.Camera, lit: boolean, dt: number) { const p = cam.position; PROBE.value.set(p.x, p.y - 0.2, p.z, 1); this.moon.intensity += ((lit ? MOON_E[2] * 1.9 : 0) - this.moon.intensity) * (1 - Math.exp(-8 * dt)); this.moon.position.copy(MOON_DIR).applyQuaternion(cam.quaternion.clone().invert()); this.scene.environmentRotation.setFromQuaternion(cam.quaternion.clone().invert()); }
  update(dt: number, speed: number, grounded: boolean, vy: number, hold: Hold = FREE, haste = 1, running = false, stride = 0, soft = 1) {
    if (this.stop > 0) { this.stop -= dt; dt *= 0.06; } const e = (k: number) => Math.exp(-k * dt); this.t += dt; this.at += dt / (this.kind === 'swing' ? haste * TEMPO : 1); this.swap = Math.max(0, this.swap - dt * 2.5); this.sx *= e(9); this.sy *= e(9); this.land *= e(8); this.jolt.multiplyScalar(e(14)); this.air += ((grounded ? 0 : THREE.MathUtils.clamp(vy * 0.004, -0.04, 0.03)) - this.air) * (1 - e(8)); this.bob = stride; this.run += (+running - this.run) * (1 - e(7));
    const b = Math.min(1, speed / 4) * (1 + this.run * 1.5) * soft, p = pose(this.hero, this.kind, this.n, this.at, hold), off = new THREE.Vector3(-this.sx + Math.cos(this.bob) * 0.011 * b, this.sy + Math.abs(Math.sin(this.bob)) * 0.014 * b - this.run * 0.055 - this.swap ** 2 * 0.35 - this.land * 0.06 + this.air + Math.sin(this.t * 1.6) * 0.004, this.run * 0.04).add(this.jolt), tilt = new THREE.Euler(this.air * 1.2 - this.land * 0.1 - this.run * 0.16, this.sx * 1.4, this.sx * 1.1 + Math.cos(this.bob) * 0.012 * b);
    if (this.run > 0.05 && this.at > 0.5) { const s = Math.sin(this.bob) * 0.05 * this.run; p.r[2] += s; p.l[2] -= s; p.r[0] -= 0.05 * this.run; } this.hands.update(dt, this.t, p, off, tilt, this.at < 0.5 ? 60 : 16); const caster = this.hero === 'binder' || this.hero === 'lantern'; this.fire.intensity = caster ? (this.hero === 'lantern' ? 0.16 : 0.3) + Math.sin(this.t * 11) * 0.05 + Math.max(0, 0.25 - this.at) * 6 * +(this.kind === 'cast') : 0; if (!caster && this.glowC !== null) { this.fire.color.setHex(this.glowC); this.fire.intensity = 0.1 + Math.sin(this.t * 7) * 0.025 + (this.at < 0.3 ? 0.22 : 0); this.fire.position.set(p.r[0] + p.r[3] * 0.5, p.r[1] + p.r[4] * 0.5, -(p.r[2] + p.r[5] * 0.5)); } else this.fire.color.setHex(this.glowC ?? (this.hero === 'binder' ? 0x9a5aff : 0xffa050)); if (caster) this.fire.position.set(p.r[0], p.r[1] + 0.08, -p.r[2] - 0.05); if (this.hero === 'lantern') this.fire.position.lerp(new THREE.Vector3(p.l[0], p.l[1] - 0.2, -p.l[2]), 0.6);
    const ends = this.hands.ends(), live = this.kind === 'swing' && this.at < 0.26 && this.at > 0.02; if (ends && live) { this.ribbon.push({ ...ends, t: this.t }); if (this.ribbon.length > 24) this.ribbon.shift(); } this.ribbon = this.ribbon.filter(r => this.t - r.t < 0.13); const P = this.trail.geometry.attributes.position, K = this.trail.geometry.attributes.k, n = this.ribbon.length; this.trail.visible = n > 1; if (n > 1) { const ca = new THREE.CatmullRomCurve3(this.ribbon.map(r => r.a)), cb = new THREE.CatmullRomCurve3(this.ribbon.map(r => r.b)); for (let i = 0; i < 24; i++) { const u = i / 23, f = u * (n - 1), j = Math.min(n - 2, Math.floor(f)), t = this.ribbon[j].t + (this.ribbon[j + 1].t - this.ribbon[j].t) * (f - j), k = Math.max(0, 1 - (this.t - t) / 0.13), a = ca.getPoint(u), b = cb.getPoint(u); P.setXYZ(i * 2, a.x, a.y, a.z); P.setXYZ(i * 2 + 1, b.x, b.y, b.z); K.setXY(i * 2, k, 0); K.setXY(i * 2 + 1, k, 1); } P.needsUpdate = K.needsUpdate = true; }
  }
  /** 施法手在世界坐标中的近似位置 */
  muzzle(cam: THREE.Camera, left = false) { return new THREE.Vector3(left ? -0.16 : 0.16, -0.16, -0.75).applyMatrix4(cam.matrixWorld); }
}
