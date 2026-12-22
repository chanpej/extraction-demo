/** 试玩统计：让 AI 像新手一样玩单人局，量节奏是否合适。npm run playtest -- 局数 难度 [机器人数] [raw|time|table] [代打水平]。
 * 代打水平与难度无关（默认 1），否则难度越高代打也越强，会把差距抵消掉 */
import RAPIER from '@dimforge/rapier3d-compat';
import { Brain } from '../src/sim/bot';
import { HERO_IDS, MATCH } from '../src/sim/config';
import { newProfile } from '../src/sim/profile';
import type { S2C } from '../src/sim/protocol';
import { Room, type Member } from '../src/sim/room';
await RAPIER.init();
const who: string[] = []; let from = { x: 0, z: 0 };
const N = Number(process.argv[2]) || 12, diff = Number(process.argv[3] ?? 0), skill = Number(process.argv[6] ?? 1), rows: Record<string, number | string>[] = [], sum: Record<string, number[]> = {}, push = (k: string, v: number) => { if (Number.isFinite(v)) (sum[k] ??= []).push(v); };
for (let g = 0; g < N; g++) {
  const began = performance.now(), room = new Room('PLAY', 'solo'), hero = HERO_IDS[g % HERO_IDS.length]; room.opts = { mode: 'ffa', bots: Number(process.argv[4] ?? 6), diff }; let first = NaN, hitAt = -99, fights = 0, busy = 0, hurt = 0, near = NaN, end = '', win = 0, value = 0, seen = false;
  const t = () => MATCH.time - room.left, contact = () => { const n = t(); if (Number.isNaN(first)) { first = n; const me = m.agent!, near = [...room.monsters.map(q => ({ k: `${q.kind}/${q.state}`, d: q.pos.distanceTo(me.f.pos) })), ...room.living.filter(a => a !== me).map(a => ({ k: 'AI', d: a.f.pos.distanceTo(me.f.pos) }))].sort((a, b) => a.d - b.d)[0]; who.push(`${n.toFixed(0)}s ${near?.k} ${near?.d.toFixed(0)}m 走了${Math.hypot(me.f.pos.x - from.x, me.f.pos.z - from.z).toFixed(0)}m`); } if (n - hitAt > 8) fights++; hitAt = n; };
  const m: Member = { key: 'a', profile: { ...newProfile(), hero }, online: true, offT: 0, agent: null, score: null, send: (x: S2C) => { if (x.t === 'hit' && x.hits.some(h => h[4] !== 4)) contact(); if (x.t === 'hurt') { contact(); hurt += x.n; } if (x.t === 'over') { end = x.reason; win = +x.win; value = x.items.length; } } };
  (room as unknown as { snapshot(): void }).snapshot = () => { /* 统计用不到画面快照，省一半时间 */ }; room.join(m); room.start(); const me = m.agent!; from = { x: me.f.pos.x, z: me.f.pos.z }; me.brain = new Brain(room, me, skill); (room as unknown as { autoPick(a: unknown): void }).autoPick(me); const san: number[] = [], mins: number[] = [], jobs = me.jobs; let ticks = 0, relic = NaN, stalked = 0, watch = false;
  while (me.alive && (room.phase as string) !== 'lobby') { room.tick(); if ((room.phase as string) !== 'play') continue; ticks++; if (!seen && ticks % 10 === 0 && room.monsters.some(q => q.pos.distanceTo(me.f.pos) < 24)) { seen = true; near = t(); } if (t() - hitAt < 4) { busy++; mins[Math.floor(t() / 60)] = (mins[Math.floor(t() / 60)] ?? 0) + 1; } if (Number.isNaN(relic) && me.gear.r) relic = t(); const w = room.monsters.some(q => q.state === 'stalk' && q.target === me.id); if (w && !watch) stalked++; watch = w; if (ticks % 3600 === 0) san.push(Math.round(me.san)); }
  const s = ticks / 60; if (process.argv[5] === 'time') console.log(`${s.toFixed(0)} 秒对局，每步 ${((performance.now() - began) / ticks).toFixed(2)} ms`); rows.push({ 角色: hero, 秒: Math.round(s), 先见怪: Math.round(near), 首战: Math.round(first), 交手: fights, 战斗占比: +(busy / ticks).toFixed(2), 每分受伤: Math.round(hurt / (s / 60)), 理智: san.join(' '), 放逐: me.mons, 击倒: me.kills, 等级: me.level, 结局: end }); for (let i = 0; i < Math.floor(s / 60); i++) push(`第${i + 1}分钟战斗%`, ((mins[i] ?? 0) / 3600) * 100); push('拿到遗物时间', relic); push('拿到遗物率', +!Number.isNaN(relic)); push('被跟踪次数', stalked); push('完成委托', jobs.filter(j => j.done).length); push('存活秒', s); push('先见怪', near); push('首战', first); push('每分钟交手', fights / (s / 60)); push('战斗占比', busy / ticks); push('每分受伤', hurt / (s / 60)); push('撤离率', win); push('放逐', me.mons); push('等级', me.level); push('终局理智', me.san); push('带出件数', win ? value : NaN); room.dispose();
}
if (process.argv[5] === 'table') console.table(rows); console.log(Object.fromEntries(Object.entries(sum).map(([k, v]) => { const a = [...v].sort((x, y) => x - y); return [k, `均值 ${(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2)}  中位 ${a[a.length >> 1].toFixed(2)}`]; })));
if (process.argv[5] === 'raw') console.log(rows.map(r => `END ${r.结局} ${r.秒}`).join('\n')); if (process.argv[5] === 'raw') console.log(`RAW${JSON.stringify(sum)}`);
if (process.argv[5] === 'time') console.log(who.join('\n'));
