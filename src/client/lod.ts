import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

/** 用已经是半精度编码的数据建属性。引擎的 Float16BufferAttribute 会把传入的数字再转换一遍，不能直接用 */
export function halfAttr(raw: Uint16Array, size: number): THREE.BufferAttribute { const F = (globalThis as unknown as { Float16Array?: new (b: ArrayBufferLike, o: number, n: number) => Float32Array }).Float16Array; if (F) return new THREE.BufferAttribute(new F(raw.buffer, raw.byteOffset, raw.length), size); const f = new Float32Array(raw.length); for (let i = 0; i < raw.length; i++) f[i] = THREE.DataUtils.fromHalfFloat(raw[i]); return new THREE.BufferAttribute(f, size); }
export const lodReady = () => MeshoptSimplifier.ready;
/** 只换索引、共用顶点的简化模型：ratio 是保留的面数比例，error 是允许的相对误差。蒙皮权重和颜色都原样保留 */
export function simplify(g: THREE.BufferGeometry, ratio: number, error = 0.02, loose = false): THREE.BufferGeometry {
  const P = g.attributes.position, n = P.count, pos = new Float32Array(n * 3); for (let i = 0; i < n; i++) { pos[i * 3] = P.getX(i); pos[i * 3 + 1] = P.getY(i); pos[i * 3 + 2] = P.getZ(i); }
  const idx = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: n }, (_, i) => i), want = Math.max(36, Math.floor((idx.length * ratio) / 3) * 3), C = g.attributes.color, col = C && C.itemSize === 4 ? new Float32Array(n * 4) : null; if (col) for (let i = 0; i < n * 4; i++) col[i] = Math.min(2, C.getComponent(i >> 2, i & 3));
  const [out] = col ? MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, col, 4, [0.5, 0.5, 0.5, 0.15], null, want, error, ['Prune']) : MeshoptSimplifier.simplify(idx, pos, 3, want, error, loose ? ['Prune', 'Permissive'] : ['Prune']);
  const r = new THREE.BufferGeometry(); for (const k of Object.keys(g.attributes)) r.setAttribute(k, g.attributes[k]); r.setIndex(new THREE.BufferAttribute(n < 65536 ? Uint16Array.from(out) : out, 1)); r.boundingBox = g.boundingBox; r.boundingSphere = g.boundingSphere; return r;
}
/** 先去掉用不到的顶点，再重排成适合显卡缓存的紧凑模型 */
export function compact(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const idx = Uint32Array.from(g.index!.array), [map, count] = MeshoptSimplifier.compactMesh(idx), r = new THREE.BufferGeometry();
  for (const k of Object.keys(g.attributes)) { const a = g.attributes[k], s = a.itemSize, weave = a instanceof THREE.InterleavedBufferAttribute ? a : null, src = weave ? weave.data.array : a.array, step = weave ? weave.data.stride : s, from = weave ? weave.offset : 0, A = new (src.constructor as Float32ArrayConstructor)(count * s); for (let i = 0; i < map.length; i++) if (map[i] !== 0xffffffff) for (let j = 0; j < s; j++) A[map[i] * s + j] = src[from + i * step + j]; r.setAttribute(k, new THREE.BufferAttribute(A, s, a.normalized)); }
  r.setIndex(new THREE.BufferAttribute(count < 65536 ? Uint16Array.from(idx) : idx, 1)); r.computeBoundingSphere(); r.computeBoundingBox(); return r;
}
