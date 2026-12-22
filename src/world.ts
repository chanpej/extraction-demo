import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Nav, type P2 } from './nav';

export const HALF = 50;
export interface LootSpot { x: number; y: number; z: number; tier: number }

function panelTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.03})`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 3; g.strokeRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(0,0,0,.09)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 256); g.moveTo(0, 128); g.lineTo(256, 128); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export class World {
  readonly physics = new RAPIER.World({ x: 0, y: 0, z: 0 });
  readonly nav = new Nav(HALF);
  readonly loot: LootSpot[] = [];
  readonly spawns: P2[] = [{ x: -45, z: 0 }, { x: 45, z: 2 }, { x: -8, z: 45 }, { x: 8, z: -45 }];
  /** 联机出生点：前四个彼此最远，人多时再启用后面的 */
  readonly pvpSpawns: P2[] = [{ x: -45, z: 0 }, { x: 45, z: 2 }, { x: -8, z: 45 }, { x: 8, z: -45 }, { x: 24, z: 45 }, { x: -24, z: -45 }];
  readonly extracts: P2[] = [{ x: -44, z: -44 }, { x: 44, z: -44 }, { x: -44, z: 44 }, { x: 44, z: 44 }];
  readonly enemyZones: { p: P2; kinds: string[] }[] = [
    { p: { x: 0, z: 0 }, kinds: ['heavy', 'guard', 'guard'] },
    { p: { x: -30, z: -28 }, kinds: ['guard', 'rusher'] }, { p: { x: 30, z: -28 }, kinds: ['heavy', 'guard'] },
    { p: { x: -30, z: 28 }, kinds: ['guard', 'rusher'] }, { p: { x: 30, z: 28 }, kinds: ['guard', 'rusher'] },
    { p: { x: 0, z: -25 }, kinds: ['guard'] }, { p: { x: 0, z: 25 }, kinds: ['rusher'] },
  ];
  private solid: THREE.BufferGeometry[] = [];
  private glow: THREE.BufferGeometry[] = [];

  /** scene 传 null 时只建碰撞和寻路，供服务器使用 */
  constructor(readonly scene: THREE.Scene | null) {
    this.layout();
    if (scene) { this.lights(scene); this.build(scene); }
    this.physics.step();
  }
  private build(scene: THREE.Scene) {
    const mat = new THREE.MeshStandardMaterial({ map: panelTexture(), vertexColors: true, roughness: 0.82, metalness: 0.05 });
    const mesh = new THREE.Mesh(mergeGeometries(this.solid), mat);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh, new THREE.Mesh(mergeGeometries(this.glow), new THREE.MeshBasicMaterial({ vertexColors: true })));
  }

  private lights(scene: THREE.Scene) {
    scene.background = new THREE.Color(0x9fd0ee);
    scene.fog = new THREE.Fog(0x9fd0ee, 55, 150);
    scene.add(new THREE.HemisphereLight(0xd6efff, 0x8a7a66, 1.7));
    const sun = new THREE.DirectionalLight(0xfff0d0, 2.8);
    sun.position.set(38, 60, 24); sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
    Object.assign(sun.shadow.camera, { left: -72, right: 72, top: 72, bottom: -72, near: 1, far: 160 });
    scene.add(sun);
  }

  /** y 是底面高度 */
  private box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, rotX = 0, collide = true) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rotX), cy = y + h / 2;
    if (this.scene) this.solid.push(this.panel(w, h, d, color).applyQuaternion(q).translate(x, cy, z));
    if (!collide) return;
    this.physics.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, cy, z).setRotation(q));
    if (!rotX && y < 1.6 && y + h > 0.3) this.nav.block(x - w / 2, z - d / 2, x + w / 2, z + d / 2);
  }
  private panel(w: number, h: number, d: number, color: number) {
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < uv.count; i++) { const [a, b] = dims[i >> 2]; uv.setXY(i, (uv.getX(i) * a) / 3, (uv.getY(i) * b) / 3); }
    this.paint(g, color); return g;
  }
  private paint(g: THREE.BufferGeometry, color: number) {
    const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  }
  private strip(x: number, y: number, z: number, w: number, h: number, d: number, color: number) {
    if (!this.scene) return;
    const g = new THREE.BoxGeometry(w, h, d); this.paint(g, color); g.translate(x, y, z); this.glow.push(g);
  }

  private building(x: number, z: number, w: number, d: number, color: number, accent: number, doors: string) {
    const H = 4.4, T = 0.4, G = 3.2, L = 2.9;
    const wall = (side: string) => {
      const ns = side === 'n' || side === 's', len = ns ? w : d, sgn = side === 'n' || side === 'w' ? -1 : 1;
      const put = (off: number, l: number, y: number, h: number) => ns
        ? this.box(x + off, y, z + sgn * (d / 2 - T / 2), l, h, T, color)
        : this.box(x + sgn * (w / 2 - T / 2), y, z + off, T, h, l, color);
      if (!doors.includes(side)) { put(0, len, 0, H); return; }
      const seg = (len - G) / 2;
      put(-(G + seg) / 2, seg, 0, H); put((G + seg) / 2, seg, 0, H); put(0, G, L, H - L);
      const f = sgn * 0.05;
      if (ns) this.strip(x, L, z + sgn * (d / 2 - T / 2) + f, G, 0.12, T + 0.1, accent);
      else this.strip(x + sgn * (w / 2 - T / 2) + f, L, z, T + 0.1, 0.12, G, accent);
    };
    ['n', 's', 'e', 'w'].forEach(wall);
    this.box(x, H, z, w + 0.4, 0.3, d + 0.4, 0x5d6b78);
    this.strip(x, H - 0.05, z, w * 0.6, 0.08, 0.3, 0xffffff);
    if (!this.scene) return;
    const lamp = new THREE.PointLight(0xfff2dc, 40, 22, 1.8); lamp.position.set(x, 3.6, z); this.scene.add(lamp);
  }

  /** 沿 z 方向上升的坡道，末端接一块平台 */
  private ramp(x: number, z0: number, run: number, rise: number, dir: 1 | -1, color: number) {
    const a = Math.atan2(rise, run), len = Math.hypot(run, rise), t = 0.3, w = 3;
    const cy = rise / 2 - (Math.cos(a) * t) / 2, cz = z0 + (dir * run) / 2 + (dir * Math.sin(a) * t) / 2;
    this.box(x, cy - t / 2, cz, w, t, len, color, -dir * a);
    const z1 = z0 + dir * run;
    this.box(x, rise - t, z1 + dir * 1.5, w, t, 3, color);
    this.box(x, 0, z1 + dir * 2.7, w, rise - t, 0.5, color);
    this.nav.block(x - w / 2, Math.min(z0, z1 + dir * 3), x + w / 2, Math.max(z0, z1 + dir * 3));
  }
  private chest(x: number, z: number, tier: number, y = 0) { this.loot.push({ x, y, z, tier }); this.physics.createCollider(RAPIER.ColliderDesc.cuboid(0.6, 0.4, 0.4).setTranslation(x, y + 0.4, z)); if (y < 1) this.nav.block(x - 0.6, z - 0.4, x + 0.6, z + 0.4, 0.4); }

  private layout() {
    const S = HALF * 2;
    this.box(0, -1, 0, S, 1, S, 0xc2b69b);
    for (const s of [-1, 1]) {
      this.box(0, 0, s * (HALF - 0.5), S, 7, 1, 0x7d93a6); this.box(s * (HALF - 0.5), 0, 0, 1, 7, S, 0x7d93a6);
      this.strip(0, 5.5, s * (HALF - 1.02), S, 0.15, 0.05, 0x35d0ff); this.strip(s * (HALF - 1.02), 5.5, 0, 0.05, 0.15, S, 0x35d0ff);
    }
    // 路面
    this.box(0, 0.0, 0, 8, 0.02, S - 2, 0x8b939b, 0, false); this.box(0, 0.0, 0, S - 2, 0.03, 8, 0x8b939b, 0, false);

    // 中央能源站（高价值）
    this.building(0, 0, 24, 18, 0xe8ecef, 0xffb020, 'nse');
    this.ramp(-13.8, -8, 11, 4.7, 1, 0x4d7ea8);
    this.box(-4, 0, 0, 3, 2.2, 3, 0x4d7ea8); this.box(4, 0, 0, 3, 2.2, 3, 0x4d7ea8);
    this.box(0, 0, 3.6, 4, 1.1, 0.6, 0xd98a3a); this.box(-8, 0, -4, 0.5, 3, 6, 0xb9c4cc);
    this.strip(-4, 2.25, 0, 2, 0.1, 2, 0x35d0ff); this.strip(4, 2.25, 0, 2, 0.1, 2, 0x35d0ff);
    this.box(0, 4.7, -6, 5, 1.1, 0.5, 0xd98a3a); this.box(6, 4.7, 4, 0.5, 1.1, 5, 0xd98a3a); this.box(-5, 4.7, 5, 4, 1.4, 1.4, 0x4d7ea8);
    this.chest(-10.5, -7.5, 2); this.chest(10, 7.5, 2); this.chest(-10, 7.5, 1); this.chest(3, -4, 1, 4.7);

    // 四角建筑
    this.building(-30, -28, 18, 14, 0xd98a5a, 0x35d0ff, 'se');
    this.box(-33, 0, -29, 2, 2.4, 6, 0x6d7f4f); this.box(-26, 0, -31, 4, 1.3, 1.2, 0x9c7a4c);
    this.chest(-37, -33, 1); this.chest(-24, -33, 0); this.chest(-37, -23, 0);
    this.ramp(-40.8, -24, 9, 4.7, -1, 0x9c7a4c); this.box(-30, 4.7, -24, 6, 1.1, 0.5, 0x6d7f4f); this.chest(-27, -31, 1, 4.7);

    this.building(30, -28, 16, 18, 0x9fc4d6, 0xc77dff, 'sw');
    this.box(30, 0, -28, 0.5, 3, 7, 0xe8ecef); this.box(34, 0, -24, 4, 1.1, 1, 0xe8ecef);
    this.chest(36, -35, 1); this.chest(24, -35, 0); this.chest(36, -29, 1);

    this.building(-30, 28, 16, 16, 0x8fae7a, 0x5dffa0, 'ne');
    this.box(-33, 0, 28, 5, 1.2, 1.2, 0x9c7a4c); this.box(-27, 0, 32, 1.4, 2.4, 4, 0x9c7a4c);
    this.chest(-36, 34, 1); this.chest(-36, 22, 0); this.chest(-25, 34, 0);

    this.building(30, 28, 18, 14, 0xc97b84, 0xff5d73, 'nw');
    this.box(33, 0, 28, 1.4, 2.4, 5, 0x4d7ea8); this.box(26, 0, 31, 4, 1.2, 1.2, 0x4d7ea8);
    this.chest(37, 33, 1); this.chest(23, 33, 0); this.chest(37, 23, 0);

    // 户外掩体：[x, z, 宽, 高, 深, 颜色]
    const cover: [number, number, number, number, number, number][] = [
      [-20, -8, 6, 2.6, 2.4, 0xc4553d], [-20, 10, 2.4, 2.6, 6, 0x3f7fb0], [20, -10, 2.4, 2.6, 6, 0xc4553d], [21, 10, 6, 2.6, 2.4, 0x5b9a62],
      [-8, -24, 6, 2.6, 2.4, 0x3f7fb0], [9, -22, 2.4, 2.6, 6, 0xd9a43a], [-9, 23, 2.4, 2.6, 6, 0xd9a43a], [8, 26, 6, 2.6, 2.4, 0xc4553d],
      [-35, 4, 3, 1.2, 1, 0xa7adb3], [-37, -9, 1, 1.2, 4, 0xa7adb3], [35, -4, 3, 1.2, 1, 0xa7adb3], [37, 9, 1, 1.2, 4, 0xa7adb3],
      [-3, 36, 4, 1.2, 1, 0xa7adb3], [4, -36, 4, 1.2, 1, 0xa7adb3], [-15, 38, 2, 2, 2, 0x9c7a4c], [16, -38, 2, 2, 2, 0x9c7a4c],
      [16, 40, 3, 1.4, 1.4, 0x9c7a4c], [-16, -40, 3, 1.4, 1.4, 0x9c7a4c], [-41, 14, 2, 1.4, 2, 0x9c7a4c], [42, -14, 2, 1.4, 2, 0x9c7a4c],
      [-38, 41, 1, 1.3, 4, 0xa7adb3], [38, -42, 1, 1.3, 4, 0xa7adb3], [-37, -43, 1, 1.3, 4, 0xa7adb3], [38, 43, 1, 1.3, 4, 0xa7adb3],
    ];
    for (const [x, z, w, h, d, c] of cover) this.box(x, 0, z, w, h, d, c);
    this.box(-20, 2.6, -8, 4, 1.2, 2, 0xd9a43a);
    this.chest(-17, -11.5, 0); this.chest(18, 13, 0); this.chest(12, -24, 0); this.chest(-12, 26, 0);
  }

  /** 返回到静态场景的命中距离与法线；忽略玩家 */
  ray(o: THREE.Vector3, d: THREE.Vector3, max: number) {
    const h = this.physics.castRayAndGetNormal(new RAPIER.Ray(o, d), max, true, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC);
    return h ? { t: h.timeOfImpact, n: h.normal } : null;
  }
  private tmp = new THREE.Vector3();
  sees(a: THREE.Vector3, b: THREE.Vector3) {
    const d = this.tmp.subVectors(b, a), len = d.length();
    return len < 0.01 || !this.ray(a, d.divideScalar(len), len);
  }
}
