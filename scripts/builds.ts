/** 构建强度测试：npm run builds。站桩打靶，比较单张契约、成套流派与搭档合击的实际输出 */
import RAPIER from '@dimforge/rapier3d-compat';
import { Brain } from '../src/sim/bot';
import { AUGMENTS, GROW, type AugId, type Augment } from '../src/sim/build';
import { HEROES, HERO_IDS, type HeroId } from '../src/sim/config';
import { BTN } from '../src/sim/fighter';
import { Monster } from '../src/sim/monster';
import { newProfile } from '../src/sim/profile';
import { Room, type Member } from '../src/sim/room';
await RAPIER.init(); const X = 44, Z = 60; let reacts = 0;
/** 12 秒内对三只靶子的总输出（每秒）。主目标在正前方，另外两只在两侧 2.6 米 */
function dps(hero: HeroId, augs: AugId[], level = 1, mate: HeroId | null = null) {
  reacts = 0; const m: Member = { key: 'a', profile: { ...newProfile(), hero }, online: true, offT: 0, agent: null, score: null, send: x => { if (x.t === 'react' && x.me) reacts++; } }, room = new Room('D', 'solo'); room.opts = { mode: 'ffa', bots: 0, diff: 1 }; room.mate = mate; room.join(m); room.start(); const R = room as unknown as Record<string, (...a: unknown[]) => unknown>; R.director = R.escort = () => undefined; for (let i = 0; i < 100; i++) room.tick();
  const a = m.agent!, spot = room.world.dropSites[0]; a.level = level; augs.forEach(x => a.augs.add(x)); R.rebuild(a); const x0 = spot.x, z0 = spot.z, melee = HEROES[hero].melee, far = melee ? 2.2 : 6; a.f.teleport(x0, 0.02, z0); const b = room.agents.find(q => q !== a); if (b) { b.level = level; R.rebuild(b); b.f.teleport(x0 + 1.5, 0.02, z0 + 0.5); }
  const T = [0, -2.6, 2.6].map((o, i) => { const t = new Monster(9000 + i, 'brute', { x: x0 + o, z: z0 - far }, { x: x0 + o, z: z0 - far }, 0, 1e4, 0); t.update = () => {}; return t; }); room.monsters = T; const h0 = T[0].hp; let q = a.lastQ, sum = 0;
  for (let i = 0; i < 720; i++) { T.forEach((t, k) => { t.pos.set(x0 + [0, -2.6, 2.6][k], 0, z0 - far); }); a.san = 80; a.hp = a.f.mods.hp; const o = melee ? 0 : Math.sin(i / 40) * 0.01; room.handle(m, { t: 'cmd', c: { q: ++q, x: 0, z: 0, a: o, p: -0.08, b: BTN.fire | (i % 90 === 0 ? BTN.skill : 0), r: room.time } }); room.tick(); a.f.teleport(x0, 0.02, z0); a.f.rootT = 0; if (b && b.brain) b.f.teleport(x0 + 1.5, 0.02, z0 + 0.5); void Brain; }
  sum = T.reduce((s, t) => s + h0 - t.hp, 0); room.dispose(); return sum / 12;
}
void X; void Z; const all = AUGMENTS as readonly Augment[], P = (v: number) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`;
for (const h of HERO_IDS) {
  const base = dps(h, []), rows = all.filter(a => !a.hero || a.hero === h).map(a => [a, dps(h, [a.id]) / base - 1] as const).sort((x, y) => y[1] - x[1]); console.log(`\n${HEROES[h].name} 开局每秒 ${base.toFixed(0)}；单张：${rows.filter(r => r[1] > 0.05).map(r => `${r[0].name}${P(r[1])}`).join(' ')}（其余 ${rows.filter(r => r[1] <= 0.05).length} 张为生存、机动或条件触发）`);
  const wake = all.filter(a => a.hero === h).map(a => a.id), S: Record<string, AugId[]> = { 血祭: ['leech', 'execute', 'moon', 'glass'], 炉火: ['cinder', 'kindle', 'wildfire', 'boom'], 深渊: ['hex', 'abyss', 'chain', 'tentacle'], 汽轮: ['rapid', 'cool', 'frost', 'pressure'] };
  for (const [n, l] of Object.entries(S)) { const steps = [[wake[0]], [wake[0], l[0]], [wake[0], l[0], l[1]], [wake[0], ...l.slice(0, 3)], [wake[0], ...l]].map((x, i) => { const d = dps(h, x, i + 1); return `${d.toFixed(0)}(反应${reacts})`; }); console.log(`  走${n}：${steps.join(' → ')}`); }
  console.log(`  带搭档（同等级 ${GROW.skillAt}）：${HERO_IDS.map(o => { const d = dps(h, [wake[0]], 2, o); return `${HEROES[o].name} ${d.toFixed(0)}(合击${reacts})`; }).join('  ')}`);
}
