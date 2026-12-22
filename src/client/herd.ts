import * as THREE from 'three';
import { flatten, type Assets, type ModelId } from './assets';
import { compact, simplify } from './lod';

const BALL = new THREE.Sphere(), NEAR = 9;
interface Level { meshes: THREE.InstancedMesh[]; mat: THREE.InstancedBufferAttribute; sig: number; n: number }
/** 同一种道具的全部实例：每帧只提交看得见的，九米外换成简化模型 */
export class Herd {
  private levels: Level[]; private c: Float32Array; private r: number[] = [];
  constructor(scene: THREE.Scene, a: Assets, id: ModelId, private spots: THREE.Matrix4[], private far: number, off: boolean) {
    const f = flatten(a.models[id]), full = f.parts; if (off) for (const p of full) { p.mat = p.mat.clone(); p.mat.emissive.setHex(0); } else for (const p of full) if (/glass|flame|lamp$|lamps_/i.test(p.mat.name) && !/clock/.test(p.mat.name) && !/^street_lamp_01$/.test(p.mat.name)) { p.mat.emissive.setRGB(1, 0.55, 0.2); p.mat.emissiveIntensity = /street/.test(p.mat.name) ? 2.2 : 2.6; p.mat.emissiveMap = null; p.mat.depthWrite = false; }
    const low = a.far[id], tris = (g: THREE.BufferGeometry) => (g.index?.count ?? g.attributes.position.count) / 3, thin = (g: THREE.BufferGeometry, want: number) => (tris(g) > want * 1.2 ? compact(simplify(g, want / tris(g), 0.12, true)) : g); // 坏灯的远景模型要沿用上面处理过的材质，否则会发光
    const lite = low ? flatten(low).parts.map((p, i) => ({ geo: thin(p.geo, 340), mat: (full.find(x => x.mat.name === p.mat.name) ?? full[Math.min(i, full.length - 1)]).mat })) : full.map(p => ({ geo: thin(p.geo, Math.max(60, tris(p.geo) * 0.22)), mat: p.mat })), n = spots.length;
    const R = f.box.getBoundingSphere(new THREE.Sphere()), v = new THREE.Vector3(); this.c = new Float32Array(n * 3); spots.forEach((m, i) => { v.copy(R.center).applyMatrix4(m).toArray(this.c, i * 3); this.r.push(R.radius * m.getMaxScaleOnAxis()); });
    this.levels = [full, lite].map((parts, k) => { const mat = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16); mat.setUsage(THREE.DynamicDrawUsage); return { mat, sig: -1, n: 0, meshes: parts.map(p => { const m = new THREE.InstancedMesh(p.geo, p.mat, 1); m.instanceMatrix = mat; m.frustumCulled = false; m.receiveShadow = true; m.castShadow = k === 1 && !p.mat.transparent; m.matrixAutoUpdate = false; scene.add(m); return m; }) }; });
  }
  private commit(l: Level, n: number, sig: number) { if (l.sig === sig && l.n === n) return; l.sig = sig; l.n = n; if (n) { l.mat.clearUpdateRanges(); l.mat.addUpdateRange(0, n * 16); l.mat.needsUpdate = true; } for (const m of l.meshes) { m.count = n; m.visible = n > 0; } }
  /** 预热与计算阴影时提交全部实例 */
  all() { for (const l of this.levels) { this.spots.forEach((m, i) => m.toArray(l.mat.array, i * 16)); this.commit(l, this.spots.length, -2); } }
  update(f: THREE.Frustum, cam: THREE.Vector3) {
    const n = [0, 0], sig = [17, 17], C = this.c; for (let i = 0; i < this.spots.length; i++) { const x = C[i * 3], y = C[i * 3 + 1], z = C[i * 3 + 2], r = this.r[i], d = Math.hypot(x - cam.x, y - cam.y, z - cam.z) - r; if (d > this.far) continue; BALL.center.set(x, y, z); BALL.radius = r; if (!f.intersectsSphere(BALL)) continue; const k = d < NEAR ? 0 : 1; this.spots[i].toArray(this.levels[k].mat.array, n[k]++ * 16); sig[k] = (sig[k] * 31 + i + 1) | 0; }
    this.levels.forEach((l, k) => this.commit(l, n[k], sig[k]));
  }
}
