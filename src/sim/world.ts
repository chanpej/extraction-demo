import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { Nav, type P2 } from './nav';

export const HALF = 60;
export type Mat = 'concrete' | 'plaster' | 'metal' | 'container' | 'wood' | 'dark' | 'floor' | 'glow' | 'glass';
/** 一个静态构件：碰撞由服务器和客户端共用，外观由客户端按材质生成 */
export interface Part { s: 'box' | 'cyl'; m: Mat; c: number; p: [number, number, number]; d: [number, number, number]; q: [number, number, number, number] }
export interface LootSpot { x: number; y: number; z: number; tier: number; ry: number }
export interface Pad { x: number; y: number; z: number; vx: number; vy: number; vz: number }
interface Opt { ry?: number; rx?: number; solid?: boolean; nav?: boolean }
type Side = 'n' | 's' | 'e' | 'w';
interface BuildingDef { x: number; z: number; base?: number; w: number; d: number; h: number; color: number; trim: number; glow: number; mat?: Mat; doors: [Side, number, number?][]; wins?: [Side, number, number, number, number][]; roof?: 'flat' | 'none'; parapet?: boolean; floor?: number }

const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0);

export class World {
  readonly physics = new RAPIER.World({ x: 0, y: 0, z: 0 });
  readonly nav = new Nav(HALF);
  readonly parts: Part[] = []; readonly loot: LootSpot[] = []; readonly pads: Pad[] = [];
  readonly trees: { x: number; z: number; s: number }[] = []; readonly lamps: { x: number; y: number; z: number; c: number; i: number; r: number }[] = [];
  readonly core = { x: 0, z: 0, h: 7 };
  readonly spawns: P2[] = [{ x: -54, z: -16 }, { x: 54, z: 16 }, { x: 16, z: -54 }, { x: -16, z: 54 }, { x: 54, z: -16 }, { x: -54, z: 16 }, { x: -16, z: -54 }, { x: 16, z: 54 }];
  readonly extracts: P2[] = [{ x: -51, z: -51 }, { x: 51, z: -51 }, { x: -51, z: 51 }, { x: 51, z: 51 }];
  readonly dropSites: P2[] = [{ x: 0, z: -42 }, { x: 0, z: 36 }, { x: -47, z: 4 }, { x: 30, z: 4 }, { x: -22, z: 4 }];
  readonly mechZones: { p: P2; r: number; kinds: string[] }[] = [
    { p: { x: 0, z: 6 }, r: 6, kinds: ['boss', 'guard', 'guard'] }, { p: { x: -34, z: -34 }, r: 8, kinds: ['heavy', 'guard'] }, { p: { x: -34, z: -15 }, r: 7, kinds: ['rusher'] },
    { p: { x: 34, z: -34 }, r: 8, kinds: ['guard', 'guard', 'sniper'] }, { p: { x: -31, z: 34 }, r: 9, kinds: ['rusher', 'guard'] }, { p: { x: 34, z: 34 }, r: 10, kinds: ['heavy', 'rusher'] },
    { p: { x: 0, z: -40 }, r: 8, kinds: ['sniper'] }, { p: { x: 0, z: 37 }, r: 7, kinds: ['guard'] }, { p: { x: 47, z: 0 }, r: 6, kinds: ['guard'] },
  ];

  constructor() { this.layout(); this.physics.step(); }

  // ---------- 构件 ----------
  private q(ry = 0, rx = 0) { return new THREE.Quaternion().setFromAxisAngle(UP, ry).multiply(new THREE.Quaternion().setFromAxisAngle(RIGHT, rx)); }
  /** x/z 是中心，y 是底面高度 */
  private box(m: Mat, c: number, x: number, y: number, z: number, w: number, h: number, d: number, o: Opt = {}) {
    const q = this.q(o.ry, o.rx), cy = y + h / 2;
    this.parts.push({ s: 'box', m, c, p: [x, cy, z], d: [w, h, d], q: [q.x, q.y, q.z, q.w] });
    if (o.solid === false) return;
    this.physics.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, cy, z).setRotation(q));
    if (o.nav !== false && !o.rx && y < 1.7 && y + h > 0.35) this.nav.blockRect(x, z, w / 2, d / 2, o.ry);
  }
  private cyl(m: Mat, c: number, x: number, y: number, z: number, r: number, h: number, o: Opt = {}) {
    this.parts.push({ s: 'cyl', m, c, p: [x, y + h / 2, z], d: [r, h, r], q: [0, 0, 0, 1] });
    if (o.solid === false) return;
    this.physics.createCollider(RAPIER.ColliderDesc.cylinder(h / 2, r).setTranslation(x, y + h / 2, z));
    if (o.nav !== false && y < 1.7 && y + h > 0.35) this.nav.blockCircle(x, z, r);
  }
  private deco(m: Mat, c: number, x: number, y: number, z: number, w: number, h: number, d: number, ry = 0) { this.box(m, c, x, y, z, w, h, d, { solid: false, ry }); }

  /** 从 (x0,z0,y0) 升到 (x1,z1,y1) 的坡道 */
  private ramp(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, w: number, m: Mat, c: number) {
    const dx = x1 - x0, dz = z1 - z0, run = Math.hypot(dx, dz), rise = y1 - y0, yaw = Math.atan2(dx, dz), a = Math.atan2(rise, run), len = Math.hypot(run, rise), t = 0.3;
    const up = UP.clone().applyQuaternion(this.q(yaw, -a)).multiplyScalar(-t / 2);
    this.box(m, c, (x0 + x1) / 2 + up.x, (y0 + y1) / 2 + up.y - t / 2, (z0 + z1) / 2 + up.z, w, t, len, { ry: yaw, rx: -a });
    this.nav.blockRect((x0 + x1) / 2, (z0 + z1) / 2, w / 2, run / 2, yaw);
  }

  private building(b: BuildingDef) {
    const T = 0.4, H = b.h, B = b.base ?? 0, m = b.mat ?? 'plaster', horiz = (s: Side) => s === 'n' || s === 's';
    for (const side of ['n', 's', 'e', 'w'] as Side[]) {
      const hz = horiz(side), len = hz ? b.w : b.d - T * 2, sg = side === 'n' || side === 'w' ? -1 : 1, fix = hz ? b.z + sg * (b.d / 2 - T / 2) : b.x + sg * (b.w / 2 - T / 2);
      const put = (mat: Mat, c: number, off: number, l: number, y: number, h: number, t = T, solid = true) => {
        if (l < 0.02 || h < 0.02) return;
        if (hz) this.box(mat, c, b.x + off, B + y, fix, l, h, t, { solid }); else this.box(mat, c, fix, B + y, b.z + off, t, h, l, { solid });
      };
      const holes = [...b.doors.filter(d => d[0] === side).map(d => ({ at: d[1], w: d[2] ?? 3.4, y0: 0, y1: 3.3, door: true })), ...(b.wins ?? []).filter(d => d[0] === side).map(d => ({ at: d[1], w: d[2], y0: d[3], y1: d[4], door: false }))].sort((p, q) => p.at - q.at);
      let cur = -len / 2;
      const seg = (to: number) => { const l = to - cur; put(m, b.color, (cur + to) / 2, l, 0, H); put('dark', b.trim, (cur + to) / 2, l, 0, 0.45, T + 0.08, false); };
      for (const o of holes) {
        seg(o.at - o.w / 2); put(m, b.color, o.at, o.w, 0, o.y0); put(m, b.color, o.at, o.w, o.y1, H - o.y1);
        if (o.door) {
          put('glow', b.glow, o.at, o.w, o.y1 - 0.02, 0.12, T + 0.1, false);
          for (const e of [-1, 1]) put('dark', b.trim, o.at + e * (o.w / 2 + 0.11), 0.22, 0, o.y1 + 0.2, T + 0.18, false);
        } else { put('dark', b.trim, o.at, o.w + 0.2, o.y0 - 0.12, 0.12, T + 0.16, false); put('dark', b.trim, o.at, o.w + 0.2, o.y1, 0.12, T + 0.16, false); }
        cur = o.at + o.w / 2;
      }
      seg(len / 2); put('dark', b.trim, 0, len + (hz ? 0.2 : 0.8), H - 0.3, 0.3, T + 0.2, false);
    }
    if (b.floor !== undefined) this.box('floor', b.floor, b.x, B + 0.005, b.z, b.w - T * 2, 0.03, b.d - T * 2, { solid: false });
    if (b.roof === 'none') return;
    this.box('concrete', 0x8d96a0, b.x, B + H, b.z, b.w + 0.3, 0.3, b.d + 0.3);
    this.lamps.push({ x: b.x, y: B + Math.min(H - 0.8, 4), z: b.z, c: 0xffe2b8, i: 30, r: Math.max(b.w, b.d) });
    this.deco('glow', 0xfff2d8, b.x, B + H - 0.06, b.z, b.w * 0.5, 0.06, 0.25);
    if (b.parapet) {
      const y = B + H + 0.3, h = 0.95, c = b.trim;
      for (const s of [-1, 1]) { this.box('dark', c, b.x, y, b.z + s * (b.d / 2), b.w + 0.3, h, 0.25); this.box('dark', c, b.x + s * (b.w / 2), y, b.z, 0.25, h, b.d - 0.25); }
    }
  }
  private crate(x: number, z: number, s = 1.3, ry = 0, y = 0, c = 0xc09058) { this.box('wood', c, x, y, z, s, s, s, { ry }); }
  private barrel(x: number, z: number, c = 0xd2553a) { this.cyl('metal', c, x, 0, z, 0.45, 1.25); }
  private container(x: number, z: number, ry: number, c: number, y = 0) { this.box('container', c, x, y, z, 6.4, 2.7, 2.5, { ry }); }
  private cover(x: number, z: number, len: number, ry = 0) { this.box('concrete', 0xb9bfc4, x, 0, z, len, 1.15, 0.7, { ry }); this.deco('glow', 0xffc23d, x, 0.55, z, len * 0.7, 0.1, 0.74, ry); }
  private lamp(x: number, z: number) { this.box('dark', 0x39434d, x, 0, z, 0.16, 5, 0.16, { solid: false }); this.deco('dark', 0x39434d, x, 4.95, z, 1.1, 0.12, 0.3); this.deco('glow', 0xffe9c0, x, 4.9, z, 0.9, 0.06, 0.2); }
  private tree(x: number, z: number, s = 1) { this.trees.push({ x, z, s }); this.physics.createCollider(RAPIER.ColliderDesc.cylinder(1.5, 0.28 * s).setTranslation(x, 1.5, z)); this.nav.blockCircle(x, z, 0.3 * s); }
  private chest(x: number, z: number, tier: number, y = 0, ry = 0) {
    this.loot.push({ x, y, z, tier, ry });
    this.physics.createCollider(RAPIER.ColliderDesc.cuboid(0.6, 0.4, 0.4).setTranslation(x, y + 0.4, z).setRotation(this.q(ry)));
    if (y < 1) this.nav.blockRect(x, z, 0.6, 0.4, ry, 0.4);
  }
  /** 弹跳板：把人抛向 (tx,tz) 方向的高处 */
  private pad(x: number, z: number, height: number, tx: number, tz: number, y = 0) {
    const vy = Math.sqrt(2 * 19 * (height + 1.4)), t = vy / 19 + Math.sqrt((2 * 1.4) / 19); // 上升到高出目标 1.4 米再落下
    this.pads.push({ x, y, z, vx: (tx - x) / t, vy, vz: (tz - z) / t });
    this.cyl('dark', 0x2b3742, x, y, z, 1.15, 0.06, { solid: false }); this.cyl('glow', 0x4fe3ff, x, y + 0.05, z, 0.85, 0.04, { solid: false });
  }

  // ---------- 地图 ----------
  private layout() {
    const S = HALF * 2;
    this.physics.createCollider(RAPIER.ColliderDesc.cuboid(HALF, 0.5, HALF).setTranslation(0, -0.5, 0));
    for (const s of [-1, 1]) {
      this.box('concrete', 0xa9b4bd, 0, 0, s * (HALF - 0.6), S, 7, 1.2); this.box('concrete', 0xa9b4bd, s * (HALF - 0.6), 0, 0, 1.2, 7, S - 2.4);
      this.deco('glow', 0x4fe3ff, 0, 5.4, s * (HALF - 1.2), S - 4, 0.14, 0.06); this.deco('glow', 0x4fe3ff, s * (HALF - 1.2), 5.4, 0, 0.06, 0.14, S - 4);
      for (let i = -5; i <= 5; i++) { this.deco('dark', 0x5a6772, i * 10.5, 0, s * (HALF - 1.35), 1, 7.4, 0.5); this.deco('dark', 0x5a6772, s * (HALF - 1.35), 0, i * 10.5, 0.5, 7.4, 1); }
    }

    // —— 中央反应堆：首领与最高级物资 ——
    this.building({ x: 0, z: 0, w: 32, d: 26, h: 8, color: 0xeef1f2, trim: 0x44525e, glow: 0xffa53d, floor: 0xb9c2c9, roof: 'none', doors: [['n', 0, 4.4], ['s', 0, 4.4], ['e', 0, 4.4], ['w', 0, 4.4]],
      wins: [['n', -9, 5, 4.9, 6.9], ['n', 9, 5, 4.9, 6.9], ['s', -9, 5, 4.9, 6.9], ['s', 9, 5, 4.9, 6.9], ['e', -8, 4, 4.9, 6.9], ['e', 8, 4, 4.9, 6.9], ['w', -8, 4, 4.9, 6.9], ['w', 8, 4, 4.9, 6.9]] });
    for (const s of [-1, 1]) { // 屋顶留出中庭天窗
      this.box('concrete', 0x8d96a0, 0, 8, s * 9.1, 32.3, 0.3, 8.1); this.box('concrete', 0x8d96a0, s * 10.6, 8, 0, 11.1, 0.3, 10.1);
      this.box('dark', 0x44525e, 0, 8.3, s * 13, 32.3, 0.9, 0.25); this.box('dark', 0x44525e, s * 16, 8.3, 0, 0.25, 0.9, 25.7);
      this.box('floor', 0xa8b2ba, 0, 3.75, s * 9.8, 31.2, 0.3, 5.4); this.deco('glow', 0xffa53d, 0, 3.8, s * 7.06, 31, 0.1, 0.06);
      this.ramp(s * 2, s * 5.7, s * 11.4, s * 5.7, 0, 4.05, 2.6, 'metal', 0x7f8c97); this.box('floor', 0xa8b2ba, s * 13.4, 3.75, s * 5.7, 4.2, 0.3, 2.9);
      for (const x of [-10, 10]) this.box('dark', 0x55636f, x, 0, s * 7.6, 0.7, 3.75, 0.7);
      this.lamps.push({ x: s * 9, y: 6.4, z: 0, c: 0xffd9a0, i: 60, r: 26 });
      this.box('metal', 0x5f7f9f, s * 9.5, 0, -s * 4.2, 3.4, 2.2, 1.6); this.crate(s * 13.4, -s * 3.4, 1.3, 0.3);
      this.box('metal', 0x6e7b86, s * 9, 8.3, s * 7, 3.6, 1.5, 2.2); this.box('metal', 0x6e7b86, -s * 10, 8.3, s * 4, 2.2, 1.2, 3);
      this.box('concrete', 0xb9bfc4, s * 5.4, 0, 0, 0.7, 1.15, 3.4);
    }
    this.cyl('dark', 0x3a4650, 0, 0, 0, 2.7, 0.5); this.cyl('metal', 0x8b98a3, 0, 0.5, 0, 1.9, 0.5); this.cyl('dark', 0x3a4650, 0, 1, 0, 1.1, 6, { nav: false });
    this.parts.pop(); // 晶体柱只要碰撞，外观由客户端单独绘制
    this.chest(-13.6, -11.4, 2); this.chest(13.6, 11.4, 2); this.chest(-13.6, 11.2, 1); this.chest(13.6, -11.2, 1); this.chest(0, -11.6, 2, 4.05); this.chest(0, 11.6, 2, 4.05); this.chest(-12, 9, 2, 8.3);
    this.pad(-20, -8, 8.3, -12, -8); this.pad(20, 8, 8.3, 12, 8);

    // —— 西北：货运仓库 ——
    this.building({ x: -35, z: -36, w: 26, d: 18, h: 6, color: 0xe0874e, trim: 0x5a3a2a, glow: 0x4fe3ff, floor: 0x9aa3a9, parapet: true, doors: [['s', -7, 4], ['s', 7, 4], ['e', 0, 3.6]], wins: [['n', -6, 5, 3.4, 4.8], ['n', 6, 5, 3.4, 4.8], ['w', 0, 5, 3.4, 4.8]] });
    for (const x of [-43, -37.5, -32]) { this.box('metal', 0x4d6d8c, x, 0, -38, 1.3, 3.2, 6.5); this.deco('wood', 0xc09058, x, 3.2, -39, 1.1, 0.9, 1.6); this.deco('wood', 0xb07f48, x, 3.2, -36.6, 1.1, 0.7, 1.2); }
    this.crate(-26, -42, 1.5, 0.2); this.crate(-27.8, -41.8, 1.2, 0.5); this.crate(-26.6, -42, 1, 0.1, 1.5); this.crate(-40.5, -30.5, 1.4, 0.4); this.barrel(-46, -29.5); this.barrel(-45, -29.4, 0x3f8c6a);
    this.chest(-46.4, -43.4, 1); this.chest(-40.3, -43.8, 0); this.chest(-24, -29, 1, 0, Math.PI / 2); this.chest(-34.8, -43.8, 0); this.chest(-44, -40, 2, 6.3);
    this.box('metal', 0x6e7b86, -30, 6.3, -37, 3, 1.4, 2); this.pad(-20.4, -41, 6.3, -27, -41);
    // 集装箱堆场
    this.container(-40, -17, 0.12, 0xc4452f); this.container(-31, -20, 1.45, 0x2f77ad); this.container(-26, -13, -0.25, 0x4f9a5b); this.container(-26.2, -13, 0.2, 0xe2a93b, 2.7); this.container(-38, -9, 1.7, 0xe2a93b);
    this.crate(-34.5, -13, 1.3, 0.6); this.barrel(-29, -16.6, 0xe2a93b); this.chest(-34.4, -10.6, 0, 0, 0.4); this.chest(-43.4, -13, 1, 0, 1.2);

    // —— 东北：研究所，带可上人的露台和顶层实验室 ——
    this.building({ x: 35, z: -35, w: 22, d: 22, h: 4.3, color: 0xc9e2ec, trim: 0x3d5a70, glow: 0xc77dff, floor: 0xdfe7ea, parapet: false, doors: [['s', -5], ['w', 5], ['e', -4]], wins: [['s', 4, 6, 1.15, 2.9], ['w', -4, 5, 1.15, 2.9], ['n', 0, 8, 1.15, 2.9], ['e', 5, 5, 1.15, 2.9]] });
    this.box('plaster', 0xe8eff2, 35, 0, -34, 0.3, 4.3, 8); this.box('plaster', 0xe8eff2, 40.5, 0, -30, 9, 4.3, 0.3, {}); this.box('plaster', 0xe8eff2, 28.5, 0, -38.5, 6, 4.3, 0.3);
    this.box('metal', 0x7fa3b8, 31, 0, -42.6, 3.4, 1.1, 1.2); this.box('metal', 0x7fa3b8, 39.5, 0, -37, 1.2, 1.1, 3.6); this.cyl('glass', 0xa070ff, 42.5, 0, -41.5, 0.9, 2.6); this.cyl('glass', 0xa070ff, 39.6, 0, -42, 0.9, 2.6);
    this.chest(44.6, -44.6, 1); this.chest(25.8, -44.4, 1); this.chest(44.4, -32, 0, 0, Math.PI / 2); this.chest(25.6, -36, 0, 0, Math.PI / 2);
    this.building({ x: 39.5, z: -40.5, w: 13, d: 11, h: 3.8, base: 4.6, color: 0xb7d3e0, trim: 0x3d5a70, glow: 0xc77dff, floor: 0xdfe7ea, doors: [['s', -2], ['w', 1]], wins: [['e', 0, 5, 1.15, 2.8], ['n', 0, 5, 1.15, 2.8]] }); this.chest(44, -44, 2, 4.6);
    this.pad(21, -28, 4.6, 27, -28); this.box('dark', 0x3d5a70, 24.1, 4.6, -35, 0.25, 0.95, 22); this.box('dark', 0x3d5a70, 35, 4.6, -24.1, 22, 0.95, 0.25);
    this.chest(28, -43, 2, 4.6); this.crate(30, -31, 1.3, 0.3, 4.6);

    // —— 西南：居民区 ——
    const house = (x: number, z: number, color: number, doors: BuildingDef['doors'], wins: BuildingDef['wins']) => this.building({ x, z, w: 11, d: 10, h: 4, color, trim: 0x4a4038, glow: 0x7dffb0, floor: 0xb08c62, parapet: true, doors, wins });
    house(-41, 26, 0xe7c27d, [['e', 0], ['s', -2.5]], [['n', 0, 3, 1.15, 2.7], ['s', 3, 2.4, 1.15, 2.7]]); house(-25, 25, 0xd98f86, [['w', 1.5], ['s', 2.5]], [['n', 0, 3, 1.15, 2.7], ['e', 0, 3, 1.15, 2.7]]);
    house(-40, 43, 0x9cc3a4, [['e', -1.5], ['n', 2]], [['n', -3, 2.4, 1.15, 2.7], ['w', 0, 3, 1.15, 2.7]]); house(-23, 42, 0xa9b8dc, [['w', 0], ['n', -2]], [['s', 0, 3, 1.15, 2.7], ['n', 3, 2.4, 1.15, 2.7]]);
    this.box('wood', 0x9a6f45, -43.6, 0, 24, 2.6, 0.85, 1.4); this.box('wood', 0x9a6f45, -22, 0, 22, 2.4, 1.9, 0.7); this.box('wood', 0x9a6f45, -42.5, 0, 46.4, 2.4, 0.85, 1.4); this.box('wood', 0x9a6f45, -20, 0, 44.4, 0.8, 1.9, 2.4);
    this.chest(-45.2, 29.6, 1); this.chest(-21, 28.6, 0); this.chest(-44.4, 40, 0, 0, Math.PI / 2); this.chest(-19, 38.8, 1); this.chest(-25, 25, 1, 4.3); this.chest(-40, 43, 1, 4.3);
    this.pad(-32.6, 20.4, 4.3, -27, 23); this.pad(-31, 48.5, 4.3, -37.5, 44.5); this.crate(-33, 34, 1.2, 0.4); this.crate(-31.6, 33.6, 1, 0.9); this.box('container', 0xc94f4f, -31.5, 0, 40, 3, 1.1, 1.2, { ry: 0.3 });

    // —— 东南：油罐区 ——
    for (const [x, z, c] of [[28, 27, 0xf0f2f3], [44, 28, 0xe9b04a], [34, 43, 0xf0f2f3]] as const) {
      this.cyl('metal', c, x, 0, z, 4.3, 6.6); this.cyl('dark', 0x4a5660, x, 6.6, z, 4.45, 0.3); this.cyl('dark', 0x4a5660, x, 0, z, 4.45, 0.4, { solid: false }); this.cyl('dark', 0xd2553a, x, 4.6, z, 4.34, 0.5, { solid: false });
    }
    this.box('metal', 0x8b98a3, 36, 3.4, 33.6, 21, 0.25, 2.4); this.ramp(46.5, 43, 46.5, 34.8, 0, 3.65, 2.4, 'metal', 0x8b98a3); for (const x of [28, 36, 44]) this.box('dark', 0x4a5660, x, 0, 33.6, 0.5, 3.4, 0.5);
    this.box('metal', 0xd2553a, 36, 0, 27.4, 7.6, 0.8, 0.8); this.box('metal', 0x5f7f9f, 24.6, 0, 37, 0.8, 0.8, 9);
    this.building({ x: 21, z: 47, w: 10, d: 8, h: 3.9, color: 0xc7ccd0, trim: 0x44525e, glow: 0xff5d5d, floor: 0x9aa3a9, parapet: true, doors: [['e', 0], ['n', -1.5]], wins: [['w', 0, 3, 1.15, 2.7]] });
    this.chest(17.4, 49.6, 1); this.chest(28.4, 33.6, 2, 3.65); this.chest(40.5, 47, 0, 0, 0.5); this.chest(50, 27, 0, 0, Math.PI / 2); this.chest(34, 36.6, 1); this.barrel(40, 38); this.barrel(41, 38.6, 0x3f8c6a); this.barrel(30, 49); this.crate(44, 50, 1.4, 0.5);

    // —— 北：停机坪；南：广场 ——
    this.cyl('concrete', 0x77828c, 0, 0, -42, 7.5, 0.2, { nav: false }); this.cover(-9, -36, 3.4, 0.5); this.cover(9, -36, 3.4, -0.5); this.cover(-9.5, -47, 3, -0.6); this.container(11.5, -46, 1.2, 0x4d7ea8); this.chest(-4, -52, 0); this.chest(14, -39, 0, 0, 1.2);
    this.cyl('concrete', 0xc9cdd0, 0, 0, 43, 3.6, 0.75); this.cyl('glass', 0x54c8e8, 0, 0.72, 43, 3.1, 0.08, { solid: false }); this.cyl('concrete', 0xc9cdd0, 0, 0.75, 43, 0.6, 2.2);
    this.cover(-8, 37, 3.2, 0.3); this.cover(8, 50, 3.2, 0.3); this.cover(8.5, 38, 3, -0.7); this.chest(0, 50.5, 0); this.chest(-9.5, 45, 0, 0, 1.1);
    // —— 东：废弃列车；西：检查站 ——
    this.building({ x: 45, z: -6, w: 4, d: 14, h: 3.7, color: 0x3f7fb5, trim: 0x2b3742, glow: 0xffc23d, mat: 'container', floor: 0x7f8a92, doors: [['w', -3, 3], ['w', 4, 3], ['e', 0, 3]], wins: [] });
    this.box('container', 0xc4452f, 45, 0.7, 9, 4, 3, 12); this.deco('dark', 0x2b3742, 45, 0, 9, 3, 0.8, 11.4); this.chest(45, -11.8, 1); this.cover(38, 3, 3.2, 1.3); this.cover(37, -10, 3, 1.7);
    this.building({ x: -46, z: -2, w: 7, d: 7, h: 3.6, color: 0xd9d2c0, trim: 0x44525e, glow: 0xffc23d, floor: 0x9aa3a9, parapet: true, doors: [['e', 0]], wins: [['n', 0, 3, 1.15, 2.6], ['s', 0, 3, 1.15, 2.6]] });
    this.chest(-47.8, -3.6, 0, 0, Math.PI / 2); this.cover(-38, 3, 3.2, 1.5); this.cover(-40, 13, 3.4, 0.2);

    // —— 中场掩体与绿化 ——
    this.container(-22, 13, 0.9, 0x2f77ad); this.container(23, -14, -0.7, 0xc4452f); this.container(24, 12, 0.3, 0x4f9a5b); this.cover(-9, -19, 3.4, 0.2); this.cover(9, -20, 3.4, -0.3); this.cover(9, 19, 3.4, 0.2); this.cover(-10, 20, 3.4, -0.2); this.cover(20.5, -2, 3, 1.57); this.cover(-20.5, 1.5, 3, 1.57);
    this.crate(17, -24, 1.4, 0.3); this.crate(18.4, -23.4, 1.1, 0.8); this.crate(-15, 24, 1.4, 0.7); this.chest(20, -20, 0, 0, 0.6); this.chest(-18, 17, 0, 0, 0.9); this.chest(28, 14.5, 0, 0, 0.3);
    for (const [x, z, s] of [[-9, 31, 1.2], [10, 30, 1], [-13, 48, 1.1], [13, 43, 1.25], [-12, -29, 1], [13, -30, 1.2], [-52, 34, 1.2], [-53, 24, 1], [-33, 53, 1.1], [52, -25, 1.1], [27, -53, 1.2], [47, -53, 1], [-52, -24, 1.2], [-25, -24, 0.9], [30, -14, 1], [31, 9, 1.1], [-29, 6, 1.2], [-14, -52, 1], [53, 37, 1], [36, 18, 1.1], [-33, 13, 1]] as const) this.tree(x, z, s);
    for (const [x, z] of [[-6, -26], [6, 26], [-26, 6.5], [26, -6.5], [-6, 33], [7, -33], [-32, 38.5], [38, 24], [-48, 11], [50, 14]] as const) this.lamp(x, z);
  }

  /** 站在哪里能伸手够到这个箱子 */
  approach(b: { x: number; y: number; z: number }): P2 | null {
    const top = new THREE.Vector3(b.x, b.y + 0.95, b.z);
    for (const r of [1.3, 1.7]) for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, p = { x: b.x + Math.cos(a) * r, z: b.z + Math.sin(a) * r }; if (this.nav.isFree(p.x, p.z) && this.sees(new THREE.Vector3(p.x, 1.4, p.z), top)) return p; }
    return null;
  }

  // ---------- 射线 ----------
  ray(o: THREE.Vector3, d: THREE.Vector3, max: number) {
    const h = this.physics.castRayAndGetNormal(new RAPIER.Ray(o, d), max, true, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC);
    return h ? { t: h.timeOfImpact, n: h.normal } : null;
  }
  private tmp = new THREE.Vector3();
  sees(a: THREE.Vector3, b: THREE.Vector3) { const d = this.tmp.subVectors(b, a), len = d.length(); return len < 0.01 || !this.ray(a, d.divideScalar(len), len); }
}
