import { HEROES, type HeroId } from './config';
import { ITEMS, buyPrice, valueOf } from './items';
import type { Profile } from './profile';

/** 局外养成的规则：事务所设施、工坊、黑市特供、职业专精、长期目标与图鉴。只有纯函数，客户端用来显示，服务器用来判定 */

// ---------- 设施 ----------
export type FacId = 'vault' | 'safe' | 'clinic' | 'market' | 'forge' | 'study';
export interface Cost { money: number; mats: Record<string, number> }
/** fx 从 0 级开始，每级一句话 */
export const FACS: Record<FacId, { name: string; icon: string; desc: string; fx: string[]; cost: Cost[] }> = {
  vault: { name: '储藏室', icon: '🗄️', desc: '架子越多，能攒下的东西越多', fx: ['存放 60 件', '存放 75 件', '存放 90 件', '存放 110 件', '存放 140 件'], cost: [{ money: 400, mats: { gear: 3 } }, { money: 1200, mats: { goblet: 2 } }, { money: 3000, mats: { watch: 2, gear: 4 } }, { money: 7000, mats: { idol: 2 } }] },
  safe: { name: '保险匣', icon: '🔐', desc: '死在雾里时，自动替你保住最值钱的财物（不含装备）', fx: ['没有保险匣', '保住 1 格财物', '保住 2 格财物', '保住 3 格财物'], cost: [{ money: 900, mats: { gear: 2, watch: 1 } }, { money: 3200, mats: { watch: 2, idol: 1 } }, { money: 8500, mats: { pearl: 1, heartbox: 1 } }] },
  clinic: { name: '医务室', icon: '⚕️', desc: '每次启程免费配发补给，不占携带栏位', fx: ['没有配发', '急救包 ×1', '急救包 ×1、镇定剂 ×1', '急救包 ×2、镇定剂 ×1'], cost: [{ money: 350, mats: { candle: 2 } }, { money: 1300, mats: { goblet: 1, candle: 3 } }, { money: 3600, mats: { page: 2 } }] },
  market: { name: '黑市人脉', icon: '🤝', desc: '每次行动回来，黑市会换一批打折的特供', fx: ['1 件特供，九折', '2 件特供，八八折', '3 件特供，八五折，可能有诡秘品', '4 件特供，八二折，可能有禁忌遗物', '5 件特供，七八折，可能有禁忌品'], cost: [{ money: 500, mats: { goblet: 1 } }, { money: 1600, mats: { watch: 1, page: 1 } }, { money: 4200, mats: { idol: 1 } }, { money: 9000, mats: { pearl: 1, idol: 1 } }] },
  forge: { name: '工坊', icon: '🔨', desc: '把两件同样的装备合成更好的一件', fx: ['还不能合成', '合成稀有品', '合成诡秘品', '合成禁忌品'], cost: [{ money: 600, mats: { gear: 4 } }, { money: 2200, mats: { gear: 6, watch: 1 } }, { money: 6500, mats: { page: 2, heartbox: 1 } }] },
  study: { name: '书房', icon: '📚', desc: '线索越多，能同时接的委托越多', fx: ['每局 2 条委托', '每局 3 条委托', '每局 3 条委托，赏金 +25%'], cost: [{ money: 800, mats: { page: 1, candle: 2 } }, { money: 4000, mats: { page: 3, idol: 1 } }] },
};
export const FAC_IDS = Object.keys(FACS) as FacId[];
export type Facs = Record<FacId, number>;
export const noFacs = (): Facs => ({ vault: 0, safe: 0, clinic: 0, market: 0, forge: 0, study: 0 });
export const stashMax = (p: Pick<Profile, 'fac'>) => [60, 75, 90, 110, 140][p.fac.vault];
export const safeRoom = (p: Pick<Profile, 'fac'>) => p.fac.safe;
export const supplies = (p: Pick<Profile, 'fac'>) => [[], ['medkit'], ['medkit', 'tonic'], ['medkit', 'medkit', 'tonic']][p.fac.clinic];
export const jobCount = (p: Pick<Profile, 'fac'>) => (p.fac.study ? 3 : 2);
export const countOf = (p: Pick<Profile, 'stash'>, id: string) => p.stash.reduce((n, x) => n + +(x === id), 0);
export const nextCost = (p: Pick<Profile, 'fac'>, f: FacId): Cost | null => FACS[f].cost[p.fac[f]] ?? null;
export const canPay = (p: Pick<Profile, 'money' | 'stash'>, c: Cost) => p.money >= c.money && Object.entries(c.mats).every(([id, n]) => countOf(p, id) >= n);
/** 下一级设施要用到的财物，以及最多要留几件；一键出售时会替玩家留着 */
export function wanted(p: Pick<Profile, 'fac'>): Record<string, number> { const w: Record<string, number> = {}; for (const f of FAC_IDS) for (const [id, n] of Object.entries(nextCost(p, f)?.mats ?? {})) w[id] = Math.max(w[id] ?? 0, n); return w; }
export const wantedBy = (p: Pick<Profile, 'fac'>, id: string) => FAC_IDS.filter(f => nextCost(p, f)?.mats[id]);
/** 除去要留的，能放心卖掉的财物在仓库里的位置 */
export function spare(p: Pick<Profile, 'fac' | 'stash'>): number[] { const keep = wanted(p); return p.stash.flatMap((id, i) => { if (ITEMS[id].kind !== 'loot') return []; if (keep[id] > 0) { keep[id]--; return []; } return [i]; }); }
/** 保险匣装得下的最值钱的财物 */
export function salvage(room: number, bag: readonly string[]): string[] { const out: string[] = []; for (const id of [...bag].filter(i => ITEMS[i].kind === 'loot').sort((a, b) => ITEMS[b].value - ITEMS[a].value)) if (ITEMS[id].size <= room) { room -= ITEMS[id].size; out.push(id); } return out; }

// ---------- 工坊 ----------
export interface Recipe { to: string; from: string; money: number; lv: number }
export const RECIPES: Recipe[] = [
  ...['edge', 'cog', 'heart', 'mind', 'wind'].flatMap(c => [200, 500, 1200].map((money, r) => ({ from: c + r, to: c + (r + 1), money, lv: r + 1 }))),
  { from: 'armor1', to: 'armor2', money: 250, lv: 1 }, { from: 'pack1', to: 'pack2', money: 500, lv: 2 }, { from: 'armor2', to: 'armor3', money: 700, lv: 2 },
];

// ---------- 黑市特供 ----------
const OFF = [0.1, 0.12, 0.15, 0.18, 0.22], TOP = [1, 1, 2, 2, 3];
export interface Deal { id: string; price: number; off: number; sold: boolean }
/** 由存档的随机种子和出击次数决定，同一批次刷新网页也不会变 */
export function deals(p: Pick<Profile, 'seed' | 'raids' | 'fac' | 'deal'>): Deal[] {
  const lv = p.fac.market; let s = (p.seed * 31 + p.raids * 7919 + 17) % 2147483647 || 1; const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647; for (let i = 0; i < 5; i++) rnd();
  const pool = Object.values(ITEMS).filter(d => (d.kind === 'charm' || d.kind === 'armor' || d.kind === 'pack') && d.rarity >= 1 && d.rarity <= TOP[lv]).map(d => d.id), relics = Object.values(ITEMS).filter(d => d.kind === 'relic').map(d => d.id), out: string[] = [];
  for (let i = 0; i <= lv; i++) { const from = lv >= 3 && i === 0 && rnd() < 0.4 ? relics : pool, id = from[Math.floor(rnd() * from.length)]; if (out.includes(id)) { i--; continue; } out.push(id); }
  return out.map((id, i) => ({ id, off: OFF[lv], price: Math.round((buyPrice(id) * (1 - OFF[lv])) / 10) * 10, sold: p.deal.n === p.raids && p.deal.got.includes(i) }));
}

// ---------- 职业专精 ----------
export const MASTER_MAX = 10, masterNeed = (lv: number) => 400 + lv * 300;
export function master(xp = 0): { lv: number; have: number; need: number } { let lv = 1; while (lv < MASTER_MAX && xp >= masterNeed(lv)) xp -= masterNeed(lv++); return { lv, have: lv === MASTER_MAX ? 0 : xp, need: masterNeed(lv) }; }
/** 每一级给什么；效果在 buildMods 和 Room 里生效 */
export const MASTER_GIFT: Record<number, { icon: string; text: string }> = {
  2: { icon: '❤️', text: '最大生命 +5' }, 3: { icon: '🎖️', text: '称号「学徒」' }, 4: { icon: '💨', text: '位移冷却 -3%' }, 5: { icon: '🎖️', text: '称号「行家」，名字变金色' }, 6: { icon: '❤️', text: '最大生命再 +5' }, 7: { icon: '✨', text: '技能冷却 -3%' }, 8: { icon: '🎖️', text: '称号「宿将」' }, 9: { icon: '🔆', text: '开局大招充能 +10%' }, 10: { icon: '👑', text: '称号「宗师」，每局多换 1 次契约' },
};
export const titleOf = (lv: number) => (lv >= 10 ? '宗师' : lv >= 8 ? '宿将' : lv >= 5 ? '行家' : lv >= 3 ? '学徒' : '');
export const masterOf = (p: Pick<Profile, 'mast'>, h: HeroId) => master(p.mast[h]).lv;

// ---------- 长期目标 ----------
export interface Tally { mons: number; boss: number; jobs: number; relics: number; earned: number; craft: number }
export const noTally = (): Tally => ({ mons: 0, boss: 0, jobs: 0, relics: 0, earned: 0, craft: 0 });
export type GoalId = 'wins' | 'mons' | 'kills' | 'jobs' | 'relics' | 'earned' | 'best' | 'boss' | 'craft' | 'codex' | 'build' | 'master';
export const GOALS: Record<GoalId, { name: string; icon: string; desc: string; need: [number, number, number, number]; at: (p: Profile) => number; money?: boolean }> = {
  wins: { name: '生还者', icon: '⚓', desc: '成功撤离的次数', need: [1, 5, 15, 40], at: p => p.wins }, mons: { name: '驱魔人', icon: '🐙', desc: '放逐的怪物', need: [20, 100, 300, 800], at: p => p.tally.mons }, kills: { name: '竞争者', icon: '⚔️', desc: '击倒的对手', need: [1, 10, 30, 80], at: p => p.kills },
  jobs: { name: '可靠的人', icon: '📋', desc: '完成并领赏的委托', need: [2, 10, 30, 80], at: p => p.tally.jobs }, relics: { name: '禁忌收藏家', icon: '🗝️', desc: '带出的禁忌遗物', need: [1, 5, 12, 30], at: p => p.tally.relics }, earned: { name: '古董商', icon: '💰', desc: '带出东西的总价值', need: [5000, 30000, 100000, 300000], at: p => p.tally.earned, money: true },
  best: { name: '满载而归', icon: '🏆', desc: '单局带出的最高价值', need: [2000, 5000, 8000, 12000], at: p => p.best, money: true }, boss: { name: '弑神者', icon: '👁️', desc: '放逐的修格斯', need: [1, 3, 8, 20], at: p => p.tally.boss }, craft: { name: '工匠', icon: '🔨', desc: '在工坊合成的次数', need: [1, 5, 15, 30], at: p => p.tally.craft },
  codex: { name: '博物学家', icon: '📖', desc: '图鉴里点亮的条目', need: [8, 18, 30, 42], at: p => p.seen.length }, build: { name: '体面的事务所', icon: '🏛️', desc: '设施的总等级', need: [3, 8, 14, 19], at: p => FAC_IDS.reduce((s, f) => s + p.fac[f], 0) }, master: { name: '术业专攻', icon: '🎖️', desc: '最高的一项职业专精', need: [3, 5, 8, 10], at: p => Math.max(...(Object.keys(HEROES) as HeroId[]).map(h => masterOf(p, h))) },
};
export const GOAL_IDS = Object.keys(GOALS) as GoalId[];
/** 四个阶段的奖励；后两个阶段还给 1 点学识 */
export const GOAL_GIFT = [{ money: 300, point: 0 }, { money: 900, point: 0 }, { money: 2000, point: 1 }, { money: 5000, point: 1 }];
export const goalReady = (p: Profile, g: GoalId) => { const k = p.got[g] ?? 0; return k < 4 && GOALS[g].at(p) >= GOALS[g].need[k]; };
export const goalPoints = (p: Pick<Profile, 'got'>) => GOAL_IDS.reduce((s, g) => { for (let i = 0; i < (p.got[g] ?? 0); i++) s += GOAL_GIFT[i].point; return s; }, 0);

// ---------- 图鉴 ----------
/** 第一次把某样东西带出来的奖金，按品质 */
export const FIND = [30, 80, 200, 500];
export const findReward = (ids: readonly string[]) => ids.reduce((s, i) => s + FIND[ITEMS[i].rarity], 0);

// ---------- 出售 ----------
export const sellPrice = (p: Pick<Profile, 'talents'>, id: string) => Math.round(ITEMS[id].value * (1 + 0.04 * (p.talents.appraise ?? 0)));
export const sellAll = (p: Pick<Profile, 'talents'>, ids: readonly string[]) => (p.talents.appraise ? ids.reduce((s, i) => s + sellPrice(p, i), 0) : valueOf(ids));
