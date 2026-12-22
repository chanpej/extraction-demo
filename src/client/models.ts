import * as THREE from 'three';
import { AGENTS, MECHS, type AgentId, type MechId } from '../sim/config';
import { ITEMS, RARITY_COLOR, type WeaponId } from '../sim/items';
import { Kit, mesh, type Built } from './kit';

const DARK = 0x262e38, MID = 0x55616e, LIGHT = 0xe9edf0, num = (s: string) => parseInt(s.slice(1), 16);

// ---------- 枪械：握把在原点，枪口朝 -z ----------
interface GunParts { body: Built; mag: Built; muzzle: number }
const guns = new Map<string, GunParts>();
export function gunParts(id: string): GunParts {
  const hit = guns.get(id); if (hit) return hit; const it = ITEMS[id], w = it.weapon as WeaponId, ac = it.rarity ? num(RARITY_COLOR[it.rarity]) : 0xff8a2a, b = new Kit(), m = new Kit(); let muzzle = -0.7;
  /** 通透的全息瞄具：细框加一个光点 */
  const sight = (y: number, z: number) => { b.box(DARK, 0.036, 0.012, 0.07, { y: y - 0.03, z }); for (const s of [-1, 1]) b.box(DARK, 0.005, 0.05, 0.02, { x: s * 0.022, y, z }); b.box(DARK, 0.049, 0.005, 0.02, { y: y + 0.025, z }); b.add(new THREE.SphereGeometry(0.0016, 6, 6), 0xff3a3a, { y, z, glow: true }); };
  const grip = () => { b.box(DARK, 0.05, 0.14, 0.07, { y: -0.1, z: 0.05, rx: 0.3 }); b.box(MID, 0.02, 0.03, 0.08, { y: -0.06, z: -0.03 }); };
  if (w === 'rifle') {
    b.box(LIGHT, 0.075, 0.1, 0.36, { y: 0.0, z: -0.05, r: 0.02 }); b.box(DARK, 0.06, 0.07, 0.24, { y: 0.0, z: -0.34 }); b.cyl(MID, 0.018, 0.018, 0.24, { y: 0.01, z: -0.55, rx: Math.PI / 2 }); b.cyl(DARK, 0.03, 0.026, 0.09, { y: 0.01, z: -0.66, rx: Math.PI / 2 }); b.box(LIGHT, 0.06, 0.09, 0.18, { y: -0.015, z: 0.24 }); b.box(DARK, 0.065, 0.11, 0.03, { y: -0.015, z: 0.34 });
    b.box(DARK, 0.03, 0.015, 0.34, { y: 0.06, z: -0.12 }); sight(0.105, -0.05); b.box(ac, 0.08, 0.02, 0.2, { y: 0.03, z: -0.06, glow: it.rarity > 1 }); b.box(0x55e6ff, 0.078, 0.012, 0.2, { y: -0.02, z: -0.34, glow: true }); m.box(DARK, 0.045, 0.16, 0.075, { y: -0.12, z: -0.12, rx: 0.18 }); m.box(ac, 0.048, 0.02, 0.078, { y: -0.18, z: -0.11, rx: 0.18 });
  } else if (w === 'shotgun') {
    b.box(ac, 0.09, 0.11, 0.3, { z: 0.0, r: 0.025 }); for (const x of [-0.024, 0.024]) b.cyl(DARK, 0.022, 0.022, 0.5, { x, y: 0.02, z: -0.38, rx: Math.PI / 2 }); b.box(MID, 0.1, 0.035, 0.05, { y: 0.02, z: -0.58 }); b.box(LIGHT, 0.06, 0.1, 0.2, { y: -0.03, z: 0.24, rx: -0.1 }); b.box(DARK, 0.065, 0.12, 0.03, { y: -0.04, z: 0.34, rx: -0.1 }); b.box(0xff7040, 0.095, 0.014, 0.12, { y: 0.035, z: 0.04, glow: true }); b.box(DARK, 0.02, 0.025, 0.02, { y: 0.06, z: -0.58 });
    m.box(LIGHT, 0.095, 0.055, 0.17, { y: -0.03, z: -0.34, r: 0.02 }); for (let i = 0; i < 4; i++) m.box(MID, 0.098, 0.06, 0.012, { y: -0.03, z: -0.28 - i * 0.04 }); muzzle = -0.66;
  } else if (w === 'smg') {
    b.box(MID, 0.07, 0.1, 0.3, { z: -0.06, r: 0.02 }); b.box(LIGHT, 0.075, 0.045, 0.32, { y: 0.045, z: -0.08 }); b.cyl(DARK, 0.026, 0.026, 0.16, { y: 0.01, z: -0.28, rx: Math.PI / 2 }); b.cyl(DARK, 0.034, 0.03, 0.05, { y: 0.01, z: -0.37, rx: Math.PI / 2 }); b.box(DARK, 0.02, 0.05, 0.18, { y: 0.0, z: 0.18 }); b.box(DARK, 0.04, 0.1, 0.02, { y: -0.01, z: 0.27 }); b.box(DARK, 0.04, 0.1, 0.05, { y: -0.08, z: -0.2 }); b.box(ac, 0.078, 0.014, 0.22, { y: 0.02, z: -0.08, glow: true }); sight(0.105, -0.05); m.box(DARK, 0.04, 0.22, 0.05, { y: -0.15, z: -0.09 }); m.box(0x55e6ff, 0.042, 0.1, 0.01, { y: -0.15, z: -0.117, glow: true }); muzzle = -0.42;
  } else if (w === 'cannon') {
    b.box(LIGHT, 0.055, 0.07, 0.3, { y: 0.045, z: -0.17, r: 0.015 }); b.box(DARK, 0.045, 0.045, 0.34, { y: 0.0, z: -0.17 }); b.cyl(DARK, 0.024, 0.024, 0.06, { y: 0.045, z: -0.35, rx: Math.PI / 2 }); b.box(MID, 0.05, 0.08, 0.1, { y: 0.02, z: 0.05 }); b.box(ac, 0.058, 0.016, 0.26, { y: 0.085, z: -0.17, glow: it.rarity > 0 }); b.box(DARK, 0.014, 0.03, 0.014, { y: 0.1, z: -0.31 }); b.box(0x6b4a33, 0.052, 0.13, 0.065, { y: -0.08, z: 0.08, rx: 0.35 }); m.cyl(MID, 0.05, 0.05, 0.1, { y: 0.02, z: -0.03, rx: Math.PI / 2 }, 6); m.cyl(ac, 0.03, 0.03, 0.105, { y: 0.02, z: -0.03, rx: Math.PI / 2, glow: true }, 6); muzzle = -0.42;
  } else {
    b.box(MID, 0.07, 0.1, 0.42, { z: 0.02, r: 0.02 }); b.box(LIGHT, 0.075, 0.06, 0.3, { y: 0.02, z: 0.02 }); for (const y of [0.035, -0.015]) b.box(DARK, 0.03, 0.022, 0.72, { y, z: -0.52 }); for (let i = 0; i < 5; i++) b.box(ac, 0.045, 0.085, 0.03, { y: 0.01, z: -0.3 - i * 0.125, glow: i % 2 === 0 }); b.box(LIGHT, 0.055, 0.11, 0.22, { y: -0.02, z: 0.31 }); b.box(DARK, 0.06, 0.13, 0.03, { y: -0.02, z: 0.42 }); b.cyl(DARK, 0.034, 0.034, 0.24, { y: 0.115, z: -0.02, rx: Math.PI / 2 }); b.cyl(DARK, 0.044, 0.038, 0.06, { y: 0.115, z: -0.16, rx: Math.PI / 2 }); b.cyl(0x55e6ff, 0.036, 0.036, 0.01, { y: 0.115, z: -0.192, rx: Math.PI / 2, glow: true }); b.box(DARK, 0.03, 0.05, 0.08, { y: 0.07, z: -0.02 }); m.box(DARK, 0.05, 0.12, 0.1, { y: -0.09, z: -0.1 }); m.box(0x9a6bff, 0.053, 0.05, 0.06, { y: -0.09, z: -0.1, glow: true }); muzzle = -0.92;
  }
  if (w !== 'cannon') grip(); const p = { body: b.geo(), mag: m.geo(), muzzle }; guns.set(id, p); return p;
}

// ---------- 角色 ----------
interface Rig { torso: Built; head: Built; arms: Built; thigh: Built; shin: Built; gun: Built | null; hip: number; hipW: number; knee: number; neck: number; shoulder: number; stride: number }
const rigs = new Map<string, Rig>();
function limb(c: number, a: number, w: number, len: number, foot: boolean): Built { const k = new Kit(); k.box(c, w, len * 0.92, w * 1.1, { y: -len / 2, r: 0.04 }); if (foot) { k.box(a, w * 1.12, len * 0.4, w * 1.05, { y: -len * 0.32, z: 0.03 }); k.box(DARK, w * 1.05, 0.1, w * 1.9, { y: -len, z: 0.05 }); k.box(DARK, w * 1.1, 0.09, w * 1.2, { y: 0, z: 0.02 }); } return k.geo(); }

function agentRig(id: AgentId): Rig {
  const key = `a:${id}`, hit = rigs.get(key); if (hit) return hit; const c = AGENTS[id].color, suit = 0x39434f, t = new Kit(), h = new Kit(), a = new Kit(), big = id === 'aegis', slim = id === 'shade', w = big ? 0.56 : slim ? 0.42 : 0.47;
  t.box(suit, w * 0.78, 0.24, 0.27, { y: 0.1, r: 0.06 }); t.box(DARK, w * 0.84, 0.08, 0.3, { y: 0.02 }); t.box(LIGHT, w, 0.34, 0.33, { y: 0.4, r: 0.08 }); t.box(c, w * 0.62, 0.22, 0.36, { y: 0.42, r: 0.05 }); t.box(suit, w * 0.4, 0.1, 0.2, { y: 0.6 }); for (const s of [-1, 1]) { t.box(DARK, 0.09, 0.11, 0.09, { x: s * w * 0.42, y: -0.01, z: 0.05 }); t.box(c, 0.035, 0.24, 0.02, { x: s * w * 0.4, y: 0.4, z: 0.175, glow: true }); }
  h.box(LIGHT, 0.25, 0.25, 0.28, { y: 0.13, r: 0.09 }); h.box(DARK, 0.235, 0.12, 0.05, { y: 0.13, z: 0.13, r: 0.03 });
  for (const s of [-1, 1]) { a.cap(suit, 0.055, 0.2, { x: s * w * 0.52, y: -0.12, z: 0.04, rx: -0.5 }); a.box(LIGHT, 0.1, 0.1, 0.24, { x: s * (s < 0 ? 0.17 : 0.2), y: -0.2, z: 0.2, ry: s * -0.25, r: 0.03 }); a.box(DARK, 0.085, 0.085, 0.1, { x: s < 0 ? -0.13 : -0.13, y: -0.17, z: s < 0 ? 0.36 : 0.08 }); }
  if (id === 'gale') { h.box(c, 0.245, 0.045, 0.02, { y: 0.14, z: 0.155, glow: true }); h.box(c, 0.05, 0.1, 0.3, { y: 0.27 }); for (const s of [-1, 1]) { t.cyl(MID, 0.075, 0.095, 0.36, { x: s * 0.13, y: 0.38, z: -0.24 }); t.cyl(c, 0.06, 0.06, 0.03, { x: s * 0.13, y: 0.19, z: -0.24, glow: true }); t.box(c, 0.19, 0.13, 0.26, { x: s * 0.275, y: 0.53, r: 0.05, rz: s * -0.25 }); } }
  if (id === 'aegis') { h.box(c, 0.06, 0.1, 0.02, { y: 0.12, z: 0.157, glow: true }); h.box(c, 0.2, 0.03, 0.02, { y: 0.155, z: 0.157, glow: true }); h.box(MID, 0.3, 0.1, 0.24, { y: 0.02 }); for (const s of [-1, 1]) { t.box(c, 0.3, 0.24, 0.36, { x: s * 0.36, y: 0.54, r: 0.08, rz: s * -0.2 }); t.box(LIGHT, 0.24, 0.05, 0.3, { x: s * 0.38, y: 0.68, rz: s * -0.2 }); } t.box(MID, 0.5, 0.56, 0.1, { y: 0.36, z: -0.26, r: 0.04 }); t.box(c, 0.2, 0.3, 0.03, { y: 0.38, z: -0.32, glow: true }); }
  if (id === 'shade') { for (const s of [-1, 1]) h.box(c, 0.07, 0.03, 0.02, { x: s * 0.055, y: 0.14, z: 0.157, rz: s * 0.35, glow: true }); h.box(0x4a3a78, 0.31, 0.2, 0.3, { y: 0.2, z: -0.04, r: 0.09 }); t.box(0x4a3a78, 0.46, 0.09, 0.38, { y: 0.6, r: 0.04 }); for (let i = -1; i <= 1; i++) t.box(0x4a3a78, 0.17, 0.66, 0.03, { x: i * 0.155, y: 0.22, z: -0.24, rx: 0.14 + Math.abs(i) * 0.05 }); for (const s of [-1, 1]) t.box(DARK, 0.15, 0.1, 0.22, { x: s * 0.27, y: 0.54, rz: s * -0.3 }); }
  if (id === 'spring') { h.box(c, 0.22, 0.08, 0.02, { y: 0.13, z: 0.157, glow: true }); h.cyl(LIGHT, 0.05, 0.05, 0.3, { y: 0.13, rz: Math.PI / 2 }); for (const s of [-1, 1]) { t.cyl(LIGHT, 0.08, 0.08, 0.34, { x: s * 0.12, y: 0.4, z: -0.25 }); t.cyl(c, 0.083, 0.083, 0.16, { x: s * 0.12, y: 0.4, z: -0.25, glow: true }); t.box(c, 0.17, 0.12, 0.26, { x: s * 0.27, y: 0.53, r: 0.05 }); } t.box(0xffffff, 0.12, 0.035, 0.02, { y: 0.44, z: 0.19, glow: true }); t.box(0xffffff, 0.035, 0.12, 0.02, { y: 0.44, z: 0.19, glow: true }); }
  const lw = big ? 0.19 : slim ? 0.14 : 0.16, r: Rig = { torso: t.geo(), head: h.geo(), arms: a.geo(), thigh: limb(suit, c, lw, 0.42, false), shin: limb(LIGHT, c, lw * 0.92, 0.42, true), gun: null, hip: 0.88, hipW: w * 0.24, knee: 0.42, neck: 0.64, shoulder: 0.5, stride: 1 }; rigs.set(key, r); return r;
}
function mechRig(id: MechId): Rig {
  const key = `m:${id}`, hit = rigs.get(key); if (hit) return hit; const c = MECHS[id].color, t = new Kit(), h = new Kit(), a = new Kit(), g = new Kit(), red = 0xff3a2a, wide = id === 'heavy' || id === 'boss' ? 1.35 : id === 'rusher' ? 0.9 : 1;
  t.box(DARK, 0.3 * wide, 0.2, 0.26, { y: 0.06 }); t.cyl(MID, 0.1, 0.13, 0.16, { y: 0.18 }); t.box(c, 0.6 * wide, 0.36, 0.42, { y: 0.42, r: 0.09 }); t.box(DARK, 0.4 * wide, 0.14, 0.46, { y: 0.34, r: 0.03 }); t.box(MID, 0.36 * wide, 0.3, 0.14, { y: 0.42, z: -0.25 });
  for (const s of [-1, 1]) { t.box(c, 0.2, 0.24, 0.32, { x: s * 0.42 * wide, y: 0.5, r: 0.06, rz: s * -0.12 }); t.box(0xffc23d, 0.205, 0.04, 0.325, { x: s * 0.42 * wide, y: 0.44, rz: s * -0.12 }); a.cyl(DARK, 0.055, 0.05, 0.3, { x: s * 0.42 * wide, y: -0.14, z: 0.05, rx: -0.5 }); a.box(MID, 0.12, 0.13, 0.3, { x: s * 0.34 * wide, y: -0.22, z: 0.24, ry: s * -0.35 }); }
  h.box(MID, 0.26, 0.2, 0.28, { y: 0.1, r: 0.05 }); h.box(DARK, 0.27, 0.07, 0.1, { y: 0.1, z: 0.11 });
  if (id === 'guard') { h.box(red, 0.2, 0.035, 0.02, { y: 0.1, z: 0.165, glow: true }); h.cyl(DARK, 0.008, 0.012, 0.24, { x: 0.1, y: 0.28 }); h.ball(red, 0.018, { x: 0.1, y: 0.4, glow: true }); g.box(DARK, 0.1, 0.13, 0.62, { z: 0.36 }); g.box(c, 0.11, 0.05, 0.3, { y: 0.05, z: 0.25 }); g.cyl(MID, 0.03, 0.03, 0.24, { z: 0.76, rx: Math.PI / 2 }); }
  if (id === 'rusher') { for (const s of [-1, 1]) { h.ball(red, 0.035, { x: s * 0.07, y: 0.11, z: 0.15, glow: true }); h.box(c, 0.04, 0.2, 0.12, { x: s * 0.13, y: 0.24, rz: s * -0.35 }); g.box(DARK, 0.09, 0.1, 0.4, { x: s * 0.17 - 0.08, z: 0.3 }); g.box(0xffd27a, 0.03, 0.03, 0.05, { x: s * 0.17 - 0.08, z: 0.52, glow: true }); } t.box(0xffc23d, 0.12, 0.4, 0.1, { y: 0.5, z: -0.34, rx: -0.3 }); }
  if (id === 'sniper') { h.cyl(DARK, 0.06, 0.06, 0.14, { y: 0.1, z: 0.18, rx: Math.PI / 2 }); h.cyl(0x5dffd8, 0.05, 0.05, 0.01, { y: 0.1, z: 0.255, rx: Math.PI / 2, glow: true }); h.box(c, 0.3, 0.05, 0.34, { y: 0.21 }); g.box(DARK, 0.09, 0.12, 0.5, { z: 0.3 }); g.box(MID, 0.035, 0.04, 1.0, { z: 0.95 }); g.box(0x5dffd8, 0.04, 0.015, 0.7, { y: 0.03, z: 0.85, glow: true }); g.cyl(DARK, 0.04, 0.04, 0.2, { y: 0.12, z: 0.25, rx: Math.PI / 2 }); }
  if (id === 'heavy') { h.box(red, 0.06, 0.06, 0.02, { y: 0.1, z: 0.165, glow: true }); h.box(red, 0.18, 0.02, 0.02, { y: 0.1, z: 0.163, glow: true }); t.box(DARK, 0.36, 0.3, 0.26, { y: 0.4, z: -0.36 }); for (const s of [-1, 1]) t.box(red, 0.05, 0.16, 0.02, { x: s * 0.12, y: 0.4, z: -0.5, glow: true }); g.cyl(DARK, 0.12, 0.12, 0.36, { z: 0.24, rx: Math.PI / 2 }); for (let i = 0; i < 6; i++) g.cyl(MID, 0.025, 0.025, 0.5, { x: Math.cos(i * 1.047) * 0.07, y: Math.sin(i * 1.047) * 0.07, z: 0.62, rx: Math.PI / 2 }, 8); g.cyl(c, 0.115, 0.115, 0.05, { z: 0.78, rx: Math.PI / 2 }); }
  if (id === 'boss') { h.box(red, 0.22, 0.05, 0.02, { y: 0.1, z: 0.165, glow: true }); for (const s of [-1, 1]) { h.box(0xffc23d, 0.05, 0.28, 0.06, { x: s * 0.15, y: 0.28, rz: s * -0.4 }); t.box(DARK, 0.22, 0.26, 0.42, { x: s * 0.36, y: 0.78 }); for (const x of [-0.05, 0.05]) for (const y of [0.72, 0.84]) t.cyl(red, 0.035, 0.035, 0.02, { x: s * 0.36 + x, y, z: 0.215, rx: Math.PI / 2, glow: true }); t.box(0xffc23d, 0.03, 0.3, 0.44, { x: s * 0.41, y: 0.42 }); } t.ball(0xff6a3a, 0.12, { y: 0.44, z: 0.2, glow: true }); t.cyl(0xffc23d, 0.17, 0.17, 0.06, { y: 0.44, z: 0.2, rx: Math.PI / 2 }); g.box(DARK, 0.2, 0.24, 0.6, { z: 0.34 }); for (const x of [-0.05, 0.05]) for (const y of [-0.05, 0.05]) g.cyl(MID, 0.035, 0.035, 0.44, { x, y, z: 0.8, rx: Math.PI / 2 }); g.box(red, 0.21, 0.03, 0.4, { y: 0.1, z: 0.34, glow: true }); }
  const r: Rig = { torso: t.geo(), head: h.geo(), arms: a.geo(), thigh: limb(MID, c, 0.15 * wide, 0.42, false), shin: limb(c, DARK, 0.17 * wide, 0.42, true), gun: g.geo(), hip: 0.88, hipW: 0.13 * wide, knee: 0.42, neck: 0.62, shoulder: 0.48, stride: 0.9 }; rigs.set(key, r); return r;
}

const DISC = new THREE.CircleGeometry(0.5, 24).rotateX(-Math.PI / 2);
export interface Motion { vx: number; vz: number; yaw: number; pitch: number; air: boolean }

/** 带关节的角色：位置在脚底，正面朝 +z。根据实际位移推导步态 */
export class Figure {
  readonly root = new THREE.Group(); private body = new THREE.Group(); private head: THREE.Group; private aim = new THREE.Group(); private legs: { thigh: THREE.Group; shin: THREE.Group }[] = []; private gun: THREE.Group | null = null; private gunId = '';
  private solid: THREE.MeshStandardMaterial; private glow: THREE.MeshBasicMaterial; private shadow: THREE.Mesh; private xray: THREE.MeshBasicMaterial; private ghosts: THREE.Mesh[] = []; private rig: Rig;
  private phase = Math.random() * 6; private amp = 0; private lean = new THREE.Vector2(); private airK = 0; private recoil = 0; private flash = 0; private hold: THREE.Vector3; muzzle = new THREE.Object3D();

  constructor(spec: { agent: AgentId } | { mech: MechId }, readonly scale = 1) {
    const mech = 'mech' in spec, r = (this.rig = mech ? mechRig(spec.mech) : agentRig(spec.agent)); this.hold = mech ? new THREE.Vector3(0.12, -0.16, 0.22) : new THREE.Vector3(-0.13, -0.09, 0.12);
    this.solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: mech ? 0.4 : 0.22 }); this.glow = new THREE.MeshBasicMaterial({ vertexColors: true }); this.xray = new THREE.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.4, depthTest: false, depthWrite: false });
    const part = (b: Built) => { const g = mesh(b, this.solid, this.glow); if (b.solid) { const x = new THREE.Mesh(b.solid, this.xray); x.visible = false; x.renderOrder = 5; this.ghosts.push(x); g.add(x); } return g; };
    this.body.position.y = r.hip; this.body.add(part(r.torso)); this.head = part(r.head); this.head.position.y = r.neck; this.body.add(this.head); this.aim.position.y = r.shoulder; this.aim.add(part(r.arms)); this.body.add(this.aim); if (r.gun) { const g = part(r.gun); g.position.copy(this.hold); this.aim.add(g); }
    for (const s of [-1, 1]) { const thigh = new THREE.Group(), shin = new THREE.Group(); thigh.add(part(r.thigh)); shin.add(part(r.shin)); shin.position.y = -r.knee; thigh.add(shin); thigh.position.set(s * r.hipW, r.hip, 0); this.root.add(thigh); this.legs.push({ thigh, shin }); }
    this.shadow = new THREE.Mesh(DISC, new THREE.MeshBasicMaterial({ color: 0x1a1210, transparent: true, opacity: 0.38, depthWrite: false })); this.shadow.position.y = 0.045; this.muzzle.position.set(this.hold.x, this.hold.y, 0.9); this.aim.add(this.muzzle); this.root.add(this.body, this.shadow); this.root.scale.setScalar(scale);
  }
  setGun(id: string) {
    if (id === this.gunId) return; this.gunId = id; if (this.gun) this.aim.remove(this.gun); const p = gunParts(id), g = new THREE.Group(); g.add(mesh(p.body, this.solid, this.glow), mesh(p.mag, this.solid, this.glow)); g.rotation.y = Math.PI; g.position.copy(this.hold); g.scale.setScalar(1.05); this.gun = g; this.aim.add(g); this.muzzle.position.set(this.hold.x, this.hold.y + 0.02, this.hold.z - p.muzzle);
  }
  fire() { this.recoil = 1; }
  hit() { this.flash = 0.09; }
  setXray(v: boolean, color = 0xff4a3a) { this.xray.color.setHex(color); for (const g of this.ghosts) g.visible = v; }
  /** 0 = 完全可见，1 = 只剩淡影 */
  setCloak(k: number) { const t = k > 0.01; for (const m of [this.solid, this.glow]) { if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; } m.opacity = 1 - k * 0.93; } (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.38 * (1 - k); }

  update(dt: number, m: Motion) {
    const s = Math.sin(m.yaw), c = Math.cos(m.yaw), fwd = m.vx * s + m.vz * c, side = m.vx * c - m.vz * s, sp = Math.min(Math.hypot(fwd, side), 12), k = (r: number) => 1 - Math.exp(-r * dt);
    this.root.rotation.y = m.yaw; this.airK += (+m.air - this.airK) * k(12); this.amp += (Math.min(1, sp / 5) - this.amp) * k(10); this.phase += (sp * 2.15 * dt * this.rig.stride) / this.scale; this.lean.x += (THREE.MathUtils.clamp(fwd / 9, -0.8, 1) * 0.22 - this.lean.x) * k(8); this.lean.y += (THREE.MathUtils.clamp(-side / 9, -1, 1) * 0.16 - this.lean.y) * k(8); this.recoil *= Math.exp(-14 * dt); this.flash -= dt;
    const dir = fwd < -0.5 ? -1 : 1, turn = sp > 0.6 ? THREE.MathUtils.clamp(Math.atan2(side * dir, Math.abs(fwd) + 0.01), -0.85, 0.85) : 0;
    this.legs.forEach((l, i) => {
      const p = this.phase + i * Math.PI, sw = Math.sin(p) * 0.78 * this.amp * dir, bend = Math.max(0, Math.cos(p) * dir) * 1.15 * this.amp + 0.1; l.thigh.rotation.set(THREE.MathUtils.lerp(-sw - 0.06, i ? -0.75 : -0.15, this.airK), turn * 0.75, 0); l.shin.rotation.x = THREE.MathUtils.lerp(bend, i ? 1.1 : 0.5, this.airK);
    });
    const bob = Math.abs(Math.sin(this.phase)) * 0.055 * this.amp; this.body.position.y = this.rig.hip - 0.02 + bob - this.airK * 0.02; this.body.rotation.set(this.lean.x, turn * 0.2, this.lean.y); const breathe = Math.sin(this.phase * 0.3 + performance.now() / 700) * 0.012; this.legs.forEach(l => (l.thigh.position.y = this.rig.hip + bob * 0.6));
    this.aim.rotation.set(-m.pitch * 0.92 - this.lean.x + breathe - this.recoil * 0.06, -turn * 0.2, -this.lean.y); this.aim.position.z = -this.recoil * 0.06; this.head.rotation.set(-m.pitch * 0.6 - this.lean.x, -turn * 0.2, -this.lean.y * 0.7); this.solid.emissive.setHex(this.flash > 0 ? 0xff9a7a : 0); this.solid.emissiveIntensity = 0.75;
  }
  /** 死亡时拆成四散的零件 */
  shatter(push: THREE.Vector3): { o: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3 }[] {
    this.setXray(false); this.setCloak(0); this.root.updateMatrixWorld(true); const parts = [this.head, this.aim, this.body, ...this.legs.flatMap(l => [l.shin, l.thigh])];
    return parts.map(o => { const q = new THREE.Group(); o.matrixWorld.decompose(q.position, q.quaternion, q.scale); for (const ch of [...o.children]) if (!parts.includes(ch as THREE.Group)) q.add(ch); return { o: q as THREE.Object3D, v: new THREE.Vector3((Math.random() - 0.5) * 5, 2.5 + Math.random() * 4, (Math.random() - 0.5) * 5).addScaledVector(push, 3.5), w: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(16) }; });
  }
  dispose() { this.solid.dispose(); this.glow.dispose(); this.xray.dispose(); (this.shadow.material as THREE.Material).dispose(); }
}

// ---------- 物资箱 ----------
export const TIER_COLOR = [0x8fd3ff, 0xc77dff, 0xffb020, 0xff5d3a], EMPTY = 0x39424c; const boxes = new Map<string, Built>();
export function crateModel(tier: number, kind: 0 | 1 | 2) {
  const key = `${tier}${kind}`; let b = boxes.get(key); const col = TIER_COLOR[tier], light = new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(1.9) }), g = new THREE.Group();
  if (!b) {
    const k = new Kit(); if (kind === 1) { k.box(0x3c4652, 0.52, 0.34, 0.34, { y: 0.18, r: 0.09 }); k.box(0x55616e, 0.42, 0.2, 0.1, { y: 0.15, z: 0.2, r: 0.04 }); for (const s of [-1, 1]) k.box(0x262e38, 0.06, 0.36, 0.36, { x: s * 0.15, y: 0.18 }); }
    else { const big = kind === 2 ? 1.25 : 1; k.box(tier > 1 ? 0x3a3f49 : 0x55636f, 1.14 * big, 0.5 * big, 0.74 * big, { y: 0.27 * big, r: 0.06 }); k.box(tier > 1 ? 0x4a505c : 0x687784, 1.18 * big, 0.2 * big, 0.78 * big, { y: 0.66 * big, r: 0.07 }); for (const s of [-1, 1]) { k.box(0x262e38, 0.12, 0.78 * big, 0.82 * big, { x: s * 0.42 * big, y: 0.4 * big, r: 0.03 }); k.box(0x262e38, 0.05, 0.08, 0.3, { x: s * 0.61 * big, y: 0.42 * big }); } k.box(0x262e38, 0.2, 0.18, 0.06, { y: 0.55 * big, z: 0.4 * big }); }
    b = k.geo(); boxes.set(key, b);
  }
  g.add(mesh(b)); const bar = (w: number, h: number, d: number, y: number, z = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), light); m.position.set(0, y, z); g.add(m); }; if (kind === 1) bar(0.12, 0.05, 0.02, 0.2, 0.26); else { const q = kind === 2 ? 1.25 : 1; bar(1.16 * q, 0.035, 0.76 * q, 0.54 * q); bar(0.1, 0.06, 0.02, 0.55 * q, 0.44 * q); }
  return { mesh: g, light };
}

/** 用独立的小渲染器给每把枪拍一张缩略图，供背包和 HUD 使用 */
export function gunIcons(ids: string[]): Record<string, string> {
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); r.setSize(192, 80); r.toneMapping = THREE.ACESFilmicToneMapping; const s = new THREE.Scene(), cam = new THREE.OrthographicCamera(-0.62, 0.62, 0.26, -0.26, 0.1, 10), out: Record<string, string> = {}; cam.position.set(-3, 0.5, 0); s.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 3)); const l = new THREE.DirectionalLight(0xffffff, 3); l.position.set(-3, 3, 1); s.add(l);
  for (const id of ids) { const p = gunParts(id), g = new THREE.Group(); g.add(mesh(p.body), mesh(p.mag)); const c = new THREE.Box3().setFromObject(g), m = c.getCenter(new THREE.Vector3()), z = c.max.z - c.min.z; g.position.copy(m).negate(); const h = new THREE.Group(); h.add(g); h.scale.setScalar(Math.min(1.12 / z, 1.3)); s.add(h); cam.lookAt(0, 0, 0); r.render(s, cam); out[id] = r.domElement.toDataURL(); s.remove(h); }
  r.dispose(); r.forceContextLoss(); return out;
}
