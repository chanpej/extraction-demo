import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { Nav, type P2 } from './nav';

/** 全图边长 320 米；中央精炼厂边长 120 米 */
export const HALF = 160, CORE = 60;
export type Mat = 'concrete' | 'plaster' | 'metal' | 'container' | 'wood' | 'dark' | 'floor' | 'glow' | 'glass';
/** 一个静态构件：碰撞由服务器和客户端共用，外观由客户端按材质生成 */
export interface Part { s: 'box' | 'cyl'; m: Mat; c: number; p: [number, number, number]; d: [number, number, number]; q: [number, number, number, number]; k?: Prop }
/** 客户端会用扫描模型替换的构件；skip 表示已并入其他模型 */
export type Prop = 'crate' | 'barrel' | 'cover' | 'lamp' | 'ac' | 'shelf' | 'skip';
export interface LootSpot { x: number; y: number; z: number; tier: number; ry: number }
export interface Pad { x: number; y: number; z: number; vx: number; vy: number; vz: number }
interface Opt { k?: Prop; ry?: number; rx?: number; solid?: boolean; nav?: boolean }
type Side = 'n' | 's' | 'e' | 'w';
export interface Road { a: [number, number]; b: [number, number]; w: number }
export interface Rock { x: number; y: number; z: number; r: number; h: number; ry: number; seed: number; walk: boolean }
interface BuildingDef { x: number; z: number; base?: number; w: number; d: number; h: number; color: number; trim: number; glow: number; mat?: Mat; doors: [Side, number, number?, number?][]; wins?: [Side, number, number, number, number][]; roof?: 'flat' | 'none'; parapet?: boolean; floor?: number }

const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0);

/** 岩石与土丘的形状：客户端画面和服务器碰撞共用同一份网格 */
export function rockShape(o: Rock) {
  const seg = o.walk ? 28 : 18, ring = o.walk ? 9 : 8, pos: number[] = [], idx: number[] = [], s = o.seed * 0.001, wob = (a: number, k: number) => Math.sin(a * 2 + s) * 0.13 + Math.sin(a * 3 + s * 2.3 + k * 2) * 0.1 + Math.sin(a * 5 + s * 3.1 - k * 5) * 0.07 + Math.sin(a * 8 + s * 1.7 + k * 9) * 0.035;
  for (let j = 0; j <= ring; j++) {
    const k = j / ring, phi = (k * Math.PI) / 2; // 巨石：侧壁陡、顶部平的不规则多面体；土丘：平缓的圆坡
    for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2, n = wob(a, k), r = o.walk ? o.r * (1 - k) * (1 + n * 0.7) : o.r * Math.max(0, Math.cos(phi)) ** 0.42 * (1 + n * 1.15), up = o.walk ? 0.5 - Math.cos(k * Math.PI) * 0.5 : Math.sin(phi) ** 0.85 * (1 + n * 0.55 * (1 - k) + Math.sin(a + s * 4) * 0.13 * (1 - k * 0.4)); pos.push(o.x + Math.cos(a + o.ry) * r, o.y - 0.3 + (o.h + 0.3) * Math.max(0, up), o.z + Math.sin(a + o.ry) * r); }
  }
  for (let j = 0; j < ring; j++) for (let i = 0; i < seg; i++) { const a = j * seg + i, b = j * seg + ((i + 1) % seg), c = a + seg, d = b + seg; idx.push(a, c, b, b, c, d); }
  return { position: new Float32Array(pos), index: new Uint32Array(idx) };
}

export class World {
  readonly physics = new RAPIER.World({ x: 0, y: 0, z: 0 });
  readonly nav = new Nav(HALF);
  /** 碰撞体对应的构件，烘焙光照时用来取表面颜色 */
  readonly owner = new Map<number, Part>();
  readonly parts: Part[] = []; readonly loot: LootSpot[] = []; readonly pads: Pad[] = [];
  readonly trees: { x: number; z: number; s: number }[] = []; readonly lamps: { x: number; y: number; z: number; c: number; i: number; r: number }[] = [];
  readonly core = { x: 0, z: 0, h: 7 }; readonly roads: Road[] = []; readonly rocks: Rock[] = [];
  /** 据点名，显示在大地图上 */
  readonly places = [{ n: '精炼厂', x: 0, z: 0 }, { n: '机场', x: 0, z: -112 }, { n: '集装箱码头', x: 114, z: 0 }, { n: '小镇', x: 0, z: 112 }, { n: '采石场', x: -114, z: 0 }, { n: '发电站', x: -110, z: -110 }, { n: '雷达站', x: 110, z: -110 }, { n: '农场', x: 110, z: 110 }, { n: '军营', x: -110, z: 110 }];
  readonly spawns: P2[] = [{ x: -30, z: -150 }, { x: 30, z: -150 }, { x: 120, z: -148 }, { x: 150, z: -90 }, { x: 150, z: 0 }, { x: 150, z: 110 }, { x: 110, z: 150 }, { x: 0, z: 150 }, { x: -110, z: 150 }, { x: -150, z: 110 }, { x: -150, z: 20 }, { x: -150, z: -110 }];
  readonly extracts: P2[] = [{ x: -75, z: -146 }, { x: 146, z: 62 }, { x: -62, z: 146 }, { x: 75, z: -146 }, { x: 62, z: 146 }, { x: -146, z: -55 }];
  readonly dropSites: P2[] = [{ x: 0, z: -42 }, { x: 0, z: 36 }, { x: -47, z: 4 }, { x: 30, z: 4 }, { x: 0, z: -86 }, { x: 86, z: 14 }, { x: 0, z: 88 }, { x: -86, z: -14 }, { x: 84, z: -84 }, { x: -84, z: 84 }];
  readonly mechZones: { p: P2; r: number; kinds: string[] }[] = [
    { p: { x: 0, z: 6 }, r: 6, kinds: ['boss', 'guard', 'guard'] }, { p: { x: -34, z: -34 }, r: 8, kinds: ['heavy', 'guard'] }, { p: { x: -34, z: -15 }, r: 7, kinds: ['rusher'] },
    { p: { x: 34, z: -34 }, r: 8, kinds: ['guard', 'guard', 'sniper'] }, { p: { x: -31, z: 34 }, r: 9, kinds: ['rusher', 'guard'] }, { p: { x: 34, z: 34 }, r: 10, kinds: ['heavy', 'rusher'] },
    { p: { x: 0, z: -40 }, r: 8, kinds: ['sniper'] }, { p: { x: 0, z: 37 }, r: 7, kinds: ['guard'] }, { p: { x: 47, z: 0 }, r: 6, kinds: ['guard'] },
    { p: { x: -32, z: -114 }, r: 9, kinds: ['heavy', 'guard', 'guard'] }, { p: { x: 32, z: -114 }, r: 9, kinds: ['guard', 'rusher', 'sniper'] }, { p: { x: 104, z: -8 }, r: 9, kinds: ['rusher', 'rusher', 'guard'] }, { p: { x: 128, z: 8 }, r: 9, kinds: ['heavy', 'guard'] },
    { p: { x: -28, z: 112 }, r: 12, kinds: ['guard', 'rusher', 'guard'] }, { p: { x: 28, z: 112 }, r: 12, kinds: ['guard', 'sniper'] }, { p: { x: -112, z: 0 }, r: 12, kinds: ['heavy', 'rusher', 'guard'] }, { p: { x: -110, z: -92 }, r: 9, kinds: ['heavy', 'guard', 'sniper'] },
    { p: { x: 110, z: -96 }, r: 9, kinds: ['sniper', 'guard', 'guard'] }, { p: { x: 108, z: 98 }, r: 9, kinds: ['rusher', 'guard'] }, { p: { x: -110, z: 108 }, r: 10, kinds: ['heavy', 'guard', 'guard', 'rusher'] },
  ];

  constructor() { this.network(); this.layout(); this.districts(); this.physics.step(); this.wilderness(); this.physics.step(); }

  // ---------- 构件 ----------
  private q(ry = 0, rx = 0) { return new THREE.Quaternion().setFromAxisAngle(UP, ry).multiply(new THREE.Quaternion().setFromAxisAngle(RIGHT, rx)); }
  /** x/z 是中心，y 是底面高度 */
  private box(m: Mat, c: number, x: number, y: number, z: number, w: number, h: number, d: number, o: Opt = {}) {
    const q = this.q(o.ry, o.rx), cy = y + h / 2;
    this.parts.push({ s: 'box', m, c, p: [x, cy, z], d: [w, h, d], q: [q.x, q.y, q.z, q.w], k: o.k });
    if (o.solid === false) return;
    const col = this.physics.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, cy, z).setRotation(q)); this.owner.set(col.handle, this.parts.at(-1)!);
    if (o.nav !== false && !o.rx && y < 1.7 && y + h > 0.35) this.nav.blockRect(x, z, w / 2, d / 2, o.ry);
  }
  private cyl(m: Mat, c: number, x: number, y: number, z: number, r: number, h: number, o: Opt = {}) {
    this.parts.push({ s: 'cyl', m, c, p: [x, y + h / 2, z], d: [r, h, r], q: [0, 0, 0, 1], k: o.k });
    if (o.solid === false) return;
    const col = this.physics.createCollider(RAPIER.ColliderDesc.cylinder(h / 2, r).setTranslation(x, y + h / 2, z)); this.owner.set(col.handle, this.parts.at(-1)!);
    if (o.nav !== false && y < 1.7 && y + h > 0.35) this.nav.blockCircle(x, z, r);
  }
  private deco(m: Mat, c: number, x: number, y: number, z: number, w: number, h: number, d: number, ry = 0, k?: Prop) { this.box(m, c, x, y, z, w, h, d, { solid: false, ry, k }); }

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
      const holes = [...b.doors.filter(d => d[0] === side).map(d => ({ at: d[1], w: d[2] ?? 3.4, y0: 0, y1: d[3] ?? 3.3, door: true })), ...(b.wins ?? []).filter(d => d[0] === side).map(d => ({ at: d[1], w: d[2], y0: d[3], y1: d[4], door: false }))].sort((p, q) => p.at - q.at);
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
  private crate(x: number, z: number, s = 1.3, ry = 0, y = 0, c = 0xc09058) { this.box('wood', c, x, y, z, s, s, s, { ry, k: 'crate' }); }
  private barrel(x: number, z: number, c = 0xd2553a) { this.cyl('metal', c, x, 0, z, 0.45, 1.25, { k: 'barrel' }); }
  private container(x: number, z: number, ry: number, c: number, y = 0) { this.box('container', c, x, y, z, 6.4, 2.7, 2.5, { ry }); }
  private cover(x: number, z: number, len: number, ry = 0) { this.box('concrete', 0xb9bfc4, x, 0, z, len, 1.15, 0.7, { ry, k: 'cover' }); }
  private lamp(x: number, z: number) { this.box('dark', 0x39434d, x, 0, z, 0.16, 5, 0.16, { solid: false, k: 'lamp' }); }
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
    const S = CORE * 2;
    this.physics.createCollider(RAPIER.ColliderDesc.cuboid(HALF, 0.5, HALF).setTranslation(0, -0.5, 0));
    for (const s of [-1, 1]) { // 厂区围墙：四面大门，另有几处坍塌的豁口
      for (const [a, b] of [[-59.4, -40], [-33, -9], [9, 30], [37, 59.4]]) { const l = b - a, c = (a + b) / 2; this.box('concrete', 0xa9b4bd, c, 0, s * (CORE - 0.6), l, 4.6, 0.6); this.box('concrete', 0xa9b4bd, s * (CORE - 0.6), 0, c, 0.6, 4.6, l - 0.6); for (const e of [a, b]) { this.box('dark', 0x5a6772, e, 0, s * (CORE - 0.6), 0.9, 5, 0.9); this.box('dark', 0x5a6772, s * (CORE - 0.6), 0, e, 0.9, 5, 0.9); } }
    }
    for (const s of [-1, 1]) { this.box('concrete', 0x9aa3a9, 0, 0, s * (HALF - 0.6), HALF * 2, 6, 1.2); this.box('concrete', 0x9aa3a9, s * (HALF - 0.6), 0, 0, 1.2, 6, HALF * 2 - 2.4); }
    void S;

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
      this.box('metal', 0x6e7b86, s * 9, 8.3, s * 7, 3.6, 1.5, 2.2, { k: 'ac' }); this.box('metal', 0x6e7b86, -s * 10, 8.3, s * 4, 2.2, 1.2, 3, { k: 'ac' });
      this.box('concrete', 0xb9bfc4, s * 5.4, 0, 0, 0.7, 1.15, 3.4);
    }
    this.cyl('dark', 0x3a4650, 0, 0, 0, 2.7, 0.5); this.cyl('metal', 0x8b98a3, 0, 0.5, 0, 1.9, 0.5); this.cyl('dark', 0x3a4650, 0, 1, 0, 1.1, 6, { nav: false });
    this.parts.pop(); // 晶体柱只要碰撞，外观由客户端单独绘制
    this.chest(-13.6, -11.4, 2); this.chest(13.6, 11.4, 2); this.chest(-13.6, 11.2, 1); this.chest(13.6, -11.2, 1); this.chest(0, -11.6, 2, 4.05); this.chest(0, 11.6, 2, 4.05); this.chest(-12, 9, 2, 8.3);
    this.pad(-20, -8, 8.3, -12, -8); this.pad(20, 8, 8.3, 12, 8);

    // —— 西北：货运仓库 ——
    this.building({ x: -35, z: -36, w: 26, d: 18, h: 6, color: 0xe0874e, trim: 0x5a3a2a, glow: 0x4fe3ff, floor: 0x9aa3a9, parapet: true, doors: [['s', -7, 4], ['s', 7, 4], ['e', 0, 3.6]], wins: [['n', -6, 5, 3.4, 4.8], ['n', 6, 5, 3.4, 4.8], ['w', 0, 5, 3.4, 4.8]] });
    for (const x of [-43, -37.5, -32]) { this.box('metal', 0x4d6d8c, x, 0, -38, 1.3, 3.2, 6.5, { k: 'shelf' }); }
    this.crate(-26, -42, 1.5, 0.2); this.crate(-27.8, -41.8, 1.2, 0.5); this.crate(-26.6, -42, 1, 0.1, 1.5); this.crate(-40.5, -30.5, 1.4, 0.4); this.barrel(-46, -29.5); this.barrel(-45, -29.4, 0x3f8c6a);
    this.chest(-46.4, -43.4, 1); this.chest(-40.3, -43.8, 0); this.chest(-24, -29, 1, 0, Math.PI / 2); this.chest(-34.8, -43.8, 0); this.chest(-44, -40, 2, 6.3);
    this.box('metal', 0x6e7b86, -30, 6.3, -37, 3, 1.4, 2, { k: 'ac' }); this.pad(-20.4, -41, 6.3, -27, -41);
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

  // ---------- 公路网 ----------
  private network() {
    const r = (ax: number, az: number, bx: number, bz: number, w: number) => this.roads.push({ a: [ax, az], b: [bx, bz], w });
    r(-156, 0, 156, 0, 7); r(0, -156, 0, 156, 7); for (const s of [-1, 1]) { r(-80, s * 80, 80, s * 80, 6); r(s * 80, -80, s * 80, 80, 6); for (const q of [-1, 1]) r(s * 80, q * 80, s * 104, q * 104, 5); }
    r(-19, -48, -19, 48, 4.5); r(19.5, -56, 19.5, 40, 4.5); r(-51, -51, -51, 51, 4.5); r(51.5, -51, 51.5, 51, 4.5); r(-51, -53, 51, -53, 4.5); r(-51, 54, 51, 54, 4.5);
    r(-72, -132, 72, -132, 16); r(-62, 112, 62, 112, 6); r(104, 104, 140, 104, 4.5); r(-104, 104, -140, 104, 4.5); r(104, -104, 140, -104, 4.5); r(-104, -104, -140, -104, 4.5);
  }
  /** 到最近公路边缘的距离，负数表示在路面上 */
  offRoad(x: number, z: number) { let m = Infinity; for (const { a, b, w } of this.roads) { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz))); m = Math.min(m, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) - w / 2); } return m; }

  // ---------- 外围据点 ----------
  private districts() {
    const hut = (x: number, z: number, color: number, door: Side, tier: number, w = 6.5, d = 5.5) => { this.building({ x, z, w, d, h: 3.4, color, trim: 0x4a4038, glow: 0xffc23d, floor: 0x9aa3a9, doors: [[door, 0, 2.6]], wins: [[door === 'n' || door === 's' ? 'e' : 'n', 0, 2, 1.15, 2.4]] }); this.chest(x + (door === 'w' ? 1 : -1) * (w / 2 - 1.3), z + (door === 'n' ? 1 : -1) * (d / 2 - 1.1), tier); };
    const home = (x: number, z: number, color: number, face: 'n' | 's', tier: number, back: Side) => { this.building({ x, z, w: 11, d: 10, h: 4, color, trim: 0x4a4038, glow: 0x7dffb0, floor: 0xb08c62, parapet: true, doors: [[face, -2.5], [back, 1, 2.6]], wins: [[face, 3, 2.6, 1.15, 2.7], [face === 'n' ? 's' : 'n', 0, 3, 1.15, 2.7]] }); this.box('wood', 0x9a6f45, x - 3.6, 0, z + (face === 'n' ? 3.4 : -3.4), 2.4, 0.85, 1.4); this.chest(x + 3.9, z + (face === 'n' ? 3.6 : -3.6), tier); };

    // —— 北：机场 ——
    for (const [x, c] of [[-32, 0xb9c4cc], [32, 0xc9b896]] as const) {
      this.building({ x, z: -104, w: 34, d: 24, h: 9, color: c, trim: 0x44525e, glow: 0x4fe3ff, floor: 0x9aa3a9, doors: [['n', 0, 18, 6.8], ['s', 11, 3.4], [x < 0 ? 'e' : 'w', 6, 3.4]], wins: [['s', -8, 7, 5, 7], ['s', 1, 7, 5, 7], [x < 0 ? 'w' : 'e', 0, 8, 5, 7]] });
      this.box('metal', 0x7f8c97, x - 12, 0, -99, 4, 1.1, 7); this.box('container', 0x2f77ad, x + 11, 0, -106, 2.5, 2.7, 6.4); this.crate(x - 5, -96, 1.5, 0.3); this.crate(x - 3.4, -95.6, 1.2, 0.8); this.barrel(x + 4, -94.5); this.barrel(x + 5, -94.8, 0x3f8c6a); this.box('metal', 0x5f7f9f, x + 2, 0, -108, 7, 1.3, 2.2);
      this.chest(x - 15.4, -94, 1); this.chest(x + 15, -94, 1); this.chest(x - 12, -114, 0); this.chest(x + 3, -108, 2, 1.3);
    }
    this.building({ x: 0, z: -98, w: 9, d: 9, h: 4.2, color: 0xe3e6e8, trim: 0x44525e, glow: 0xff5d5d, floor: 0x9aa3a9, doors: [['n', 0, 2.8], ['s', 0, 2.8]] }); this.box('plaster', 0xe3e6e8, 0, 4.5, -98, 5, 8, 5); this.box('concrete', 0x8d96a0, 0, 12.5, -98, 9, 0.4, 9); this.box('glass', 0x7fc8e8, 0, 12.9, -98, 7.6, 2.4, 7.6); this.box('dark', 0x44525e, 0, 15.3, -98, 8.6, 0.4, 8.6); this.chest(3, -94.8, 1);
    for (const [x, z, a] of [[-12, -120, 0.2], [13, -121, -0.3], [-50, -121, 0], [52, -120, 0.1], [0, -139, 0], [-28, -141, 0.4], [30, -140, -0.2]] as const) this.cover(x, z, 3.4, a); this.container(-60, -110, 0.3, 0xc4452f); this.container(59, -114, 1.2, 0x4f9a5b);

    // —— 东：集装箱码头 ——
    const col = [0xc4452f, 0x2f77ad, 0x4f9a5b, 0xe2a93b, 0x8a8f94], pick = (i: number) => col[(i * 7 + 3) % 5]; let n = 0;
    for (const z of [-34, -22, -11, 11, 22, 34]) for (const x of [96, 105, 116, 125, 136]) { n++; if (x === 116 && z === 11) { this.container(x, z, 0, 0x2f77ad); this.container(x, z, 0, 0xc4452f, 2.7); continue; } if (n % 7 === 3) continue; const turn = n % 5 === 1 ? Math.PI / 2 : 0; this.container(x, z, turn, pick(n)); if (n % 3) this.container(x + (n % 2 ? 0.4 : -0.3), z, turn, pick(n + 2), 2.7); if (n % 3 && n % 4 === 0) this.container(x, z, turn, pick(n + 1), 5.4); }
    for (const z of [-28, 28]) { for (const x of [92, 141]) this.box('metal', 0xe2a93b, x, 0, z, 1.2, 14, 1.2); this.box('metal', 0xe2a93b, 116.5, 14, z, 54, 1.6, 1.6); this.box('metal', 0x44525e, z > 0 ? 108 : 124, 12.4, z, 3.4, 1.6, 3); }
    this.building({ x: 104, z: -52, w: 22, d: 14, h: 6, color: 0x7f97a6, trim: 0x2b3742, glow: 0x4fe3ff, floor: 0x9aa3a9, mat: 'container', doors: [['s', -4, 5, 4.4], ['w', 0]], wins: [['n', 0, 8, 3, 4.6]] }); this.box('metal', 0x4d6d8c, 108, 0, -53, 1.3, 3.2, 6.5, { k: 'shelf' }); this.chest(113, -57, 1); this.chest(95.5, -56.6, 1); this.crate(100, -57, 1.4, 0.2); hut(132, 47, 0x7f97a6, 'w', 1, 9, 7);
    for (const [x, z, t, a] of [[100.5, -16.5, 0, 0.3], [121, -28, 1, 1.4], [130.5, 0, 1, 0], [110.5, 28, 0, 0.7], [140, 22, 1, 1.5], [96, 5, 0, 0]] as const) this.chest(x, z, t, 0, a); this.chest(116, 11, 2, 5.4); this.pad(110.5, 11, 5.4, 115, 11);

    // —— 南：小镇 ——
    const paint = [0xe7c27d, 0xd98f86, 0x9cc3a4, 0xa9b8dc, 0xd9d2c0, 0xc97b84];
    [-46, -30, -14, 14, 30, 46].forEach((x, i) => { home(x, 101, paint[i], 's', i % 3 === 0 ? 1 : 0, i % 2 ? 'w' : 'e'); if (i !== 2) home(x, 123, paint[(i + 3) % 6], 'n', i % 3 === 1 ? 1 : 0, i % 2 ? 'e' : 'w'); });
    this.building({ x: -14, z: 125, w: 13, d: 14, h: 7, color: 0xe3ded2, trim: 0x4a4038, glow: 0xffc23d, floor: 0xb08c62, doors: [['n', 0, 3.4], ['e', 3, 2.6]], wins: [['n', -4, 2, 4, 6], ['n', 4, 2, 4, 6], ['w', 0, 5, 1.15, 3]] }); this.chest(-18.8, 130, 2); this.chest(-9.4, 129.6, 1); for (let i = 0; i < 3; i++) this.box('wood', 0x9a6f45, -15.5, 0, 121.5 + i * 2.6, 5, 0.8, 0.7);
    for (const [x, z, a] of [[-38, 110, 1.57], [22, 114, 1.4], [-6, 106, 0], [54, 112, 1.57], [6, 118, 0.1]] as const) this.cover(x, z, 3.2, a); this.pad(-22, 105, 4.3, -27.5, 101); this.pad(38, 119, 4.3, 43, 123); this.chest(-30, 101, 1, 4.3); this.chest(46, 123, 1, 4.3);

    // —— 西：采石场 ——
    this.building({ x: -118, z: -30, w: 24, d: 14, h: 6.5, color: 0xa8957a, trim: 0x4a4038, glow: 0xffc23d, floor: 0x9aa3a9, mat: 'container', doors: [['s', 0, 8, 5], ['e', 3]], wins: [['n', 0, 9, 3.4, 5]] }); this.chest(-128, -35, 1); this.chest(-108.4, -35.4, 0); this.box('metal', 0xe2a93b, -122, 0, -31, 5, 2.4, 2.6); this.crate(-113, -33.5, 1.4, 0.4);
    for (const [x, z] of [[-128, 14], [-118, 17], [-108, 14]]) { this.cyl('metal', 0xb9bdb8, x, 0, z, 3.6, 11); this.cyl('dark', 0x4a5660, x, 11, z, 3.75, 0.4); } this.box('metal', 0x8b98a3, -118, 8.4, 9.6, 26, 0.25, 1.8); this.ramp(-104.5, 34, -104.5, 21, 0, 4.2, 2.4, 'metal', 0x8b98a3); this.box('metal', 0x8b98a3, -104.5, 3.95, 18.8, 3, 0.25, 4.4); this.chest(-104.5, 18, 2, 4.2); this.pad(-100, 20, 4.4, -104, 20);
    hut(-96, 38, 0xc9b896, 's', 1); hut(-138, 40, 0xc9b896, 'e', 0); this.container(-98, -18, 0.6, 0xe2a93b); this.container(-134, -10, 1.3, 0x8a8f94); this.chest(-130, 4, 0, 0, 0.5); this.chest(-113, 24, 1, 0, 0.2); this.cover(-104, -8, 3.4, 0.9); this.cover(-122, 4, 3.4, -0.3);

    // —— 西北：发电站 ——
    for (const [x, z] of [[-134, -128], [-112, -132]]) { this.cyl('concrete', 0xc4c6c5, x, 0, z, 8.6, 26); this.cyl('concrete', 0xa85a4a, x, 21, z, 8.68, 1.6, { solid: false }); }
    this.building({ x: -112, z: -98, w: 30, d: 16, h: 8, color: 0xc3ccd2, trim: 0x44525e, glow: 0x4fe3ff, floor: 0x9aa3a9, doors: [['s', 8, 4], ['e', 0], ['w', -3], ['n', -6, 4]], wins: [['s', -6, 9, 4.8, 6.8], ['n', 5, 9, 4.8, 6.8]] }); for (const x of [-120, -110]) { this.cyl('metal', 0x5f8fae, x, 0, -98, 2, 2.6); this.box('metal', 0x7f8c97, x, 0, -98, 5.6, 1.1, 2.2); } this.chest(-125.4, -91.8, 2); this.chest(-98.4, -104.4, 1); this.chest(-116, -104.6, 0);
    for (let i = 0; i < 3; i++) { this.box('metal', 0x6f8f7a, -84 - i * 5, 0, -122, 2.6, 2.6, 3); this.box('dark', 0x44525e, -84 - i * 5, 2.6, -122, 0.4, 2.2, 0.4); } this.chest(-90, -116.5, 1); hut(-140, -100, 0xc3ccd2, 'e', 0); this.cover(-100, -86, 3.4, 0.1); this.cover(-124, -85, 3.4, -0.2);

    // —— 东北：雷达站 ——
    this.building({ x: 108, z: -112, w: 18, d: 14, h: 4.3, color: 0xd3dade, trim: 0x3d5a70, glow: 0xc77dff, floor: 0xdfe7ea, parapet: true, doors: [['s', -4], ['w', 0], ['n', 5, 2.6]], wins: [['s', 4, 5, 1.15, 2.9], ['e', 0, 5, 1.15, 2.9]] }); this.box('plaster', 0xe8eff2, 110, 0, -115, 0.3, 4.3, 7.5); this.chest(115.4, -117.4, 2); this.chest(100.6, -117.4, 1); this.box('metal', 0x7fa3b8, 105, 0, -112, 3.4, 1.1, 1.2); this.pad(120, -104, 4.6, 114, -108); this.chest(103, -115, 1, 4.6);
    this.cyl('concrete', 0xc4c6c5, 130, 0, -124, 5, 3); this.cyl('metal', 0xe8ecef, 130, 3, -124, 1, 7); this.cyl('metal', 0xf0f2f3, 130, 10, -124, 6.5, 0.9); for (const [x, z] of [[92, -128], [134, -98]]) { this.box('metal', 0xb0463a, x, 0, z, 1, 20, 1); this.deco('metal', 0xb0463a, x, 14, z, 4, 0.25, 0.25); this.deco('metal', 0xb0463a, x, 17, z, 3, 0.25, 0.25); } this.container(94, -98, 0.4, 0x8a8f94); hut(136, -112, 0xd3dade, 'w', 1); this.chest(124, -130, 0, 0, 0.6); this.cover(100, -98, 3.4, 0.3); this.cover(120, -96, 3.4, -0.2);

    // —— 东南：农场 ——
    this.building({ x: 104, z: 116, w: 22, d: 15, h: 6.4, color: 0xa8503f, trim: 0xe3ded2, glow: 0xffc23d, floor: 0xb08c62, doors: [['n', 0, 6, 5], ['e', 3]], wins: [['s', 0, 6, 3.4, 5]] }); this.chest(95, 121.6, 1); this.chest(113, 121.4, 2); for (const [x, z] of [[98, 114], [99.5, 114.2], [98.6, 116]] as const) this.crate(x, z, 1.4, 0.2); this.crate(98.6, 114.3, 1.2, 0.5, 1.4);
    for (let i = 0; i < 3; i++) { const z = 86 - i * 9; for (const s of [-1, 1]) { this.box('concrete', 0xc9cdd0, 118, 0, z + s * 3, 20, 0.8, 0.3); this.box('glass', 0x9fd8c8, 118, 0.8, z + s * 3, 20, 2.2, 0.12); } this.deco('glass', 0x9fd8c8, 118, 3, z, 20, 0.1, 6.2); for (const x of [111, 118, 125]) this.box('wood', 0x7a5a3a, x, 0, z, 4.6, 0.8, 1.2); } this.chest(127, 86, 1, 0, 1.57); this.chest(109, 68, 0, 0, 1.57); for (const x of [130, 137]) { this.cyl('metal', 0xc9cdd0, x, 0, 124, 3, 9); this.cyl('dark', 0x8a8f94, x, 9, 124, 3.1, 0.4); } hut(136, 90, 0xd9d2c0, 'w', 0); this.cover(92, 100, 3.2, 0.7);

    // —— 西南：军营 ——
    for (const [x, z, t] of [[-118, 92, 1], [-118, 116, 1], [-96, 128, 0]] as const) { this.building({ x, z, w: 24, d: 9, h: 3.8, color: 0x7f8a6a, trim: 0x3f4636, glow: 0xffc23d, floor: 0x9aa3a9, doors: [['e', 0], ['w', 0], [z < 100 ? 's' : 'n', -4]], wins: [['n', 6, 4, 1.15, 2.6], ['s', 6, 4, 1.15, 2.6]] }); for (const k of [-8, 2, 7]) this.box('metal', 0x5d6650, x + k, 0, z + 2.9, 2.1, 0.7, 1.1); this.chest(x + 10, z - 3.2, t); }
    this.chest(-128, 119, 2); this.building({ x: -92, z: 108, w: 10, d: 9, h: 4, color: 0x7f8a6a, trim: 0x3f4636, glow: 0xff5d5d, floor: 0x9aa3a9, doors: [['w', 0]], parapet: true }); this.chest(-88.6, 111, 2); this.chest(-88.6, 105, 1); this.box('metal', 0x5d6650, -93.2, 0, 109.6, 1.2, 0.9, 2.4);
    for (const [x, z] of [[-138, 98], [-84, 92]]) { for (const a of [-1.6, 1.6]) for (const b of [-1.6, 1.6]) this.box('metal', 0x5d6650, x + a, 0, z + b, 0.35, 5, 0.35); this.box('wood', 0x8a6a45, x, 5, z, 4.4, 0.25, 4.4); for (const s of [-1, 1]) { this.box('wood', 0x8a6a45, x, 5.25, z + s * 2.1, 4.4, 1, 0.2); this.box('wood', 0x8a6a45, x + s * 2.1, 5.25, z, 0.2, 1, 4); } this.pad(x + 6, z, 6.4, x, z); this.chest(x - 1, z - 1.3, 1, 5.25); }
    for (const [x, z, a] of [[-104, 100, 0.4], [-130, 104, 1.5], [-106, 118, 1.2], [-84, 118, 0]] as const) this.cover(x, z, 3.4, a);

    // —— 路边小屋与检查站 ——
    for (const [x, z, d, t] of [[-70, -40, 'e', 0], [70, -44, 'w', 0], [68, 40, 'w', 1], [-70, 46, 'e', 0], [-42, -72, 's', 1], [44, -70, 's', 0], [40, 72, 'n', 0], [-46, 74, 'n', 1], [-140, -78, 'e', 0], [140, -76, 'w', 0], [60, 128, 'w', 0], [-64, 126, 'e', 0]] as const) hut(x, z, [0xc9b896, 0xb9c4cc, 0xa8957a][(x + 200) % 3], d, t);
    for (const s of [-1, 1]) for (const [x, z] of [[7, s * 68], [-7, s * 72], [s * 68, 7], [s * 72, -7]]) this.cover(x, z, 3.4, Math.abs(z) > 20 ? 0.15 : 1.4); for (const [x, z] of [[-86, 6], [86, -6], [6, -86], [-6, 86], [86, 86], [-86, -86], [86, -74], [-74, 86]] as const) this.lamp(x, z);
  }

  // ---------- 野外：土丘、岩石和树，用固定种子散布，服务器与客户端结果一致 ----------
  private wilderness() {
    let q = 90210; const rnd = () => { q = (q * 16807) % 2147483647; return q / 2147483647; };
    const clear = (x: number, z: number, r: number) => { if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 4 - r) return false; for (const p of [...this.spawns, ...this.extracts, ...this.dropSites]) if (Math.hypot(p.x - x, p.z - z) < r + 7) return false; for (let a = -r - 1; a <= r + 1; a += 1) for (let b = -r - 1; b <= r + 1; b += 1) if (!this.nav.isFree(x + a, z + b)) return false; return true; };
    const inCore = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) < CORE + 3;
    const rock = (x: number, z: number, r: number, h: number, walk: boolean) => { const o: Rock = { x, y: 0, z, r, h, ry: rnd() * 6.28, seed: Math.floor(rnd() * 1e6), walk }; this.rocks.push(o); const v = rockShape(o); this.physics.createCollider(RAPIER.ColliderDesc.trimesh(v.position, v.index)); this.nav.blockCircle(x, z, r * 0.92, 0.5); };
    for (let i = 0, n = 0; i < 4000 && n < 30; i++) { const x = (rnd() - 0.5) * 300, z = (rnd() - 0.5) * 300, r = 6 + rnd() * 6; if (inCore(x, z) || this.offRoad(x, z) < r + 1.5 || !clear(x, z, r)) continue; rock(x, z, r, 2.2 + rnd() * 2.4, true); n++; }
    for (let i = 0, n = 0; i < 6000 && n < 120; i++) { const x = (rnd() - 0.5) * 310, z = (rnd() - 0.5) * 310, r = 0.8 + rnd() ** 2 * 2.6; if (inCore(x, z) || this.offRoad(x, z) < r + 0.8 || !clear(x, z, r)) continue; rock(x, z, r, r * (0.8 + rnd() * 0.7), false); n++; }
    for (let i = 0, n = 0; i < 9000 && n < 190; i++) { const x = (rnd() - 0.5) * 312, z = (rnd() - 0.5) * 312; if (inCore(x, z) || this.offRoad(x, z) < 2 || !clear(x, z, 1.2) || Math.sin(x * 0.05) + Math.cos(z * 0.06) + rnd() * 1.6 < 0.7) continue; this.tree(x, z, 0.9 + rnd() * 0.6); n++; }
    for (let i = 0, n = 0; i < 900 && n < 14; i++) { const x = (rnd() - 0.5) * 280, z = (rnd() - 0.5) * 280; if (inCore(x, z) || this.offRoad(x, z) < 5 || !clear(x, z, 2)) continue; this.chest(x, z, rnd() < 0.3 ? 1 : 0, 0, rnd() * 3); n++; }
  }

  // ---------- 射线 ----------
  /** 烘焙用：命中的构件、距离和法线 */
  trace(o: THREE.Vector3, d: THREE.Vector3, max: number) { const h = this.physics.castRayAndGetNormal(new RAPIER.Ray(o, d), max, true); return h ? { t: h.timeOfImpact, n: h.normal, part: this.owner.get(h.collider.handle) ?? null } : null; }
  ray(o: THREE.Vector3, d: THREE.Vector3, max: number) {
    const h = this.physics.castRayAndGetNormal(new RAPIER.Ray(o, d), max, true, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC);
    return h ? { t: h.timeOfImpact, n: h.normal } : null;
  }
  private tmp = new THREE.Vector3();
  sees(a: THREE.Vector3, b: THREE.Vector3) { const d = this.tmp.subVectors(b, a), len = d.length(); return len < 0.01 || !this.ray(a, d.divideScalar(len), len); }
}
