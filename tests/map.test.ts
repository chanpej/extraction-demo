import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { beforeAll, expect, it } from 'vitest';
import { buildMods } from '../src/sim/build';
import { Fighter, type Cmd } from '../src/sim/fighter';
import { World } from '../src/sim/world';

let w: World;
beforeAll(async () => { await RAPIER.init(); w = new World(); });
const cmd = (q: number, o: Partial<Cmd> = {}): Cmd => ({ q, x: 0, z: 0, a: 0, p: 0, b: 0, r: 0, ...o }), V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const bare = { pack: null, c: [null, null] as [null, null] };
it('出生点、撤离点、降临点都在空地上，且互相走得通', () => {
  const pts = [...w.spawns, ...w.extracts, ...w.dropSites], bad = pts.filter(p => { const e = w.nav.path(w.spawns[0], p).at(-1); return !w.nav.isFree(p.x, p.z) || (p !== w.spawns[0] && (!e || Math.hypot(e.x - p.x, e.z - p.z) > 1.2)); }); expect(bad).toEqual([]);
});
it('每个箱子都够得着', () => { const bad = w.loot.filter(l => l.y < 1).filter(l => { const a = w.approach(l), e = a && w.nav.path(w.spawns[0], a).at(-1); return !a || !e || Math.hypot(e.x - a.x, e.z - a.z) > 1; }); expect(bad).toEqual([]); console.log('箱子', w.loot.length, '灯', w.lamps.length, '构件', w.parts.length, '道具', w.props.length, '巢穴', w.lairs.length); });
it('室外不空旷：绝大多数位置 4 米内有掩体', () => { let n = 0, bare = 0; for (let x = -113; x < 114; x += 3) for (let z = -113; z < 93; z += 3) { if (!w.nav.isFree(x, z) || w.ray(V(x, 1, z), V(0, 1, 0), 40)) continue; n++; let best = 9; for (let i = 0; i < 20; i++) { const a = i * 0.314; best = Math.min(best, w.ray(V(x, 0.95, z), V(Math.cos(a), 0, Math.sin(a)), 9)?.t ?? 9); } if (best > 4) bare++; } expect(bare / n).toBeLessThan(0.1); });
it('怪物巢穴可达', () => { const bad = w.lairs.filter(z => { const q = w.nav.randomNear(z.p.x, z.p.z, 0, z.r), e = q && w.nav.path(w.spawns[0], q).at(-1); return !q || !e || Math.hypot(e.x - q.x, e.z - q.z) > 2.5; }); expect(bad).toEqual([]); });
it('街道贯通：每条街从头走到尾都不被堵死', () => { for (const { a, b } of w.roads) { const s = w.nav.randomNear(a[0], a[1], 0, 6)!, g = w.nav.randomNear(b[0], b[1], 0, 6)!; let len = 0, p = s; for (const q of w.nav.path(s, g)) { len += Math.hypot(q.x - p.x, q.z - p.z); p = q; } expect(Math.hypot(p.x - g.x, p.z - g.z), JSON.stringify([a, b])).toBeLessThan(1.5); expect(len).toBeLessThan(Math.hypot(a[0] - b[0], a[1] - b[1]) * 1.35); } });
it('路灯照亮地面，暗巷保持黑暗', () => { const l = w.lamps.find(x => x.street)!; expect(w.lit(l.x, l.z)).toBe(true); let n = 0, dark = 0; for (let x = -110; x < 110; x += 3) for (let z = -110; z < 88; z += 3) if (w.nav.isFree(x, z)) { n++; if (!w.lit(x, z)) dark++; } console.log('黑暗占比', (dark / n).toFixed(2)); expect(dark / n).toBeGreaterThan(0.3); expect(dark / n).toBeLessThan(0.8); });
it('蒸汽井能把人送上屋顶', () => {
  const f = new Fighter(w, 'warden'), m = buildMods('warden', new Set(), {}, bare);
  const res = w.pads.map(p => { f.reset(p.x, p.z, m); let q = 0, top = 0; for (let i = 0; i < 220; i++) { const r = f.step(cmd(++q)); top = Math.max(top, f.pos.y); if (r.landed && f.pos.y > 1) break; } return { pad: [p.x, p.z], y: +f.pos.y.toFixed(1), top: +top.toFixed(1), at: [+f.pos.x.toFixed(1), +f.pos.z.toFixed(1)] }; });
  for (const r of res) { expect(r.y, JSON.stringify(r)).toBeGreaterThan(3.5); const box = w.loot.find(l => l.y > 3.5 && Math.hypot(l.x - r.at[0], l.z - r.at[1]) < 8)!; expect(box, JSON.stringify(r)).toBeTruthy(); expect(box.tier).toBe(2); // 屋顶上有箱子，而且从落点走得过去
    f.teleport(r.at[0], r.y + 0.02, r.at[1]); for (let i = 1; i < 150 && Math.hypot(f.pos.x - box.x, f.pos.z - box.z) > 1.6; i++) f.step(cmd(i, { z: 1, a: Math.atan2(-(box.x - f.pos.x), -(box.z - f.pos.z)) })); expect(Math.hypot(f.pos.x - box.x, f.pos.y - box.y, f.pos.z - box.z)).toBeLessThan(2.2); } f.dispose();
});
it('能走进教堂正门，也能从码头落水', () => {
  const f = new Fighter(w, 'warden'), m = buildMods('warden', new Set(), {}, bare); f.reset(0, -36, m); for (let i = 1; i < 260; i++) f.step(cmd(i, { z: 1 })); expect(f.pos.z).toBeLessThan(-50); expect(w.sees(V(0, 1.6, -40), V(0, 1.6, -58))).toBe(true);
  f.reset(10, 90, m); for (let i = 1; i < 200; i++) f.step(cmd(i, { z: 1, a: Math.PI })); expect(f.pos.y).toBeLessThan(-2.5); const q = w.shore(f.pos); expect(w.nav.isFree(q.x, q.z)).toBe(true); f.dispose();
});
it('亮着的街灯才算安全区，坏灯不算', () => { const poles = w.props.filter(p => p.m === 'street_lamp_01'); expect(poles.some(p => p.off)).toBe(true); for (const p of poles) expect(w.lamps.some(l => l.street && l.x === p.x && l.z === p.z), JSON.stringify(p)).toBe(!p.off); });
