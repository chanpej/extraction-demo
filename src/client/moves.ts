import * as THREE from 'three';
import type { HeroId, MonsterId } from '../sim/config';

/** 手部姿势：位置、握持物朝向、指关节朝向。坐标以双眼为原点：x 右 y 上 z 前 */
export type Hand = [number, number, number, number, number, number, number, number, number];
export interface Pose { r: Hand; l: Hand; open: [number, number]; lunge: number; twist: number }
interface Key { t: number; r?: Hand; l?: Hand; lunge?: number; twist?: number }
const H = (...v: number[]) => v as unknown as Hand;
const REST: Record<HeroId, { r: Hand; l: Hand; open: [number, number] }> = {
  warden: { r: H(0.23, -0.19, 0.46, -0.16, 0.86, 0.48, 0, -0.5, 0.85), l: H(-0.25, -0.25, 0.38, 0.5, 0.4, 0.7, 0.3, -0.3, 0.8), open: [0, 0.35] },
  rivet: { r: H(0.31, -0.25, 0.4, -0.84, 0.36, 0.4, 0.2, -0.4, 0.8), l: H(0, 0, 0, 0, 0, 0, 0, 0, 0), open: [0, 0] },
  binder: { r: H(0.23, -0.19, 0.47, -1, 0.1, 0.25, 0.15, 0.85, 0.5), l: H(-0.2, -0.2, 0.45, -1, 0, 0.1, 0.25, 0.05, 0.95), open: [0.85, 0.7] },
  lantern: { r: H(0.23, -0.19, 0.47, -1, 0.15, 0.2, 0.1, 0.8, 0.55), l: H(-0.27, -0.07, 0.52, 1, 0, 0.1, 0, -0.3, 1), open: [0.8, 0] },
};
const SW: Record<'warden' | 'rivet', Key[][]> = {
  warden: [
    [{ t: 0, r: H(0.36, -0.08, 0.3, 0.75, 0.62, -0.15, -0.4, 0.5, 0.75), twist: 0.35 }, { t: 0.1, r: H(0.08, -0.15, 0.55, 0.12, 0.2, 1, -1, -0.1, 0.1), twist: -0.15, lunge: 0.1 }, { t: 0.17, r: H(-0.24, -0.24, 0.42, -0.95, -0.12, 0.3, -0.35, -0.2, -0.9), twist: -0.4 }, { t: 0.3, r: H(-0.22, -0.26, 0.38, -0.85, 0.1, 0.3, -0.35, -0.3, -0.8), twist: -0.3 }],
    [{ t: 0, r: H(-0.26, -0.08, 0.36, -0.8, 0.6, 0.05, 0.4, 0.5, 0.7), twist: -0.4 }, { t: 0.1, r: H(0.06, -0.15, 0.56, -0.08, 0.15, 1, 1, -0.1, 0.05), twist: 0.1, lunge: 0.1 }, { t: 0.17, r: H(0.36, -0.22, 0.4, 0.92, -0.15, 0.35, 0.35, -0.2, -0.9), twist: 0.4 }, { t: 0.3, r: H(0.32, -0.26, 0.38, 0.8, 0.2, 0.4, 0.3, -0.4, -0.7), twist: 0.25 }],
    [{ t: 0, r: H(0.28, -0.14, 0.12, -0.1, 0.12, 1, 0, -1, 0.1), twist: 0.5, lunge: -0.12 }, { t: 0.17, r: H(0.05, -0.13, 0.72, -0.03, 0.02, 1, 0, -1, 0), twist: -0.35, lunge: 0.3 }, { t: 0.27, r: H(0.05, -0.15, 0.7, -0.03, 0, 1, 0, -1, 0), twist: -0.35, lunge: 0.28 }, { t: 0.46, r: H(0.21, -0.21, 0.46, -0.2, 0.7, 0.65, 0, -0.6, 0.75) }],
  ],
  rivet: [
    [{ t: 0, r: H(0.34, -0.1, 0.18, 0.6, 0.78, -0.35, -0.3, 0.5, 0.75), twist: 0.6 }, { t: 0.16, r: H(0.36, -0.08, 0.2, 0.75, 0.6, -0.3, -0.4, 0.4, 0.7), twist: 0.7, lunge: -0.08 }, { t: 0.22, r: H(0.1, -0.24, 0.48, 0.1, 0.12, 1, -1, 0, 0.1), twist: 0, lunge: 0.16 }, { t: 0.3, r: H(-0.24, -0.3, 0.32, -0.95, -0.15, 0.3, -0.3, -0.2, -0.9), twist: -0.55 }, { t: 0.5, r: H(-0.2, -0.32, 0.3, -0.85, 0.15, 0.3, -0.3, -0.3, -0.7), twist: -0.4 }],
    [{ t: 0, r: H(-0.18, -0.12, 0.24, -0.7, 0.7, -0.2, 0.3, 0.5, 0.75), twist: -0.6 }, { t: 0.16, r: H(-0.2, -0.08, 0.24, -0.8, 0.58, -0.2, 0.4, 0.4, 0.7), twist: -0.7, lunge: -0.08 }, { t: 0.22, r: H(0.04, -0.24, 0.48, -0.1, 0.12, 1, 1, 0, 0.1), twist: 0, lunge: 0.16 }, { t: 0.3, r: H(0.32, -0.3, 0.3, 0.92, -0.15, 0.3, 0.3, -0.2, -0.9), twist: 0.55 }, { t: 0.5, r: H(0.3, -0.32, 0.3, 0.8, 0.2, 0.35, 0.3, -0.3, -0.7), twist: 0.4 }],
  ],
};
const BLOCK: Hand = H(0.24, -0.16, 0.42, -0.92, 0.34, 0.12, 0, 0.1, 1), GUARD_L: Hand = H(-0.2, -0.05, 0.46, -0.92, 0.34, 0.12, 0, 0.1, 1);
export type ActKind = 'swing' | 'cast' | 'punch' | 'hook' | 'skill' | 'claw' | 'none';
export interface Hold { block: boolean; charge: boolean; beam: boolean; wind: boolean; chant: boolean; stalk?: boolean; coil?: boolean; leap?: boolean; tired?: boolean; still?: boolean; low?: boolean }
export const FREE: Hold = { block: false, charge: false, beam: false, wind: false, chant: false };

const mixH = (a: Hand, b: Hand, k: number) => a.map((v, i) => v + (b[i] - v) * k) as Hand;
/** 某一时刻的目标姿势 */
export function pose(hero: HeroId, kind: ActKind, n: number, t: number, h: Hold): Pose {
  const q = REST[hero], p: Pose = { r: [...q.r] as Hand, l: [...q.l] as Hand, open: [...q.open], lunge: 0, twist: 0 };
  const ks = kind === 'swing' && (hero === 'warden' || hero === 'rivet') ? SW[hero][n % SW[hero].length] : null;
  if (ks && t < ks.at(-1)!.t) { { let i = 0; while (i < ks.length - 2 && ks[i + 1].t < t) i++; const a = ks[i], b = ks[i + 1], k = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))), e = k * k * (3 - 2 * k); p.r = mixH(a.r!, b.r!, e); p.twist = (a.twist ?? 0) + ((b.twist ?? 0) - (a.twist ?? 0)) * e; p.lunge = (a.lunge ?? 0) + ((b.lunge ?? 0) - (a.lunge ?? 0)) * e; } }
  else if (h.block) { p.r = [...BLOCK] as Hand; p.l = [...GUARD_L] as Hand; p.open = [0, 0.6]; }
  else if (h.charge) { p.r = H(0.36, -0.2, -0.02, 0.1, 0.9, -0.3, 0.1, 0.2, 1); p.twist = 0.6; }
  if (kind === 'punch' && t < 0.5) { p.r = H(0.06, -0.14, 0.72, -0.3, 0.95, 0, 0, 0, 1); p.twist = -0.4; p.lunge = 0.3; }
  if (kind === 'hook' && t < 0.7) { p.l = H(-0.12, -0.08, 0.6, 1, 0, 0, 0, 0.1, 1); p.open[1] = 0.6; }
  if (kind === 'cast' && t < 0.3) { const k = t < 0.05 ? t / 0.05 : 1 - (t - 0.05) / 0.25; p.r = mixH(p.r, H(0.1, -0.12, 0.64, -1, 0.1, 0.1, 0, 0.92, 0.35), k); }
  if (kind === 'skill' && t < 0.45) { const k = Math.sin(Math.min(1, t / 0.45) * Math.PI); if (hero === 'warden') { p.r = mixH(p.r, H(0.1, -0.12, 0.42, -0.85, 0.5, 0.2, 0, -0.6, 0.8), k); p.l = mixH(p.l, H(-0.16, -0.14, 0.44, 0.4, 0.5, 0.6, 0.3, 0.6, 0.6), k); } else if (hero === 'rivet') p.r = mixH(p.r, H(0.12, -0.3, 0.45, 0, 1, 0.1, 0, 0, 1), k); else { p.r = mixH(p.r, H(0.18, 0.02, 0.5, -1, 0, 0, 0, 1, 0.1), k); p.l = mixH(p.l, hero === 'lantern' ? H(-0.18, 0.08, 0.5, 1, 0, 0, 0, -0.3, 1) : p.l, k); } }
  if (h.beam) { p.l = H(-0.12, -0.02, 0.58, 1, 0, 0.1, 0, -0.1, 1); p.r = H(0.18, -0.16, 0.5, -1, 0.1, 0.2, -0.2, 0.7, 0.7); }
  if (h.chant) { p.r = H(0.17, -0.1, 0.5, -1, 0.15, 0.2, 0, 0.95, 0.2); }
  if (hero === 'rivet' && kind !== 'punch' && !h.charge) { const b = p.r; p.l = H(b[0] + b[3] * 0.3, b[1] + b[4] * 0.3, b[2] + b[5] * 0.3, b[3], b[4], b[5], b[6], b[7], b[8]); } // 双手握锤
  else if (hero === 'rivet') p.l = H(-0.24, -0.34, 0.34, -0.3, 0.8, 0.5, 0.2, -0.4, 0.8);
  return p;
}
/** 怪物手臂 */
export function beastPose(kind: MonsterId, act: ActKind, t: number, h: Hold, idle: number): Pose {
  const s = Math.sin(idle * 1.7) * 0.03, p: Pose = { r: H(0.26, -0.78 + s, 0.4, -0.5, 0.5, 0.4, -0.1, -0.75, 0.65), l: H(-0.26, -0.82 - s, 0.34, 0.5, 0.5, 0.4, 0.1, -0.75, 0.65), open: [0.55, 0.55], lunge: 0, twist: Math.sin(idle * 0.9) * 0.1 };
  if (kind === 'cult') { p.r = H(0.16, -0.36, 0.34, -1, 0.1, 0.2, -0.3, 0.7, 0.6); p.l = H(-0.16, -0.36, 0.34, 1, 0.1, 0.2, 0.3, 0.7, 0.6); if (h.wind) { p.r = H(0.3, 0.12 + s, 0.42, -1, 0.1, 0.2, 0.2, 0.95, 0.2); p.l = H(-0.3, 0.12 - s, 0.42, 1, 0.1, 0.2, -0.2, 0.95, 0.2); } if (act === 'cast' && t < 0.3) p.r = H(0.08, -0.08, 0.66, -1, 0, 0.1, 0, 0.7, 0.7); return p; }
  if (h.still) { p.r = H(0.06, -0.72, 0.1, -0.2, 0.9, 0.2, 0, -0.9, 0.3); p.l = H(-0.06, -0.78, 0.08, 0.2, 0.9, 0.2, 0, -0.9, 0.3); p.open = [0, 0]; p.twist = 0; return p; }
  if (h.stalk) { const w = Math.sin(idle * 3.1) * 0.09; p.r = H(0.32, -0.74 + w, 0.52, -0.6, 0.6, 0.2, -0.1, -0.45, 0.9); p.l = H(-0.32, -0.74 - w, 0.46, 0.6, 0.6, 0.2, 0.1, -0.45, 0.9); p.open = [0.95, 0.95]; }
  if (h.tired) { p.r = H(0.24, -0.92, 0.3, -0.3, 0.6, 0.5, 0, -0.95, 0.2); p.l = H(-0.22, -0.95, 0.28, 0.3, 0.6, 0.5, 0, -0.95, 0.2); p.lunge = 0.15; }
  if (h.coil) { p.r = H(0.42, -0.66, -0.3, -0.4, 0.5, 0.6, 0.3, -0.5, 0.7); p.l = H(-0.42, -0.66, -0.3, 0.4, 0.5, 0.6, -0.3, -0.5, 0.7); p.open = [1, 1]; p.lunge = 0.1; }
  else if (h.leap) { p.r = H(0.2, -0.1, 0.78, -0.8, 0.3, 0.1, 0, 0.25, 1); p.l = H(-0.2, -0.16, 0.78, 0.8, 0.3, 0.1, 0, 0.25, 1); p.open = [1, 1]; p.lunge = 0.35; }
  else if (h.wind) { p.r = H(0.52, -0.12, -0.12, -0.3, 0.7, 0.5, 0.7, 0.2, 0.6); p.l = H(-0.2, -0.5, 0.46, 0.7, 0.4, 0.2, 0.1, -0.2, 0.9); p.open = [1, 0.8]; p.twist = 0.75; p.lunge = -0.08; }
  if (act === 'claw' && t < 0.4) { const k = Math.min(1, t / 0.12); p.r = mixH(H(0.52, -0.1, 0.1, -0.3, 0.7, 0.5, 0.7, 0.2, 0.6), H(-0.34, -0.5, 0.56, -0.6, 0.6, 0.1, -0.8, -0.3, 0.4), k); p.twist = 0.75 - 1.4 * k; p.lunge = 0.32 * k; p.open = [1, 0.8]; }
  return p;
}
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), B = new THREE.Vector3(), K = new THREE.Vector3(), M = new THREE.Matrix4();
/** 把握持方向换算成世界坐标系里的手掌朝向，以及武器自身的旋转（+y 为刃的方向） */
export function gripFrame(h: Hand, left: boolean, R: THREE.Vector3, U: THREE.Vector3, F: THREE.Vector3) {
  B.set(0, 0, 0).addScaledVector(R, h[3]).addScaledVector(U, h[4]).addScaledVector(F, h[5]).normalize(); K.set(0, 0, 0).addScaledVector(R, h[6]).addScaledVector(U, h[7]).addScaledVector(F, h[8]); K.addScaledVector(B, -K.dot(B)).normalize(); X.crossVectors(K, B);
  const blade = new THREE.Quaternion().setFromRotationMatrix(M.makeBasis(X, B, Z.copy(K).negate())), back = X.clone().multiplyScalar(left ? -1 : 1); Y.copy(K).multiplyScalar(0.92).addScaledVector(B, -0.39).normalize(); const palm = new THREE.Quaternion().setFromRotationMatrix(M.makeBasis(back, Y, Z.crossVectors(back, Y).normalize())); return { blade, palm, back, k: K.clone(), b: B.clone() };
}
