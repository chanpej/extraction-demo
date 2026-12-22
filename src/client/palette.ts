import * as THREE from 'three';
import type { Mat } from '../sim/world';

/** 太阳方向和强度取自天空贴图本身；单位与三维引擎的物理光照一致 */
export const SUN_DIR = new THREE.Vector3(0.554, 0.742, 0.377).normalize(), SUN_E = [4.75, 4.45, 3.9] as const;
export const GI = { half: 160, w: 320, h: 15, cell: 1, max: 7 };
/** 玩法配色偏卡通，换成现实中漆面、混凝土会有的饱和度和明度（线性空间） */
export function realTint(hex: number, m: Mat): THREE.Color {
  const c = new THREE.Color(hex), h = { h: 0, s: 0, l: 0 }; c.getHSL(h, THREE.SRGBColorSpace);
  const [sat, lo, hi] = ({ container: [0.62, 0.3, 0.62], plaster: [0.4, 0.5, 0.8], concrete: [0.15, 0.5, 0.7], metal: [0.42, 0.4, 0.74], dark: [0.35, 0.2, 0.4], floor: [0.25, 0.44, 0.62], wood: [0.6, 0.3, 0.45], glass: [0.8, 0.2, 0.5], glow: [1, 0, 1] } as Record<Mat, number[]>)[m];
  return c.setHSL(h.h, Math.min(1, h.s) * sat, lo + (hi - lo) * h.l, THREE.SRGBColorSpace);
}
