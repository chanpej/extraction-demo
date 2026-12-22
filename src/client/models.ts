import * as THREE from 'three';
import { MECHS, type AgentId, type MechId } from '../sim/config';
import { gunOf } from './guns';
import { Kit, hardSurface, mesh, type Built } from './kit';
import { Soldier } from './soldier';


// ---------- 角色 ----------
interface Rig { torso: Built; head: Built; arms: Built; thigh: Built; shin: Built; gun: Built | null; hip: number; hipW: number; knee: number; neck: number; shoulder: number; stride: number }
const rigs = new Map<string, Rig>();
const OD = 0x4b5046, GUN = 0x202326, IRON = 0x5c6063, HP = Math.PI / 2;
/** 侧面轮廓挤出的装甲板，点为 [向前 z, 向上 y] */
function plate(k: Kit, c: number, t: number, pts: [number, number][], x = 0, bevel = 0.012) { const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))), { depth: t - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2 }); g.translate(0, 0, -(t - bevel * 2) / 2).rotateY(-HP); g.clearGroups(); return k.add(g, c, { x }); }
/** 液压杆：粗缸套加细活塞 */
function ram(k: Kit, a: [number, number, number], b: [number, number, number], r: number) { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), l = d.length(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), e = new THREE.Euler().setFromQuaternion(q), at = (t: number) => { const p = A.clone().addScaledVector(d, l * t); return { x: p.x, y: p.y, z: p.z, rx: e.x, ry: e.y, rz: e.z }; }; k.add(new THREE.CylinderGeometry(r, r, l * 0.55, 14), GUN, at(0.275)); k.add(new THREE.CylinderGeometry(r * 0.5, r * 0.5, l * 0.6, 12), 0x9a9d9f, at(0.7)); k.add(new THREE.SphereGeometry(r * 1.15, 12, 10), IRON, at(0)); k.add(new THREE.SphereGeometry(r * 0.9, 12, 10), IRON, at(1)); }
const bolts = (k: Kit, x: number, pts: [number, number][], r = 0.009) => { for (const [z, y] of pts) k.add(new THREE.CylinderGeometry(r, r, 0.012, 6), IRON, { x, y, z, rz: HP }); };
function legs(c: number, w: number): [Built, Built] {
  const t = new Kit(), s = new Kit(); t.add(new THREE.CylinderGeometry(0.075 * w, 0.075 * w, 0.13 * w, 22), IRON, { rz: HP }); plate(t, c, 0.105 * w, [[-0.055, 0.03], [0.06, 0.035], [0.085, -0.08], [0.07, -0.27], [0.03, -0.34], [-0.045, -0.33], [-0.06, -0.12]]); plate(t, GUN, 0.12 * w, [[-0.03, -0.05], [0.03, -0.05], [0.028, -0.4], [-0.03, -0.4]]); ram(t, [0.05 * w, -0.06, -0.075], [0.035 * w, -0.37, -0.065], 0.017); ram(t, [-0.05 * w, -0.06, -0.075], [-0.035 * w, -0.37, -0.065], 0.017); bolts(t, 0.055 * w, [[0.03, -0.04], [0.045, -0.24], [-0.03, -0.26]]);
  s.add(new THREE.CylinderGeometry(0.062 * w, 0.062 * w, 0.14 * w, 22), IRON, { rz: HP }); s.add(new THREE.CylinderGeometry(0.03 * w, 0.03 * w, 0.155 * w, 6), GUN, { rz: HP }); plate(s, c, 0.115 * w, [[-0.04, -0.03], [0.07, 0.05], [0.095, -0.03], [0.075, -0.26], [0.03, -0.34], [-0.03, -0.33], [-0.06, -0.12]]); plate(s, GUN, 0.09 * w, [[-0.028, -0.04], [0.03, -0.04], [0.026, -0.4], [-0.026, -0.4]]); ram(s, [0, -0.09, -0.085], [0, -0.38, -0.06], 0.019); s.add(new THREE.CylinderGeometry(0.04 * w, 0.04 * w, 0.11 * w, 18), IRON, { y: -0.395, rz: HP });
  plate(s, GUN, 0.13 * w, [[-0.1, -0.445], [0.17, -0.445], [0.175, -0.42], [0.09, -0.365], [-0.04, -0.36], [-0.1, -0.41]]); plate(s, c, 0.1 * w, [[0.0, -0.39], [0.1, -0.395], [0.155, -0.424], [0.0, -0.42]], 0, 0.006); bolts(s, 0.06 * w, [[0.05, 0.0], [0.05, -0.2]]); return [t.geo(), s.geo()];
}
function mechRig(id: MechId): Rig {
  const key = `m:${id}`, hit = rigs.get(key); if (hit) return hit; const ac = MECHS[id].color, t = new Kit(), h = new Kit(), a = new Kit(), g = new Kit(), big = id === 'heavy' || id === 'boss', w = big ? 1.32 : id === 'rusher' ? 0.88 : 1, c = { guard: 0x767c66, rusher: 0x948566, sniper: 0x5c7276, heavy: 0x6b7078, boss: 0x6a4a46 }[id], eye = id === 'sniper' ? 0x4dffd0 : 0xff3a1a;
  // 骨盆、腰部伺服、躯干骨架
  t.add(new THREE.CylinderGeometry(0.1 * w, 0.13 * w, 0.13, 24), IRON, { y: 0.02 }); plate(t, GUN, 0.3 * w, [[-0.12, -0.05], [0.12, -0.05], [0.14, 0.02], [0.09, 0.07], [-0.1, 0.07], [-0.14, 0.02]]); for (let i = 0; i < 4; i++) t.add(new THREE.TorusGeometry(0.075 * w, 0.014, 8, 24), GUN, { y: 0.1 + i * 0.032, rx: HP }); for (const s of [-1, 1]) ram(t, [s * 0.1 * w, 0.05, 0.05], [s * 0.15 * w, 0.27, 0.06], 0.017);
  plate(t, GUN, 0.4 * w, [[-0.19, 0.24], [0.13, 0.22], [0.2, 0.36], [0.17, 0.56], [-0.05, 0.62], [-0.2, 0.55]]); for (const s of [-1, 1]) { plate(t, c, 0.17 * w, [[0.02, 0.26], [0.17, 0.27], [0.25, 0.38], [0.21, 0.54], [0.08, 0.6], [0.0, 0.58]], s * 0.115 * w); plate(t, c, 0.05, [[-0.17, 0.27], [0.1, 0.25], [0.14, 0.36], [0.08, 0.55], [-0.16, 0.55]], s * 0.225 * w, 0.01); bolts(t, s * 0.255 * w, [[-0.12, 0.31], [0.06, 0.3], [0.05, 0.5], [-0.12, 0.5]]); t.box(ac, 0.012, 0.035, 0.13, { x: s * 0.254 * w, y: 0.42, z: -0.03, r: 0.004 }); }
  t.box(GUN, 0.03 * w, 0.2, 0.05, { y: 0.42, z: 0.215, r: 0.008 }); for (let i = 0; i < 4; i++) t.box(IRON, 0.1 * w, 0.012, 0.02, { y: 0.3 + i * 0.03, z: 0.205 + i * 0.006, r: 0.003 });
  t.box(GUN, 0.3 * w, 0.27, 0.13, { y: 0.42, z: -0.25, r: 0.02 }); for (let i = 0; i < 6; i++) t.box(IRON, 0.25 * w, 0.012, 0.02, { y: 0.33 + i * 0.034, z: -0.318, rx: 0.5, r: 0.003 }); for (const s of [-1, 1]) { t.add(new THREE.CylinderGeometry(0.03, 0.026, 0.15, 18), GUN, { x: s * 0.1 * w, y: 0.6, z: -0.27, rx: -0.35 }); t.add(new THREE.TorusGeometry(0.12, 0.011, 8, 20, 2.2), GUN, { x: s * 0.1 * w, y: 0.33, z: -0.14, ry: HP, rx: s * 0.2 }); }
  for (const s of [-1, 1]) { t.add(new THREE.SphereGeometry(0.085 * w, 22, 16), IRON, { x: s * 0.3 * w, y: 0.49 }); const p = s * 0.375 * w; plate(t, c, 0.13 * w, [[-0.14, 0.44], [-0.15, 0.56], [-0.06, 0.64], [0.08, 0.63], [0.16, 0.54], [0.14, 0.42], [0.0, 0.38]], p, 0.018); t.box(ac, 0.135 * w, 0.022, 0.2, { x: p, y: 0.47, r: 0.004 }); bolts(t, p + s * 0.068 * w, [[-0.09, 0.5], [0.09, 0.5], [0.0, 0.59]]);
    a.add(new THREE.CylinderGeometry(0.046 * w, 0.04 * w, 0.27, 20), IRON, { x: s * 0.36 * w, y: -0.12, z: 0.05, rx: -0.45 }); plate(a, c, 0.095 * w, [[-0.03, -0.01], [0.09, -0.07], [0.08, -0.2], [0.0, -0.2], [-0.05, -0.08]], s * 0.375 * w, 0.01); a.add(new THREE.SphereGeometry(0.052 * w, 18, 14), GUN, { x: s * 0.35 * w, y: -0.24, z: 0.12 }); a.add(new THREE.CylinderGeometry(0.036 * w, 0.045 * w, 0.3, 18), IRON, { x: s * 0.27 * w, y: -0.215, z: 0.25, rx: HP, rz: s * 0.5 }); a.box(c, 0.1 * w, 0.085, 0.2, { x: s * 0.29 * w, y: -0.205, z: 0.23, ry: -s * 0.5, r: 0.02 }); ram(a, [s * 0.4 * w, -0.05, -0.02], [s * 0.36 * w, -0.23, 0.18], 0.012); }
  // 头部传感器
  h.add(new THREE.CylinderGeometry(0.045, 0.06, 0.09, 18), IRON, { y: 0.0 }); plate(h, c, 0.2, [[-0.12, 0.04], [0.09, 0.03], [0.15, 0.08], [0.13, 0.15], [0.05, 0.2], [-0.09, 0.19], [-0.14, 0.12]], 0, 0.02); plate(h, GUN, 0.17, [[0.06, 0.065], [0.16, 0.08], [0.15, 0.14], [0.06, 0.155]], 0, 0.008); for (const s of [-1, 1]) { h.add(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 18), GUN, { x: s * 0.108, y: 0.11, z: -0.02, rz: HP }); h.add(new THREE.CylinderGeometry(0.004, 0.004, 0.2, 8), GUN, { x: s * 0.09, y: 0.27, z: -0.08, rx: -0.2 }); }
  const lens = (x: number, y: number, r: number, col = eye) => { h.add(new THREE.CylinderGeometry(r * 1.45, r * 1.6, 0.04, 22), GUN, { x, y, z: 0.165, rx: HP }); h.add(new THREE.CylinderGeometry(r, r, 0.012, 22), col, { x, y, z: 0.186, rx: HP, glow: true }); };
  const barrel = (r: number, z0: number, z1: number, x = 0, y = 0) => g.add(new THREE.CylinderGeometry(r, r, z1 - z0, 20), GUN, { x, y, z: (z0 + z1) / 2, rx: HP });
  if (id === 'guard') { lens(0.035, 0.11, 0.022); lens(-0.04, 0.11, 0.013); plate(g, GUN, 0.075, [[-0.02, -0.06], [0.42, -0.05], [0.44, 0.03], [0.36, 0.07], [0.0, 0.07], [-0.05, 0.02]]); barrel(0.017, 0.42, 0.74); barrel(0.027, 0.6, 0.72); g.box(IRON, 0.085, 0.03, 0.2, { y: 0.02, z: 0.2, r: 0.006 }); plate(g, OD, 0.05, [[0.14, -0.05], [0.24, -0.05], [0.27, -0.2], [0.17, -0.21]]); g.box(ac, 0.078, 0.012, 0.1, { y: 0.045, z: 0.1, r: 0.003 }); }
  if (id === 'rusher') { for (const s of [-1, 1]) { lens(s * 0.045, 0.11, 0.017); const x = s * 0.14 - 0.12; plate(g, GUN, 0.06, [[0.05, -0.04], [0.36, -0.035], [0.37, 0.035], [0.08, 0.05]], x); barrel(0.016, 0.34, 0.5, x); g.add(new THREE.CylinderGeometry(0.012, 0.012, 0.01, 14), 0xffa04a, { x, z: 0.502, rx: HP, glow: true }); } plate(t, c, 0.03, [[-0.33, 0.35], [-0.3, 0.75], [-0.24, 0.78], [-0.24, 0.4]], 0.09); plate(t, c, 0.03, [[-0.33, 0.35], [-0.3, 0.75], [-0.24, 0.78], [-0.24, 0.4]], -0.09); }
  if (id === 'sniper') { lens(0, 0.115, 0.032); h.add(new THREE.TorusGeometry(0.052, 0.006, 8, 26), IRON, { y: 0.115, z: 0.185 }); plate(g, GUN, 0.07, [[-0.05, -0.05], [0.45, -0.04], [0.5, 0.02], [0.4, 0.06], [-0.05, 0.06]]); barrel(0.016, 0.45, 1.42); barrel(0.026, 1.3, 1.44); for (let i = 0; i < 5; i++) g.add(new THREE.TorusGeometry(0.03, 0.006, 8, 20), IRON, { z: 0.6 + i * 0.13 }); g.box(0x4dffd0, 0.006, 0.006, 0.6, { y: 0.024, z: 0.88, glow: true }); g.add(new THREE.CylinderGeometry(0.026, 0.026, 0.24, 22), GUN, { y: 0.11, z: 0.2, rx: HP }); }
  if (big) { plate(t, c, 0.46, [[0.1, 0.24], [0.24, 0.27], [0.31, 0.4], [0.26, 0.54], [0.12, 0.61]], 0, 0.02); bolts(t, 0.232, [[0.2, 0.33], [0.22, 0.48]], 0.013); bolts(t, -0.232, [[0.2, 0.33], [0.22, 0.48]], 0.013); }
  if (id === 'heavy') { h.box(eye, 0.12, 0.014, 0.01, { y: 0.11, z: 0.165, glow: true }); lens(0, 0.145, 0.012); g.add(new THREE.CylinderGeometry(0.095, 0.1, 0.32, 28), GUN, { z: 0.2, rx: HP }); for (let i = 0; i < 6; i++) barrel(0.019, 0.34, 0.86, Math.cos(i * 1.047) * 0.058, Math.sin(i * 1.047) * 0.058); for (const z of [0.42, 0.62, 0.82]) g.add(new THREE.CylinderGeometry(0.088, 0.088, 0.03, 28), IRON, { z, rx: HP }); plate(g, OD, 0.16, [[0.0, -0.12], [0.26, -0.12], [0.24, -0.3], [0.02, -0.3]]); for (const s of [-1, 1]) t.add(new THREE.CylinderGeometry(0.075, 0.075, 0.42, 24), OD, { x: s * 0.13, y: 0.44, z: -0.39 }); }
  if (id === 'boss') { h.box(eye, 0.15, 0.022, 0.01, { y: 0.112, z: 0.166, glow: true }); for (const s of [-1, 1]) { plate(h, 0x8a6a2a, 0.022, [[-0.08, 0.14], [0.02, 0.16], [-0.04, 0.34], [-0.16, 0.42], [-0.12, 0.28]], s * 0.115, 0.004); plate(t, GUN, 0.23, [[-0.22, 0.68], [0.2, 0.68], [0.22, 0.88], [-0.18, 0.9]], s * 0.36, 0.015); plate(t, c, 0.25, [[-0.2, 0.86], [0.16, 0.86], [0.12, 0.92], [-0.17, 0.92]], s * 0.36, 0.008); for (const x of [-0.055, 0.055]) for (const y of [0.735, 0.83]) { t.add(new THREE.CylinderGeometry(0.043, 0.043, 0.05, 20), IRON, { x: s * 0.36 + x, y, z: 0.205, rx: HP }); t.add(new THREE.CylinderGeometry(0.03, 0.03, 0.01, 18), 0xff5a1a, { x: s * 0.36 + x, y, z: 0.229, rx: HP, glow: true }); } t.box(0x8a6a2a, 0.02, 0.24, 0.03, { x: s * 0.236, y: 0.42, z: 0.18, r: 0.006 }); } t.add(new THREE.TorusGeometry(0.1, 0.022, 12, 34), 0x8a6a2a, { y: 0.42, z: 0.29 }); t.add(new THREE.SphereGeometry(0.075, 24, 18), 0xff6a20, { y: 0.42, z: 0.275, glow: true }); for (let i = 0; i < 6; i++) t.box(IRON, 0.02, 0.05, 0.02, { x: Math.cos(i * 1.047) * 0.115, y: 0.42 + Math.sin(i * 1.047) * 0.115, z: 0.295, rz: i * 1.047 - HP, r: 0.004 }); plate(g, GUN, 0.17, [[-0.05, -0.12], [0.5, -0.1], [0.56, 0.02], [0.46, 0.13], [-0.05, 0.13]]); for (const x of [-0.045, 0.045]) for (const y of [-0.035, 0.05]) { barrel(0.027, 0.5, 1.0, x, y); barrel(0.036, 0.9, 0.98, x, y); } g.box(0xff5a1a, 0.176, 0.012, 0.3, { y: 0.095, z: 0.22, glow: true }); }
  const [thigh, shin] = legs(c, w), r: Rig = { torso: t.geo(), head: h.geo(), arms: a.geo(), thigh, shin, gun: g.geo(), hip: 0.88, hipW: 0.13 * w, knee: 0.42, neck: 0.63, shoulder: 0.48, stride: 0.9 }; rigs.set(key, r); return r;
}

const DISC = new THREE.CircleGeometry(0.5, 24).rotateX(-Math.PI / 2);
/** 角色与机兵的共同接口 */
export interface Body { readonly root: THREE.Group; readonly scale: number; readonly muzzle: THREE.Object3D; setGun(id: string): void; fire(): void; hit(): void; setXray(v: boolean, color?: number): void; setCloak(k: number): void; update(dt: number, m: Motion): void; dispose(): void }
export const makeAgent = (id: AgentId) => new Soldier(id);
export interface Motion { vx: number; vz: number; yaw: number; pitch: number; air: boolean }

/** 带关节的角色：位置在脚底，正面朝 +z。根据实际位移推导步态 */
export class Figure implements Body {
  readonly root = new THREE.Group(); private body = new THREE.Group(); private head: THREE.Group; private aim = new THREE.Group(); private legs: { thigh: THREE.Group; shin: THREE.Group }[] = []; 
  private solid: THREE.MeshStandardMaterial; private glow: THREE.MeshBasicMaterial; private shadow: THREE.Mesh; private xray: THREE.MeshBasicMaterial; private ghosts: THREE.Mesh[] = []; private rig: Rig;
  private phase = Math.random() * 6; private amp = 0; private lean = new THREE.Vector2(); private airK = 0; private recoil = 0; private flash = 0; private hold: THREE.Vector3; muzzle = new THREE.Object3D();

  constructor(spec: { mech: MechId }, readonly scale = 1) {
    const r = (this.rig = mechRig(spec.mech)); this.hold = new THREE.Vector3(0.12, -0.16, 0.22);
    this.solid = hardSurface(1.5, undefined, 0.46, 0.55); this.glow = new THREE.MeshBasicMaterial({ vertexColors: true }); this.xray = new THREE.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.4, depthTest: false, depthWrite: false });
    const part = (b: Built) => { const g = mesh(b, this.solid, this.glow); if (b.solid) { const x = new THREE.Mesh(b.solid, this.xray); x.visible = false; x.renderOrder = 5; this.ghosts.push(x); g.add(x); } return g; };
    this.body.position.y = r.hip; this.body.add(part(r.torso)); this.head = part(r.head); this.head.position.y = r.neck; this.body.add(this.head); this.aim.position.y = r.shoulder; this.aim.add(part(r.arms)); this.body.add(this.aim); if (r.gun) { const g = part(r.gun); g.position.copy(this.hold); this.aim.add(g); }
    for (const s of [-1, 1]) { const thigh = new THREE.Group(), shin = new THREE.Group(); thigh.add(part(r.thigh)); shin.add(part(r.shin)); shin.position.y = -r.knee; thigh.add(shin); thigh.position.set(s * r.hipW, r.hip, 0); this.root.add(thigh); this.legs.push({ thigh, shin }); }
    this.shadow = new THREE.Mesh(DISC, new THREE.MeshBasicMaterial({ color: 0x1a1210, transparent: true, opacity: 0.38, depthWrite: false })); this.shadow.position.y = 0.045; this.muzzle.position.set(this.hold.x, this.hold.y, 0.9); this.aim.add(this.muzzle); this.root.add(this.body, this.shadow); this.root.scale.setScalar(scale);
  }
  setGun() { /* 机兵的武器是模型的一部分 */ }
  fire() { this.recoil = 1; }
  hit() { this.flash = 0.09; }
  setXray(v: boolean, color = 0xff4a3a) { this.xray.color.setHex(color); for (const g of this.ghosts) g.visible = v; }
  /** 0 = 完全可见，1 = 只剩淡影 */
  setCloak(k: number) { const t = k > 0.01; for (const m of [this.solid, this.glow]) { if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; } m.opacity = 1 - k * 0.93; } (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.38 * (1 - k); }

  update(dt: number, m: Motion) {
    const s = Math.sin(m.yaw), c = Math.cos(m.yaw), fwd = m.vx * s + m.vz * c, side = m.vx * c - m.vz * s, sp = Math.min(Math.hypot(fwd, side), 12), k = (r: number) => 1 - Math.exp(-r * dt);
    this.root.rotation.y = m.yaw; this.airK += (+m.air - this.airK) * k(12); this.amp += (Math.min(1, sp / 5) - this.amp) * k(10); this.phase += (sp * 2.15 * dt * this.rig.stride) / this.scale; this.lean.x += (THREE.MathUtils.clamp(fwd / 9, -0.8, 1) * 0.22 - this.lean.x) * k(8); this.lean.y += (THREE.MathUtils.clamp(-side / 9, -1, 1) * 0.16 - this.lean.y) * k(8); this.recoil *= Math.exp(-14 * dt); this.flash -= dt;
    const dir = fwd < -0.5 ? -1 : 1, turn = sp > 0.6 ? THREE.MathUtils.clamp(Math.atan2(side * dir, Math.abs(fwd) + 0.01), -0.85, 0.85) : 0;
    this.legs.forEach((l, i) => {
      const p = this.phase + i * Math.PI, sw = Math.sin(p) * 0.78 * this.amp * dir, bend = Math.max(0, Math.cos(p) * dir) * 1.15 * this.amp + 0.1; l.thigh.rotation.set(THREE.MathUtils.lerp(-sw - 0.06, i ? -0.75 : -0.15, this.airK), turn * 0.75, 0); l.shin.rotation.x = THREE.MathUtils.lerp(bend, i ? 1.1 : 0.5, this.airK);
    });
    const bob = Math.abs(Math.sin(this.phase)) * 0.055 * this.amp; this.body.position.y = this.rig.hip - 0.02 + bob - this.airK * 0.02; this.body.rotation.set(this.lean.x, turn * 0.2, this.lean.y); const breathe = Math.sin(this.phase * 0.3 + performance.now() / 700) * 0.012; this.legs.forEach(l => (l.thigh.position.y = this.rig.hip + bob * 0.6));
    this.aim.rotation.set(-m.pitch * 0.92 - this.lean.x + breathe - this.recoil * 0.06, -turn * 0.2, -this.lean.y); this.aim.position.z = -this.recoil * 0.06; this.head.rotation.set(-m.pitch * 0.6 - this.lean.x, -turn * 0.2, -this.lean.y * 0.7); this.solid.emissive.setHex(this.flash > 0 ? 0xff9a7a : 0); this.solid.emissiveIntensity = 0.75;
  }
  /** 死亡时拆成四散的零件 */
  shatter(push: THREE.Vector3): { o: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3 }[] {
    this.setXray(false); this.setCloak(0); this.root.updateMatrixWorld(true); const parts = [this.head, this.aim, this.body, ...this.legs.flatMap(l => [l.shin, l.thigh])];
    return parts.map(o => { const q = new THREE.Group(); o.matrixWorld.decompose(q.position, q.quaternion, q.scale); for (const ch of [...o.children]) if (!parts.includes(ch as THREE.Group)) q.add(ch); return { o: q as THREE.Object3D, v: new THREE.Vector3((Math.random() - 0.5) * 5, 2.5 + Math.random() * 4, (Math.random() - 0.5) * 5).addScaledVector(push, 3.5), w: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(16) }; });
  }
  dispose() { this.solid.dispose(); this.glow.dispose(); this.xray.dispose(); (this.shadow.material as THREE.Material).dispose(); }
}

// ---------- 物资箱 ----------
export const TIER_COLOR = [0x8fd3ff, 0xc77dff, 0xffb020, 0xff5d3a], EMPTY = 0x39424c; const boxes = new Map<string, Built>();
export function crateModel(tier: number, kind: 0 | 1 | 2) {
  const key = `${tier}${kind}`; let b = boxes.get(key); const col = TIER_COLOR[tier], light = new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(1.9) }), g = new THREE.Group();
  if (!b) {
    const k = new Kit(false, 1); if (kind === 1) { k.box(0x3c4652, 0.52, 0.34, 0.34, { y: 0.18, r: 0.09 }); k.box(0x55616e, 0.42, 0.2, 0.1, { y: 0.15, z: 0.2, r: 0.04 }); for (const s of [-1, 1]) k.box(0x262e38, 0.06, 0.36, 0.36, { x: s * 0.15, y: 0.18 }); }
    else { const big = kind === 2 ? 1.25 : 1; k.box(tier > 1 ? 0x3a3f49 : 0x55636f, 1.14 * big, 0.5 * big, 0.74 * big, { y: 0.27 * big, r: 0.06 }); k.box(tier > 1 ? 0x4a505c : 0x687784, 1.18 * big, 0.2 * big, 0.78 * big, { y: 0.66 * big, r: 0.07 }); for (const s of [-1, 1]) { k.box(0x262e38, 0.12, 0.78 * big, 0.82 * big, { x: s * 0.42 * big, y: 0.4 * big, r: 0.03 }); k.box(0x262e38, 0.05, 0.08, 0.3, { x: s * 0.61 * big, y: 0.42 * big }); } k.box(0x262e38, 0.2, 0.18, 0.06, { y: 0.55 * big, z: 0.4 * big }); }
    b = k.geo(); boxes.set(key, b);
  }
  g.add(mesh(b)); const bar = (w: number, h: number, d: number, y: number, z = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), light); m.position.set(0, y, z); g.add(m); }; if (kind === 1) bar(0.12, 0.05, 0.02, 0.2, 0.26); else { const q = kind === 2 ? 1.25 : 1; bar(1.16 * q, 0.035, 0.76 * q, 0.54 * q); bar(0.1, 0.06, 0.02, 0.55 * q, 0.44 * q); }
  return { mesh: g, light };
}

/** 用独立的小渲染器给每把枪拍一张缩略图，供背包和 HUD 使用 */
export function gunIcons(ids: string[]): Record<string, string> {
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); r.setSize(192, 80); r.toneMapping = THREE.ACESFilmicToneMapping; const s = new THREE.Scene(), cam = new THREE.OrthographicCamera(-0.62, 0.62, 0.26, -0.26, 0.1, 10), out: Record<string, string> = {}; cam.position.set(-3, 0.5, 0); s.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 3)); const l = new THREE.DirectionalLight(0xffffff, 3); l.position.set(-3, 3, 1); s.add(l);
  for (const id of ids) { const p = gunOf(id).build(), g = new THREE.Group(); g.add(p.body, p.mag); const c = new THREE.Box3().setFromObject(g), m = c.getCenter(new THREE.Vector3()), z = c.max.z - c.min.z; g.position.copy(m).negate(); const h = new THREE.Group(); h.add(g); h.scale.setScalar(Math.min(1.12 / z, 1.3)); s.add(h); cam.lookAt(0, 0, 0); r.render(s, cam); out[id] = r.domElement.toDataURL(); s.remove(h); }
  r.dispose(); r.forceContextLoss(); return out;
}
