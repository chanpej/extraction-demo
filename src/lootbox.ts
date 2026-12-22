import * as THREE from 'three';
import type { Player } from './player';

export const TIER = ['物资箱', '高级物资箱', '核心保险箱'], TIER_COLOR = [0x8fd3ff, 0xc77dff, 0xffb020];

export function boxMesh(tier: number, small: boolean) {
  const mesh = new THREE.Group(), light = new THREE.MeshBasicMaterial({ color: TIER_COLOR[tier] }), body = new THREE.MeshStandardMaterial({ color: small ? 0x3a424c : 0x4b5a68, roughness: 0.5, metalness: 0.4 });
  const [w, h, d] = small ? [0.6, 0.35, 0.4] : [1.2, 0.8, 0.8];
  const a = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), body), b = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, 0.08, d + 0.03), light);
  a.position.y = h / 2; b.position.y = h * 0.68; a.castShadow = !small; mesh.add(a, b);
  return { mesh, light, h };
}

/** 准星附近、伸手可及的箱子；pos 是箱体中心 */
export function aimedBox<T extends { pos: THREE.Vector3 }>(player: Player, boxes: T[]): T | null {
  const e = player.eye(), f = player.forward(); let best: T | null = null, bs = 0.45;
  for (const b of boxes) {
    const d = b.pos.clone().sub(e), len = d.length(); if (len > 2.9) continue;
    const s = d.dot(f) / len; if (s > bs) { bs = s; best = b; }
  }
  return best;
}
