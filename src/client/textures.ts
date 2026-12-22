import * as THREE from 'three';

const N = 256;
/** 可无缝平铺的值噪声 */
function noise(period: number, seed: number) {
  const g = new Float32Array(period * period); let s = seed; for (let i = 0; i < g.length; i++) { s = (s * 16807) % 2147483647; g[i] = s / 2147483647; }
  return (x: number, y: number) => { const fx = (x / N) * period, fy = (y / N) * period, x0 = Math.floor(fx), y0 = Math.floor(fy), k = (t: number) => t * t * (3 - 2 * t), u = k(fx - x0), v = k(fy - y0), at = (i: number, j: number) => g[(((j % period) + period) % period) * period + (((i % period) + period) % period)]; return (at(x0, y0) * (1 - u) + at(x0 + 1, y0) * u) * (1 - v) + (at(x0, y0 + 1) * (1 - u) + at(x0 + 1, y0 + 1) * u) * v; };
}
export interface Surface { map: THREE.Texture; normalMap: THREE.Texture }
type Fn = (x: number, y: number, n: (o: number) => number) => { h: number; c: number };

/** 由高度函数同时生成灰度颜色和法线贴图 */
function surface(fn: Fn, strength: number): Surface {
  const oct = [4, 8, 16, 32, 64, 128].map((p, i) => noise(p, 1234 + i * 77)), H = new Float32Array(N * N), col = new ImageData(N, N), nor = new ImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const r = fn(x, y, o => oct[o](x, y)), i = y * N + x, v = Math.max(0, Math.min(255, r.c * 255)); H[i] = r.h; col.data.set([v, v, v, 255], i * 4); }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const h = (a: number, b: number) => H[((b + N) % N) * N + ((a + N) % N)], dx = (h(x - 1, y) - h(x + 1, y)) * strength, dy = (h(x, y - 1) - h(x, y + 1)) * strength, l = Math.hypot(dx, dy, 1); nor.data.set([(dx / l) * 127 + 128, (-dy / l) * 127 + 128, (1 / l) * 127 + 128, 255], (y * N + x) * 4); }
  const tex = (d: ImageData, srgb: boolean) => { const c = document.createElement('canvas'); c.width = c.height = N; c.getContext('2d')!.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return { map: tex(col, true), normalMap: tex(nor, false) };
}
const seam = (v: number, p: number, w: number) => { const m = ((v % p) + p) % p, d = Math.min(m, p - m); return Math.min(1, d / w); };

export function surfaces() {
  return {
    concrete: surface((x, y, n) => { const s = Math.min(seam(x, 128, 2.5), seam(y, 128, 2.5)), g = n(5) * 0.5 + n(3) * 0.5; return { h: s * 0.8 + g * 0.25, c: 0.8 + g * 0.12 + n(1) * 0.1 - (1 - s) * 0.22 }; }, 2.2),
    plaster: surface((x, y, n) => { const s = Math.min(seam(x, 256, 2), seam(y, 128, 2)); return { h: s + n(5) * 0.08, c: 0.9 + n(4) * 0.05 + n(1) * 0.06 - (1 - s) * 0.2 }; }, 1.8),
    metal: surface((x, y, n) => { const s = Math.min(seam(x, 128, 2), seam(y, 128, 2)), rx = ((x + 12) % 128) - 24, ry = ((y + 12) % 128) - 24, rv = Math.hypot(rx, ry) < 5 ? 1 : 0, br = noiseLine(y); return { h: s * 0.8 + rv * 0.7, c: 0.84 + br * 0.08 + n(1) * 0.07 - (1 - s) * 0.25 - rv * 0.05 }; }, 2.4),
    container: surface((x, y, n) => { const w = Math.sin((x / N) * Math.PI * 2 * 8), h = Math.max(-0.6, Math.min(0.6, w * 1.6)); return { h: h * 3, c: 0.82 + h * 0.13 + n(1) * 0.1 - (n(2) > 0.78 ? 0.12 : 0) + (y < 0 ? 1 : 0) }; }, 1.6),
    wood: surface((x, y, n) => { const p = Math.floor(y / 43), s = seam(y, 43, 2.5), gr = Math.sin(y * 0.9 + n(1) * 14 + p * 7) * 0.5 + 0.5, e = Math.min(x, y, N - x, N - y) < 20 ? 1 : 0, ed = Math.abs(Math.min(x, y, N - x, N - y) - 20) < 1.5 ? 1 : 0; return { h: s + gr * 0.12 + e * 1.2 - ed, c: 0.72 + gr * 0.12 + n(3) * 0.12 - (1 - s) * 0.3 + e * 0.08 - ed * 0.25 }; }, 1.8),
    floor: surface((x, y, n) => { const s = Math.min(seam(x, 64, 2), seam(y, 64, 2)), t = ((Math.floor(x / 64) + Math.floor(y / 64)) % 2) * 0.05; return { h: s, c: 0.82 + t + n(4) * 0.05 + n(1) * 0.08 - (1 - s) * 0.22 }; }, 1.5),
    dark: surface((_x, _y, n) => ({ h: n(5) * 0.2, c: 0.88 + n(4) * 0.1 }), 1),
  };
}
const lines = Array.from({ length: N }, (_, i) => Math.abs(Math.sin(i * 127.1) * 43758.5) % 1), noiseLine = (y: number) => lines[y];
export function detailTexture() { return surface((_x, _y, n) => ({ h: 0, c: 0.72 + n(5) * 0.22 + n(4) * 0.2 + n(2) * 0.14 }), 1).map; }
/** 柔和圆点，用于粒子和光晕 */
export function dotTexture() { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, '#fff'); r.addColorStop(0.3, 'rgba(255,255,255,.65)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); }
