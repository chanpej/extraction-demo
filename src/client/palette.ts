import * as THREE from 'three';
import type { Mat } from '../sim/world';

/** 月光从海上斜照过来；单位与三维引擎的物理光照一致 */
export const MOON_DIR = new THREE.Vector3(-0.42, 0.6, 0.68).normalize(), MOON_E = [0.19, 0.27, 0.4] as const;
export const GI = { half: 120, w: 240, h: 20, cell: 1, max: 8 };
/** 把玩法配色换成材质实际应有的饱和度和明度（线性空间） */
export function realTint(hex: number, m: Mat): THREE.Color {
  const c = new THREE.Color(hex), h = { h: 0, s: 0, l: 0 }; c.getHSL(h, THREE.SRGBColorSpace);
  const [sat, lo, hi] = ({ castle: [0.5, 0.42, 0.78], brick: [0.5, 0.42, 0.8], stone: [0.5, 0.42, 0.76], plaster: [0.6, 0.4, 0.76], slate: [0.7, 0.4, 0.72], wood: [0.6, 0.42, 0.74], plank: [0.6, 0.36, 0.74], tile: [0.4, 0.42, 0.74], metal: [0.8, 0.34, 0.76], tread: [0.6, 0.36, 0.7], pane: [1, 0, 0.6], glow: [1, 0, 1], rose: [1, 0, 1], clock: [1, 0, 1], lancet: [1, 0, 1] } as Record<Mat, number[]>)[m];
  return c.setHSL(h.h, Math.min(1, h.s) * sat, lo + (hi - lo) * h.l, THREE.SRGBColorSpace);
}
