import * as THREE from 'three';
import { halfAttr } from './lod';

/** 角色造型的紧凑存档：一段 JSON 目录，后面跟着原始顶点数据 */
interface Entry { id: string; level: number; n: number; idx: number; skin: boolean }
interface Head { hash: string; bones: string[]; list: Entry[] }
const H = THREE.DataUtils.toHalfFloat;
export function packBodies(hash: string, bones: string[], shapes: Record<string, THREE.BufferGeometry[]>): Uint8Array {
  const list: Entry[] = [], parts: ArrayBufferView[] = []; for (const [id, gs] of Object.entries(shapes)) gs.forEach((g, level) => {
    const P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color, S = g.attributes.skinIndex, W = g.attributes.skinWeight, n = P.count, pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), col = new Uint16Array(n * 4), I = Uint16Array.from(g.index!.array); if (n > 65535) throw new Error(`${id} 顶点过多`);
    for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { pos[i * 3 + k] = P.getComponent(i, k); nor[i * 4 + k] = Math.round(N.getComponent(i, k) * 127); } for (let k = 0; k < 4; k++) col[i * 4 + k] = H(C.getComponent(i, k)); } parts.push(pos, nor, col);
    if (S) { const si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { let left = 255; for (let k = 3; k > 0; k--) { si[i * 4 + k] = S.getComponent(i, k); left -= sw[i * 4 + k] = Math.round(W.getComponent(i, k) * 255); } si[i * 4] = S.getComponent(i, 0); sw[i * 4] = left; } parts.push(si, sw); }
    parts.push(I); list.push({ id, level, n, idx: I.length, skin: !!S });
  });
  const head = new TextEncoder().encode(JSON.stringify({ hash, bones, list } satisfies Head)), pad = (n: number) => (n + 3) & ~3, size = 4 + pad(head.length) + parts.reduce((s, p) => s + pad(p.byteLength), 0), out = new Uint8Array(size); new DataView(out.buffer).setUint32(0, head.length, true); out.set(head, 4); let o = 4 + pad(head.length); for (const p of parts) { out.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), o); o += pad(p.byteLength); } return out;
}
export function readHead(buf: ArrayBuffer): { head: Head; at: number } { const len = new DataView(buf).getUint32(0, true); return { head: JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))) as Head, at: 4 + ((len + 3) & ~3) }; }
export function unpackBodies(buf: ArrayBuffer): { bones: string[]; shapes: Record<string, THREE.BufferGeometry[]> } {
  const { head, at } = readHead(buf), shapes: Record<string, THREE.BufferGeometry[]> = {}; let o = at; const take = <T>(C: new (b: ArrayBuffer, o: number, n: number) => T, n: number, bytes: number) => { const a = new C(buf, o, n); o += (n * bytes + 3) & ~3; return a; };
  for (const e of head.list) { const g = new THREE.BufferGeometry(), n = e.n; g.setAttribute('position', new THREE.BufferAttribute(take(Float32Array, n * 3, 4), 3)); g.setAttribute('normal', new THREE.BufferAttribute(take(Int8Array, n * 4, 1), 4, true)); g.setAttribute('color', halfAttr(take(Uint16Array, n * 4, 2), 4)); if (e.skin) { g.setAttribute('skinIndex', new THREE.BufferAttribute(take(Uint8Array, n * 4, 1), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(take(Uint8Array, n * 4, 1), 4, true)); } g.setIndex(new THREE.BufferAttribute(take(Uint16Array, e.idx, 2), 1)); (shapes[e.id] ??= [])[e.level] = g; }
  return { bones: head.bones, shapes };
}
/** 造型源码的指纹：改了造型却忘记重新烘焙时，测试会提醒 */
export function fingerprint(src: string[]) { let h = 2166136261; for (const s of src) for (const c of s.replace(/\r/g, '')) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0).toString(16); }
