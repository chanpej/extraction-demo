import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const flat = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
interface At { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; glow?: boolean; r?: number }
const E = new THREE.Euler(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1);

export function paint(g: THREE.BufferGeometry, color: number, k = 1) {
  const c = new THREE.Color(color).multiplyScalar(k), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
/** 倒角方块；太薄的面退化成普通方块 */
export function chamfer(w: number, h: number, d: number, r = 0.04, seg = 1): THREE.BufferGeometry {
  const m = Math.min(w, h, d); if (m < 0.05) return flat(new THREE.BoxGeometry(w, h, d)); return flat(new RoundedBoxGeometry(w, h, d, seg, Math.min(r, m * 0.35)));
}

/** 用少量基本形状拼模型，最后合并成“实体 + 发光”两个网格 */
export class Kit {
  private solid: THREE.BufferGeometry[] = []; private lit: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: number, o: At = {}) {
    let geo = flat(g); geo.deleteAttribute('uv'); geo = paint(geo, color, o.glow ? 2.2 : 1);
    geo.applyMatrix4(M.compose(new THREE.Vector3(o.x ?? 0, o.y ?? 0, o.z ?? 0), Q.setFromEuler(E.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)), ONE)); (o.glow ? this.lit : this.solid).push(geo); return this;
  }
  box(color: number, w: number, h: number, d: number, o: At = {}) { return this.add(chamfer(w, h, d, o.r ?? 0.03), color, o); }
  cyl(color: number, r0: number, r1: number, h: number, o: At = {}, n = 14) { return this.add(new THREE.CylinderGeometry(r0, r1, h, n), color, o); }
  ball(color: number, r: number, o: At = {}, sx = 1, sy = 1, sz = 1) { return this.add(new THREE.SphereGeometry(r, 14, 10).scale(sx, sy, sz), color, o); }
  cap(color: number, r: number, l: number, o: At = {}) { return this.add(new THREE.CapsuleGeometry(r, l, 4, 10), color, o); }
  geo() { return { solid: this.solid.length ? mergeGeometries(this.solid) : null, glow: this.lit.length ? mergeGeometries(this.lit) : null }; }
}
export type Built = ReturnType<Kit['geo']>;

/** 全局共享材质：角色、武器、道具都用顶点色 */
export const SOLID = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.28 });
export const GLOW = new THREE.MeshBasicMaterial({ vertexColors: true });
export function mesh(b: Built, solid: THREE.Material = SOLID, glow: THREE.Material = GLOW) { const g = new THREE.Group(); if (b.solid) g.add(new THREE.Mesh(b.solid, solid)); if (b.glow) g.add(new THREE.Mesh(b.glow, glow)); return g; }
