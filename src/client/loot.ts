import * as THREE from 'three';
import { flatten, type Assets, type ModelId } from './assets';
import { applyGI } from './gi';
import { cap, egg, sculpt } from './sculpt';
import { Tentacles, ring } from './tentacle';
import { hardSurface } from './kit';

export const TIER_COLOR = [0xc9b48a, 0xe0a84a, 0xa874ff, 0x50e0b0], EMPTY = 0x1a1814;
let A: Assets; const cache = new Map<string, { geo: THREE.BufferGeometry; mat: THREE.Material }[]>(); let sack: THREE.BufferGeometry | null = null, idol: THREE.BufferGeometry | null = null; let stone: THREE.Material;
export const setLoot = (a: Assets) => { A = a; stone = hardSurface(1.4, undefined, 0.4, 0.05); };
function parts(id: ModelId, tint: number, key: string) { let p = cache.get(key); if (!p) { const f = flatten(A.models[id]); p = f.parts.map(x => { const m = x.mat.clone(); m.color.setHex(tint); m.onBeforeCompile = s => applyGI(s); x.geo.translate(-f.center.x, 0, -f.center.z); return { geo: x.geo, mat: m }; }); cache.set(key, p); } return p; }
/** 箱子、遗物袋、降临祭品。light 是会随“已搜空”熄灭的发光点 */
export function lootModel(tier: number, kind: 0 | 1 | 2): { mesh: THREE.Group; light: THREE.MeshBasicMaterial; extra: Tentacles | null } {
  const g = new THREE.Group(), light = new THREE.MeshBasicMaterial({ color: new THREE.Color(TIER_COLOR[tier]).multiplyScalar(1.7) }); let extra: Tentacles | null = null;
  const spark = (x: number, y: number, z: number, r: number) => { const m = new THREE.Mesh(new THREE.OctahedronGeometry(r, 0), light); m.position.set(x, y, z); g.add(m); };
  if (kind === 1) { sack ??= sculpt([egg('x', [0, 0.17, 0], [0.27, 0.18, 0.23], 0x3a2a1c, { m: 0.4 }), cap('x', [0, 0.28, 0], [0.03, 0.42, 0.02], 0.08, 0.05, 0x3a2a1c, { m: 0.4, k: 0.08 }), egg('x', [0.02, 0.36, 0.01], [0.075, 0.02, 0.07], 0x8a6a3a, { k: 0.006 }), cap('x', [0.2, 0.05, 0.12], [0.34, 0.03, 0.2], 0.05, 0.03, 0x6a5a40, { m: 0.4 })], 0.022, null, (x, y, z) => Math.sin(x * 30) * Math.cos(z * 26 + y * 20) * 0.006); g.add(new THREE.Mesh(sack, stone)); spark(0.02, 0.5, 0.01, 0.035); }
  else if (kind === 2) { idol ??= sculpt([egg('x', [0, 0.12, 0], [0.75, 0.2, 0.75], 0x20262a, { m: 0.5 }), cap('x', [0, 0.2, 0], [0.05, 2.1, 0], 0.3, 0.12, 0x20262a, { m: 0.5, k: 0.1 }), cap('x', [0.2, 0.3, 0.1], [0.42, 1.3, 0.2], 0.14, 0.03, 0x20262a, { m: 0.5, k: 0.1 }), cap('x', [-0.2, 0.3, -0.1], [-0.4, 1.0, -0.2], 0.14, 0.03, 0x20262a, { m: 0.5, k: 0.1 })], 0.05, null, (x, y, z) => Math.sin(x * 17 + y * 9) * Math.sin(z * 15 - y * 7) * 0.03); g.add(new THREE.Mesh(idol, stone)); for (const [y, r] of [[0.75, 0.07], [1.2, 0.055], [1.6, 0.045], [2.35, 0.1]]) spark(y > 2 ? 0.05 : 0.02, y, y > 2 ? 0 : 0.25 - y * 0.06, r); extra = new Tentacles(ring(7, 1, 1.4, 0.09, 0.6), 0xffffff, 1.1, 0.6); extra.set(1); g.add(extra.mesh); }
  else { const list = tier === 0 ? parts('old_military_crate', 0x8a7458, 'c0') : parts('treasure_chest', tier === 1 ? 0xffffff : 0x8a80a8, `c${tier}`); for (const p of list) { const m = new THREE.Mesh(p.geo, p.mat); m.scale.setScalar(tier === 0 ? 1.45 : tier === 1 ? 1.2 : 1.35); m.receiveShadow = true; g.add(m); } spark(0, tier === 0 ? 0.62 : 0.92, 0, tier === 2 ? 0.05 : 0.032); }
  return { mesh: g, light, extra };
}
