import * as THREE from 'three';

type V = [number, number, number];
/** 雕塑用的基本体：胶囊（两端半径可不同）或椭球。坐标是模型绑定姿势下的米；人物朝 -z，右手在 +x */
export interface Prim { a: V; b?: V; r?: number; q?: number; e?: V; tilt?: number; bone: string; to?: string; c: number; m?: number; k?: number; cut?: boolean; glow?: number }
/** m：0 粗布 0.5 皮革或湿滑表面 1 金属；glow：自发光强度 */
export const cap = (bone: string, a: V, b: V, r: number, q: number, c: number, o: Partial<Prim> = {}): Prim => ({ bone, a, b, r, q, c, ...o });
export const egg = (bone: string, a: V, e: V, c: number, o: Partial<Prim> = {}): Prim => ({ bone, a, e, c, ...o });
/** 左右对称复制；骨骼名里的 Right 换成 Left */
export const both = (l: Prim[]): Prim[] => l.flatMap(p => [p, { ...p, bone: p.bone.replace('Right', 'Left'), to: p.to?.replace('Right', 'Left'), a: [-p.a[0], p.a[1], p.a[2]] as V, b: p.b ? ([-p.b[0], p.b[1], p.b[2]] as V) : undefined }]);

function dist(p: Prim, x: number, y: number, z: number): number {
  if (p.e) { let dy = y - p.a[1], dz = z - p.a[2]; if (p.tilt) { const c = Math.cos(p.tilt), s = Math.sin(p.tilt), t = dy * c - dz * s; dz = dy * s + dz * c; dy = t; } const dx = x - p.a[0], [ex, ey, ez] = p.e, k0 = Math.hypot(dx / ex, dy / ey, dz / ez), k1 = Math.hypot(dx / (ex * ex), dy / (ey * ey), dz / (ez * ez)); return k1 < 1e-6 ? -Math.min(ex, ey, ez) : (k0 * (k0 - 1)) / k1; }
  const [ax, ay, az] = p.a, [bx, by, bz] = p.b!, vx = bx - ax, vy = by - ay, vz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy + (z - az) * vz) / (vx * vx + vy * vy + vz * vz || 1))); return Math.hypot(x - ax - vx * t, y - ay - vy * t, z - az - vz * t) - (p.r! + (p.q! - p.r!) * t);
}
const smin = (a: number, b: number, k: number) => { const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (b - a)) / k)); return b + (a - b) * h - k * h * (1 - h); };

/** 把一组基本体融合成一张网格，并按距离自动绑定到骨骼。wave 是沿法线的细节位移 */
export function sculpt(prims: Prim[], cell: number, bones: string[] | null, wave?: (x: number, y: number, z: number, m: number) => number): THREE.BufferGeometry {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], box = prims.map(p => { const r = p.e ? Math.max(...p.e) : Math.max(p.r!, p.q!), pts = [p.a, p.b ?? p.a], b = [0, 1, 2].map(i => [Math.min(pts[0][i], pts[1][i]) - r, Math.max(pts[0][i], pts[1][i]) + r]); if (!p.cut) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], b[i][0]); hi[i] = Math.max(hi[i], b[i][1]); } return b; });
  const pad = cell * 2, n = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i] + pad * 2) / cell) + 1), [nx, ny, nz] = n, o = lo.map(v => v - pad), F = new Float32Array(nx * ny * nz).fill(9), at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  prims.forEach((p, q) => { const k = p.k ?? 0.03, m = k + cell * 2, r = [0, 1, 2].map(i => [Math.max(0, Math.floor((box[q][i][0] - m - o[i]) / cell)), Math.min(n[i] - 1, Math.ceil((box[q][i][1] + m - o[i]) / cell))]); for (let c = r[2][0]; c <= r[2][1]; c++) for (let b = r[1][0]; b <= r[1][1]; b++) for (let a = r[0][0]; a <= r[0][1]; a++) { const d = dist(p, o[0] + a * cell, o[1] + b * cell, o[2] + c * cell), i = at(a, b, c); F[i] = p.cut ? -smin(-F[i], d, k) : smin(F[i], d, k); } });
  // 表面网格：每个跨越表面的格子放一个顶点，再连成四边形
  const id = new Int32Array(nx * ny * nz).fill(-1), P: number[] = [], idx: number[] = [], C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], f = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { let neg = 0; for (let c = 0; c < 8; c++) { f[c] = F[at(i + C[c][0], j + C[c][1], k + C[c][2])]; if (f[c] < 0) neg++; } if (!neg || neg === 8) continue; let x = 0, y = 0, z = 0, m = 0; for (const [a, b] of E) if (f[a] < 0 !== f[b] < 0) { const t = f[a] / (f[a] - f[b]); x += C[a][0] + (C[b][0] - C[a][0]) * t; y += C[a][1] + (C[b][1] - C[a][1]) * t; z += C[a][2] + (C[b][2] - C[a][2]) * t; m++; } id[at(i, j, k)] = P.length / 3; P.push(o[0] + (i + x / m) * cell, o[1] + (j + y / m) * cell, o[2] + (k + z / m) * cell); }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const s = F[at(i, j, k)] < 0; if (s !== F[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !s); if (s !== F[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !s); if (s !== F[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !s); }
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(idx); g.computeVertexNormals();
  const N = g.attributes.normal, cnt = P.length / 3, col = new Float32Array(cnt * 4), si = new Uint16Array(cnt * 4), sw = new Float32Array(cnt * 4), pal = prims.map(p => new THREE.Color(p.c).multiplyScalar(p.glow ? 1 + p.glow : 1)), acc = new Map<number, number>();
  for (let v = 0; v < cnt; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2]; let W = 0, r = 0, gg = 0, b = 0, m = 0, best = 1e9, solid = 1e9; acc.clear(); const ds = prims.map((p, i) => { const d = Math.abs(dist(p, x, y, z)); if (!p.cut) solid = Math.min(solid, d); if (!p.cut || d < cell * 1.5) best = Math.min(best, d + (p.cut ? cell * 0.2 : 0)); void i; return d; });
    prims.forEach((p, i) => { const e = ds[i] - best, es = ds[i] - solid; const w = Math.exp(-e / (cell * 0.35)); if (e < 0.05 && w > 0.004 && (!p.cut || ds[i] < cell * 1.5)) { W += w; r += pal[i].r * w; gg += pal[i].g * w; b += pal[i].b * w; m += (p.m ?? 0) * w; } if (!bones || p.cut || es > 0.09) return; const s = Math.exp(-es / 0.02), t = p.to && p.b ? Math.max(0, Math.min(1, ((x - p.a[0]) * (p.b[0] - p.a[0]) + (y - p.a[1]) * (p.b[1] - p.a[1]) + (z - p.a[2]) * (p.b[2] - p.a[2])) / ((p.b[0] - p.a[0]) ** 2 + (p.b[1] - p.a[1]) ** 2 + (p.b[2] - p.a[2]) ** 2))) : 0, A = bones.indexOf(p.bone), B = p.to ? bones.indexOf(p.to) : A; acc.set(A, (acc.get(A) ?? 0) + s * (1 - t)); if (t) acc.set(B, (acc.get(B) ?? 0) + s * t); });
    col.set([r / W, gg / W, b / W, m / W], v * 4); const top = [...acc].sort((p, q) => q[1] - p[1]).slice(0, 4), sum = top.reduce((s, q) => s + q[1], 0) || 1; top.forEach(([bi, w], i) => { si[v * 4 + i] = Math.max(0, bi); sw[v * 4 + i] = w / sum; }); if (wave) { const h = wave(x, y, z, m / W); P[v * 3] += N.getX(v) * h; P[v * 3 + 1] += N.getY(v) * h; P[v * 3 + 2] += N.getZ(v) * h; }
  }
  g.dispose(); g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(idx); g.setAttribute('color', new THREE.BufferAttribute(col, 4)); if (bones) { g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); } g.computeVertexNormals(); g.computeBoundingSphere(); return g;
}
