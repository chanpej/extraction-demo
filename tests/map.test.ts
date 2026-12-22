import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { beforeAll, expect, it } from 'vitest';
import { buildMods } from '../src/sim/build';
import { Fighter, type Cmd } from '../src/sim/fighter';
import { FREE_KIT } from '../src/sim/items';
import { World, rockShape } from '../src/sim/world';

let w: World;
beforeAll(async () => { await RAPIER.init(); w = new World(); });
const cmd = (q: number, o: Partial<Cmd> = {}): Cmd => ({ q, x: 0, z: 0, a: 0, p: 0, b: 0, w: 0, r: 0, ...o });
it('出生点、撤离点、空投点都在空地上，且互相走得通', () => {
  const pts = [...w.spawns, ...w.extracts, ...w.dropSites]; for (const p of pts) expect(w.nav.isFree(p.x, p.z), JSON.stringify(p)).toBe(true);
  for (const p of pts) { const e = w.nav.path(w.spawns[0], p).at(-1); expect(!!e && Math.hypot(e.x - p.x, e.z - p.z) < 1.2, JSON.stringify([p, e])).toBe(true); }
});
it('每个地面物资箱都够得着', () => { const bad = w.loot.filter(l => l.y < 1).filter(l => { const a = w.approach(l), e = a && w.nav.path(w.spawns[0], a).at(-1); return !a || !e || Math.hypot(e.x - a.x, e.z - a.z) > 1; }); expect(bad).toEqual([]); });
it('高处的箱子都有支撑，不会悬空', () => { const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), bad = w.loot.filter(l => l.y > 0.5).filter(l => !w.ray(V(l.x, l.y - 0.02, l.z), V(0, -1, 0), 0.15)); expect(bad).toEqual([]); });
it('岩石网格没有无效顶点', () => { for (const r of w.rocks) expect(rockShape(r).position.every(Number.isFinite)).toBe(true); });
it('机兵区域可达', () => { const bad = w.mechZones.filter(z => { const e = w.nav.path(w.spawns[0], z.p).at(-1); return !e || Math.hypot(e.x - z.p.x, e.z - z.p.z) > 2.5; }); expect(bad).toEqual([]); });
it('弹跳板能把人送上高处', () => {
  const f = new Fighter(w, 'gale'), m = buildMods('gale', new Set(), {}, { pack: null });
  const res = w.pads.map(p => { f.reset(p.x, p.z, FREE_KIT, m); let q = 0, top = 0; for (let i = 0; i < 150; i++) { const r = f.step(cmd(++q)); top = Math.max(top, f.pos.y); if (r.landed) break; } return { pad: [p.x, p.z], y: +f.pos.y.toFixed(1), top: +top.toFixed(1), at: [+f.pos.x.toFixed(1), +f.pos.z.toFixed(1)] }; });
  f.dispose(); console.log(JSON.stringify(res)); for (const r of res) expect(r.y, JSON.stringify(r)).toBeGreaterThan(3.5);
});
it('坡道能走上去', () => {
  const f = new Fighter(w, 'gale'), m = buildMods('gale', new Set(), {}, { pack: null });
  for (const [x, z, a, y] of [[0.5, 5.7, -Math.PI / 2, 4], [-0.5, -5.7, Math.PI / 2, 4], [46.5, 44.5, 0, 3.6]] as const) { f.reset(x, z, FREE_KIT, m); let top = 0; for (let i = 0; i < 170; i++) { f.step(cmd(i + 1, { z: 1, a })); top = Math.max(top, f.pos.y); } expect(top, `${x},${z}`).toBeGreaterThan(y - 0.15); } f.dispose();
});
