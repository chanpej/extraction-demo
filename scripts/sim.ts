/** 无画面 AI 对局：npm run sim -- 局数 难度。用来观察平衡，不属于游戏本体 */
import RAPIER from '@dimforge/rapier3d-compat';
import { Brain } from '../src/sim/bot';
import { MATCH } from '../src/sim/config';
import { HEROES, type HeroId } from '../src/sim/config';
import { newProfile } from '../src/sim/profile';
import type { S2C } from '../src/sim/protocol';
import { Room, type Member } from '../src/sim/room';
await RAPIER.init();
class Sim extends Room { protected over() { return !this.living.length; } }
const how2: Record<string, number> = {};
const games = Number(process.argv[2]) || 10, diff = Number(process.argv[3]) || 1, out: Record<string, number[]> = {}, kills: Record<string, number> = {}, agents: Record<string, number[]> = {}, augs: Record<string, number[]> = {}, how: Record<string, number> = {};
const push = (k: string, v: number) => (out[k] ??= []).push(v); let worst = 0, total = 0, n = 0, bytes = 0;
for (let g = 0; g < games; g++) {
  const room = new Sim('SIM', 'private'); room.opts = { mode: 'ffa', bots: 9, diff };
  const m: Member = { key: 'a', profile: newProfile(), online: true, offT: 0, agent: null, score: null, send: (x: S2C) => { bytes += JSON.stringify(x).length; if (x.t === 'over') how[x.reason.replace(/被 .* 击倒/, '被玩家击倒')] = (how[x.reason.replace(/被 .* 击倒/, '被玩家击倒')] ?? 0) + 1; if (x.t === 'gone' && x.how === 'dead') { const k = x.h ? HEROES[x.h as HeroId].name : '怪物/疯狂/超时'; kills[k] = (kills[k] ?? 0) + 1; } } };
  let ledger: typeof room.agents = []; room.join(m); room.start(); const me = m.agent!; me.brain = new Brain(room, me, diff); (room as unknown as { autoPick(a: unknown): void }).autoPick(me); let alive8 = 0;
  while ((room.phase as string) !== 'lobby' && room.living.length) { const t = performance.now(); ledger = room.agents.length ? room.agents : ledger; room.tick(); const d = performance.now() - t; worst = Math.max(worst, d); total += d; n++; if (MATCH.time - room.left > 240 && !alive8) alive8 = room.living.length; if (n % 3600 === 0) push('平均在场', room.living.length); if (!me.alive && (room.phase as string) === 'lobby') break; }
  push('时长秒', MATCH.time - room.left); push('4分钟存活', alive8); push('空投开启', 0);
  const ended = ledger; for (const a of ended) { if (a.state === 'dead') how2[a.killer ? '玩家' : '怪物/疯狂'] = (how2[a.killer ? '玩家' : '怪物/疯狂'] ?? 0) + 1; const w = a.state === 'out' ? 1 : 0; push('撤离率', w); push('带出价值', w ? a.value : 0); push('角色击杀', a.kills); push('怪物击杀', a.mons); push('结束理智', a.san); push('等级', a.level); (agents[a.f.hero] ??= []).push(a.kills); for (const x of a.augs) (augs[x] ??= []).push(a.kills); }
  room.dispose();
}
const avg = (a: number[]) => +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2);
console.log(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, avg(v)]))); console.log('带出价值>0 的分布', out['带出价值'].filter(v => v).sort((a, b) => a - b).join(' '));
console.log('死因', how2, '击倒者', kills, '主角结局', how); console.log('各角色平均击杀', Object.fromEntries(Object.entries(agents).map(([k, v]) => [k, avg(v)]))); console.log('契约持有者平均击杀', Object.entries(augs).map(([k, v]) => `${k}:${avg(v)}(${v.length})`).join(' '));
console.log(`每 tick 平均 ${(total / n).toFixed(2)}ms，最差 ${worst.toFixed(1)}ms；下行 ${(bytes / (n / 60) / 1024).toFixed(1)} KB/s`);
