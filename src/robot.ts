import * as THREE from 'three';

export const BOX = new THREE.BoxGeometry(1, 1, 1);
const DISC = new THREE.CircleGeometry(0.55, 20);

/** 机兵和联机玩家共用的方块人模型，面朝 +z，脚底在原点 */
export function buildRobot(color: number, heavy = false) {
  const group = new THREE.Group(), aim = new THREE.Group(); aim.position.y = 1.2; group.add(aim);
  const skin = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.25 }), dark = new THREE.MeshStandardMaterial({ color: 0x2e3640, roughness: 0.6, metalness: 0.4 });
  const eye = new THREE.MeshBasicMaterial({ color: 0xff3a2a }), shade = new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.32, depthWrite: false });
  const add = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, to: THREE.Group = group) => {
    const o = new THREE.Mesh(BOX, m); o.scale.set(w, h, d); o.position.set(x, to === aim ? y - 1.2 : y, z); to.add(o); return o;
  };
  add(skin, heavy ? 0.9 : 0.66, 0.62, 0.42, 0, 1.12, 0); add(dark, 0.42, 0.22, 0.3, 0, 0.74, 0);
  add(dark, 0.34, 0.32, 0.34, 0, 1.62, 0); add(eye, 0.26, 0.07, 0.02, 0, 1.64, 0.18);
  add(skin, 0.22, 0.24, 0.3, -0.45, 1.33, 0); add(skin, 0.22, 0.24, 0.3, 0.45, 1.33, 0);
  add(dark, 0.13, 0.13, 0.5, 0.42, 1.08, 0.22, aim); add(dark, 0.13, 0.13, 0.4, -0.36, 1.06, 0.2, aim); add(dark, heavy ? 0.2 : 0.1, 0.14, 0.75, 0.3, 1.06, 0.6, aim);
  const legs = [add(skin, 0.2, 0.68, 0.22, -0.18, 0.34, 0), add(skin, 0.2, 0.68, 0.22, 0.18, 0.34, 0)];
  const shadow = new THREE.Mesh(DISC, shade); shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.05; group.add(shadow);
  return { group, aim, skin, legs, mats: [skin, dark, eye, shade] as THREE.Material[] };
}

/** 射线与人形的命中检测，头部优先；pos 是脚底位置 */
export function rayBody(pos: THREE.Vector3, s: number, o: THREE.Vector3, d: THREE.Vector3): { t: number; head: boolean } | null {
  const ray = new THREE.Ray(o, d), out = new THREE.Vector3();
  const head = ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(pos.x, pos.y + 1.63 * s, pos.z), 0.25 * s), out);
  if (head) return { t: head.distanceTo(o), head: true };
  const w = 0.45 * s, body = ray.intersectBox(new THREE.Box3(new THREE.Vector3(pos.x - w, pos.y, pos.z - w), new THREE.Vector3(pos.x + w, pos.y + 1.45 * s, pos.z + w)), out);
  return body ? { t: body.distanceTo(o), head: false } : null;
}
