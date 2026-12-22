/** 离线烘焙全局光照：夜空、月光反弹、上百盏煤气灯。输出一张覆盖全图的三维光照体。用法：npm run bake */
import RAPIER from '@dimforge/rapier3d-compat';
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { GI, MOON_DIR, MOON_E, realTint } from '../src/client/palette';
import { World } from '../src/sim/world';

const N = GI.w * GI.w * GI.h, RAYS = 64;
interface Job { out: SharedArrayBuffer; prev: SharedArrayBuffer | null; from: number; to: number }
const idx = (x: number, y: number, z: number) => (z * GI.h + y) * GI.w + x;

async function run({ out, prev, from, to }: Job) {
  await RAPIER.init(); const w = new World(), O = new Float32Array(out), P = prev ? new Float32Array(prev) : null; // 四个通道：RGB 照度 + 天空可见度；可见度 -1 表示体素在实体内部
  const buf = readFileSync('public/assets/sky/sky.hdr'), l = new HDRLoader(); l.setDataType(THREE.FloatType); const sky = l.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) as ArrayBuffer), D = sky.data as Float32Array;
  const skyAt = (d: THREE.Vector3, k: number[]) => { const u = Math.floor((Math.atan2(d.z, d.x) / (2 * Math.PI) + 0.5) * sky.width) % sky.width, v = Math.min(sky.height - 1, Math.floor((0.5 - Math.asin(d.y) / Math.PI) * sky.height)), i = (v * sky.width + u) * 4; for (let c = 0; c < 3; c++) k[c] = Math.min(D[i + c], 1) * 0.2 + [0.022, 0.034, 0.055][c]; }; // 夜空本身加上薄雾散射的月光
  const dirs = Array.from({ length: RAYS }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / RAYS, r = Math.sqrt(1 - y * y), a = i * 2.399963; return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r); });
  const lights = w.lamps.map(q => ({ p: new THREE.Vector3(q.x, q.y, q.z), c: new THREE.Color(q.c), i: q.i * 0.42, r: q.r * 1.1 })), C = 16, grid = new Map<number, typeof lights>(); for (const q of lights) for (let a = Math.floor((q.p.x - q.r) / C); a <= Math.floor((q.p.x + q.r) / C); a++) for (let b = Math.floor((q.p.z - q.r) / C); b <= Math.floor((q.p.z + q.r) / C); b++) { const key = a * 1000 + b, l = grid.get(key) ?? []; l.push(q); grid.set(key, l); }
  const o = new THREE.Vector3(), hp = new THREE.Vector3(), n = new THREE.Vector3(), to_ = new THREE.Vector3(), k = [0, 0, 0], tints = new Map<unknown, THREE.Color>(), ground = new THREE.Color(0.16, 0.15, 0.14);
  const lamp = (p: THREE.Vector3, nn: THREE.Vector3 | null, e: number[]) => { for (const q of grid.get(Math.floor(p.x / C) * 1000 + Math.floor(p.z / C)) ?? []) { to_.subVectors(q.p, p); const d = to_.length(); if (d > q.r || d < 0.05) continue; to_.divideScalar(d); const c = nn ? to_.dot(nn) : 0.45; if (c <= 0) continue; const h = w.trace(p, to_, d - 0.5); if (h) continue; const f = (q.i * c * (1 - (d / q.r) ** 4) ** 2) / (d * d + 0.6); e[0] += q.c.r * f; e[1] += q.c.g * f; e[2] += q.c.b * f; } };
  const vol = (p: THREE.Vector3, e: number[]) => { if (!P) { e[0] += 0.02; e[1] += 0.025; e[2] += 0.035; return; } const x = THREE.MathUtils.clamp(Math.floor((p.x + GI.half) / GI.cell), 0, GI.w - 1), y = THREE.MathUtils.clamp(Math.floor(p.y / GI.cell), 0, GI.h - 1), z = THREE.MathUtils.clamp(Math.floor((p.z + GI.half) / GI.cell), 0, GI.w - 1), i = idx(x, y, z) * 4; for (let c = 0; c < 3; c++) e[c] += P[i + c]; };
  for (let z = from; z < to; z++) for (let y = 0; y < GI.h; y++) for (let x = 0; x < GI.w; x++) {
    const i = idx(x, y, z) * 4; o.set((x + 0.5) * GI.cell - GI.half, (y + 0.5) * GI.cell, (z + 0.5) * GI.cell - GI.half); let inside = 0; for (const a of [0, 30, 63]) { const h = w.trace(o, dirs[a], 0.02); if (h && h.t === 0) inside++; }
    if (inside) { O[i] = O[i + 1] = O[i + 2] = 0; O[i + 3] = -1; continue; }
    const e = [0, 0, 0]; let vis = 0, up = 0;
    for (const d of dirs) {
      if (d.y > 0) up++; const h = w.trace(o, d, 60); if (!h) { if (d.y > 0) { skyAt(d, k); vis++; } else { k[0] = 0.01; k[1] = 0.014; k[2] = 0.02; } for (let c = 0; c < 3; c++) e[c] += k[c]; continue; }
      let t = ground; if (h.part) { t = tints.get(h.part)!; if (!t) { t = realTint(h.part.c, h.part.m).multiplyScalar(0.7); tints.set(h.part, t); } } hp.copy(o).addScaledVector(d, h.t); n.set(h.n.x, h.n.y, h.n.z); hp.addScaledVector(n, 0.04); const r = [0, 0, 0], s = n.dot(MOON_DIR); if (s > 0 && !w.trace(hp, MOON_DIR, 120)) for (let c = 0; c < 3; c++) r[c] += MOON_E[c] * s; if (h.part && ['glow', 'rose', 'clock', 'lancet'].includes(h.part.m)) { t.set(h.part.m === 'rose' ? 0x7a4ad0 : h.part.c); for (let c = 0; c < 3; c++) e[c] += [t.r, t.g, t.b][c] * 0.9; continue; } lamp(hp, n, r); hp.addScaledVector(n, 0.55); vol(hp, r); e[0] += (r[0] * t.r) / Math.PI; e[1] += (r[1] * t.g) / Math.PI; e[2] += (r[2] * t.b) / Math.PI;
    }
    for (let c = 0; c < 3; c++) e[c] *= Math.PI / RAYS; lamp(o, null, e); O[i] = e[0]; O[i + 1] = e[1]; O[i + 2] = e[2]; O[i + 3] = vis / up;
  }
}
/** 实体内部的体素用邻居填充，避免插值时墙边发黑 */
function dilate(O: Float32Array) { for (let pass = 0; pass < 3; pass++) { const C = O.slice(); for (let z = 0; z < GI.w; z++) for (let y = 0; y < GI.h; y++) for (let x = 0; x < GI.w; x++) { const i = idx(x, y, z) * 4; if (C[i + 3] >= 0) continue; const s = [0, 0, 0, 0]; let n = 0; for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const X = x + a, Y = y + b, Z = z + c; if (X < 0 || Y < 0 || Z < 0 || X >= GI.w || Y >= GI.h || Z >= GI.w) continue; const j = idx(X, Y, Z) * 4; if (C[j + 3] < 0) continue; for (let q = 0; q < 4; q++) s[q] += C[j + q]; n++; } if (n) for (let q = 0; q < 4; q++) O[i + q] = s[q] / n; } } for (let i = 3; i < O.length; i += 4) if (O[i] < 0) O[i] = 0; }

if (!isMainThread) { await run(workerData as Job); parentPort!.postMessage(0); } else {
  const T = Math.max(2, Math.min(10, cpus().length - 4)); let prev: SharedArrayBuffer | null = null, t0 = Date.now(); // 留出几个核，避免电脑卡住
  for (let pass = 0; pass < 2; pass++) {
    const out = new SharedArrayBuffer(N * 16), step = 4; let next = 0;
    await Promise.all(Array.from({ length: T }, async () => { while (next < GI.w) { const from = next; next += step * 2; await new Promise<void>((ok, no) => { const q = new Worker(new URL(import.meta.url), { workerData: { out, prev, from, to: Math.min(GI.w, from + step * 2) } satisfies Job }); q.once('message', () => ok()); q.once('error', no); }); } }));
    dilate(new Float32Array(out)); prev = out; console.log(`第 ${pass + 1} 次反弹完成，用时 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
  }
  const F = new Float32Array(prev!), B = Buffer.alloc(N * 4); let mx = 0; for (let i = 0; i < N; i++) { for (let c = 0; c < 3; c++) { mx = Math.max(mx, F[i * 4 + c]); B[i * 4 + c] = Math.round(Math.sqrt(Math.min(1, F[i * 4 + c] / GI.max)) * 255); } B[i * 4 + 3] = Math.round(F[i * 4 + 3] * 255); }
  writeFileSync('public/assets/sky/gi.bin', B); const at = (x: number, y: number, z: number) => { const i = idx(Math.floor((x + GI.half) / GI.cell), Math.floor(y / GI.cell), Math.floor((z + GI.half) / GI.cell)) * 4; return [0, 1, 2, 3].map(c => F[i + c].toFixed(2)).join(' '); };
  console.log('最大照度', mx.toFixed(1), '| 街心', at(0, 1.5, 20), '| 教堂', at(0, 1.5, -56), '| 庄园', at(20, 1.5, -98), '| 码头', at(30, 1.5, 104), '| 墓园', at(-100, 1.5, -100)); console.log((B.length / 1e6).toFixed(1) + ' MB');
}
