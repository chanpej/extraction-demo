import { HEROES, HERO_IDS, JOBS, type HeroId, type JobId } from './config';
import { ITEMS, SHOP_ITEMS, buyPrice, isItem, valueOf } from './items';
import { TALENTS, levelNeed, unlocked, type Talents } from './build';
import { FACS, FAC_IDS, GOALS, GOAL_GIFT, GOAL_IDS, RECIPES, canPay, countOf, deals, findReward, goalPoints, goalReady, master, masterOf, nextCost, noFacs, noTally, sellPrice, spare, stashMax, type FacId, type Facs, type GoalId, type Tally } from './office';
import type { Op, Settle } from './protocol';

export interface Loadout { c: [string | null, string | null]; armor: string | null; pack: string | null; bag: string[]; r: string | null }
export interface Profile {
  name: string; money: number; stash: string[]; load: Loadout; hero: HeroId; level: number; xp: number; talents: Talents;
  raids: number; wins: number; kills: number; best: number;
  /** 事务所设施、各职业专精经验、累计数据、已领取的目标阶段、图鉴 */
  fac: Facs; mast: Partial<Record<HeroId, number>>; tally: Tally; got: Partial<Record<GoalId, number>>; seen: string[];
  /** 黑市特供：随机种子，以及第 n 次行动后那一批里买走了哪几件 */
  seed: number; deal: { n: number; got: number[] };
  /** 进图时带走的装备；服务器异常重启时原样退还 */
  escrow: Loadout | null;
}
export const BRING_MAX = 4;
const emptyLoad = (): Loadout => ({ c: [null, null], armor: null, pack: null, bag: [], r: null });
/** 还没起名字的人 */
export const NO_NAME = '无名调查员', NAME_MAX = 12;
export const newProfile = (): Profile => ({ name: NO_NAME, money: 800, stash: ['medkit', 'medkit', 'tonic', 'edge0'], load: emptyLoad(), hero: 'warden', level: 1, xp: 0, talents: {}, raids: 0, wins: 0, kills: 0, best: 0, fac: noFacs(), mast: {}, tally: noTally(), got: {}, seen: ['medkit', 'tonic', 'edge0'], seed: 1 + Math.floor(Math.random() * 2e9), deal: { n: 0, got: [] }, escrow: null });
export const pointsLeft = (p: Profile) => p.level - 1 + goalPoints(p) - Object.values(p.talents).reduce((a, b) => a + (b ?? 0), 0);
export const cleanName = (s: unknown) => [...String(s ?? '').replace(/[\p{C}\u115f\u1160\u2800\u3164\uffa0]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX).join('').trim() || NO_NAME; // 去掉看不见的字符；按字切，不会把表情切成半个

function store(p: Profile, ids: string[]) { for (const id of ids) { if (p.stash.length < stashMax(p)) p.stash.push(id); else p.money += sellPrice(p, id); } }
const loadItems = (l: Loadout) => [...l.c.filter(x => x !== null), ...(l.armor ? [l.armor] : []), ...(l.pack ? [l.pack] : []), ...(l.r ? [l.r] : []), ...l.bag];

/** 执行一次基地操作，返回错误信息或 null。只在服务器调用 */
export function applyOp(p: Profile, op: Op): string | null {
  const l = p.load, idx = (i: unknown, a: unknown[]) => typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < a.length;
  switch (op?.k) {
    case 'hero': if (!Object.hasOwn(HEROES, op.id)) return '无效的调查员'; p.hero = op.id; return null;
    case 'name': p.name = cleanName(op.name); return null;
    case 'buy': {
      if (!SHOP_ITEMS.includes(op.id)) return '商店没有这件物品'; const c = buyPrice(op.id);
      if (p.money < c) return '资金不足'; if (p.stash.length >= stashMax(p)) return '储藏室已满'; p.money -= c; p.stash.push(op.id); return null;
    }
    case 'sell': if (!idx(op.i, p.stash)) return '物品不存在'; p.money += sellPrice(p, p.stash.splice(op.i, 1)[0]); return null;
    case 'sellLoot': { const junk = new Set(spare(p)); for (const i of junk) p.money += sellPrice(p, p.stash[i]); p.stash = p.stash.filter((_, i) => !junk.has(i)); return null; } // 升级设施要用的会留下
    case 'equip': {
      if (!idx(op.i, p.stash)) return '物品不存在'; const id = p.stash[op.i], k = ITEMS[id].kind;
      if (k === 'loot') return '这件物品只能出售'; if ((k === 'med' || k === 'tonic') && l.bag.length >= BRING_MAX) return `最多携带 ${BRING_MAX} 件补给`;
      p.stash.splice(op.i, 1);
      if (k === 'charm') { const s = op.slot === 0 || op.slot === 1 ? op.slot : !l.c[0] ? 0 : !l.c[1] ? 1 : 0, old = l.c[s]; if (old) store(p, [old]); l.c[s] = id; }
      else if (k === 'relic') { if (l.r) store(p, [l.r]); l.r = id; } else if (k === 'armor' || k === 'pack') { if (l[k]) store(p, [l[k]!]); l[k] = id; } else l.bag.push(id);
      return null;
    }
    case 'unequip':
      if (op.slot === 'c0' || op.slot === 'c1') { const s = op.slot === 'c0' ? 0 : 1, old = l.c[s]; if (old) store(p, [old]); l.c[s] = null; } else if (op.slot === 'armor' || op.slot === 'pack') { if (l[op.slot]) store(p, [l[op.slot]!]); l[op.slot] = null; } else if (op.slot === 'r') { if (l.r) store(p, [l.r]); l.r = null; } else if (op.slot === 'bag' && idx(op.i, l.bag)) store(p, l.bag.splice(op.i!, 1)); else return '无效的栏位';
      return null;
    case 'talent': { const t = TALENTS.find(x => x.id === op.id); if (!t) return '无效的天赋'; if (pointsLeft(p) <= 0) return '没有可用的天赋点'; if ((p.talents[t.id] ?? 0) >= t.max) return '已经满级'; if (!unlocked(p.talents, t.id)) return '先在这一系的前几层多投几点'; p.talents[t.id] = (p.talents[t.id] ?? 0) + 1; return null; }
    case 'respec': p.talents = {}; return null;
    case 'build': { if (!Object.hasOwn(FACS, op.id)) return '没有这个设施'; const c = nextCost(p, op.id); if (!c) return '已经是最高级'; if (!canPay(p, c)) return '资金或材料不够'; p.money -= c.money; for (const [id, n] of Object.entries(c.mats)) for (let k = 0; k < n; k++) p.stash.splice(p.stash.indexOf(id), 1); p.fac[op.id]++; return null; }
    case 'craft': { const r = RECIPES.find(x => x.to === op.id); if (!r) return '没有这个配方'; if (p.fac.forge < r.lv) return `需要 ${r.lv} 级工坊`; if (countOf(p, r.from) < 2) return `储藏室里要有 2 件${ITEMS[r.from].name}`; if (p.money < r.money) return '资金不足'; p.money -= r.money; for (let k = 0; k < 2; k++) p.stash.splice(p.stash.indexOf(r.from), 1); p.stash.push(r.to); p.tally.craft++; find(p, [r.to]); return null; }
    case 'deal': { const d = idx(op.i, deals(p)) ? deals(p)[op.i] : null; if (!d) return '没有这件特供'; if (d.sold) return '已经买走了'; if (p.money < d.price) return '资金不足'; if (p.stash.length >= stashMax(p)) return '储藏室已满'; p.money -= d.price; p.stash.push(d.id); p.deal = { n: p.raids, got: [...(p.deal.n === p.raids ? p.deal.got : []), op.i] }; return null; }
    case 'claim': { if (!Object.hasOwn(GOALS, op.id)) return '没有这个目标'; if (!goalReady(p, op.id)) return '还没有达成'; const k = p.got[op.id] ?? 0; p.got[op.id] = k + 1; p.money += GOAL_GIFT[k].money; return null; }
    case 'auto': outfit(p); return null;
    case 'strip': { const l0 = p.load, all = loadItems(l0); if (p.stash.length + all.length > stashMax(p)) return '储藏室放不下'; p.load = emptyLoad(); p.stash.push(...all); return null; }
    default: return '未知操作';
  }
}

/** 一键配装：空位补上最好的，更好的换掉差的；遗物有利有弊，留给玩家自己选 */
function outfit(p: Profile) {
  const l = p.load, take = (kind: string, score: (id: string) => number, floor = -1) => { let best = -1, bs = floor; p.stash.forEach((id, i) => { if (ITEMS[id].kind === kind && score(id) > bs) { bs = score(id); best = i; } }); return best < 0 ? null : p.stash.splice(best, 1)[0]; }, power = (id: string) => ITEMS[id].power ?? 0, rank = (id: string) => ITEMS[id].rarity + (['mind', 'wind', 'heart', 'cog', 'edge'].indexOf(ITEMS[id].charm!) + 1) * 0.01; // 同品质时先选进攻类
  for (const k of ['armor', 'pack'] as const) { const old = l[k], got = take(k, power, old ? power(old) : -1); if (got) { l[k] = got; if (old) p.stash.push(old); } }
  for (const s of [0, 1] as const) { const old = l.c[s], got = take('charm', rank, old ? rank(old) : -1); if (got) { l.c[s] = got; if (old) p.stash.push(old); } }
  for (const k of ['med', 'tonic', 'med', 'med', 'tonic'] as const) { if (l.bag.length >= BRING_MAX) break; if (l.bag.filter(i => ITEMS[i].kind === k).length >= 2 && p.stash.some(i => ITEMS[i].kind === (k === 'med' ? 'tonic' : 'med'))) continue; const got = take(k, () => 1); if (got) l.bag.push(got); }
}
/** 图鉴：记下第一次得到的东西，返回新点亮的 */
function find(p: Profile, ids: readonly string[]) { const fresh = [...new Set(ids)].filter(i => !p.seen.includes(i)); p.seen.push(...fresh); return fresh; }

export function beginRaid(p: Profile): Loadout { const l = p.load; p.escrow = structuredClone(l); p.load = emptyLoad(); p.raids++; return l; }
export function refund(p: Profile) { if (!p.escrow) return; store(p, loadItems(p.escrow)); p.escrow = null; }
/** 委托赏金的倍率：学识加书房 */
export const payRate = (p: Pick<Profile, 'talents' | 'fac'>) => (1 + 0.15 * (p.talents.broker ?? 0)) * (p.fac.study >= 2 ? 1.25 : 1);
export interface RaidResult { win: boolean; kills: number; mons: number; hero?: HeroId; boss?: number; /** 保险匣保住的财物 */ kept?: string[]; gear: { c: [string | null, string | null]; armor: string | null; pack: string | null; r: string | null }; bag: string[]; time: number; jobs?: { id: JobId; ok: boolean }[] }
export function endRaid(p: Profile, r: RaidResult): Settle {
  const hero = r.hero ?? p.hero, was = masterOf(p, hero), kept = r.kept ?? [], brought = p.escrow?.r ?? null; p.escrow = null; p.kills += r.kills; p.tally.mons += r.mons; p.tally.boss += r.boss ?? 0;
  const value = r.win ? valueOf(r.bag) : 0, xp = Math.round(30 + r.kills * 60 + r.mons * 12 + value / 12 + (r.win ? 150 : 0) + Math.min(r.time, 480) / 8) + (r.win ? (r.jobs ?? []).reduce((s, j) => s + (j.ok ? JOBS[j.id].xp : 0), 0) : 0), from = p.level, bonus = r.win ? Math.round((r.jobs ?? []).reduce((s, j) => s + (j.ok ? JOBS[j.id].money : 0), 0) * payRate(p)) : 0; p.money += bonus; let fresh: string[] = [];
  if (r.win) {
    p.wins++; p.best = Math.max(p.best, value); p.load = { ...emptyLoad(), c: [...r.gear.c], armor: r.gear.armor, pack: r.gear.pack, r: r.gear.r };
    const meds = r.bag.filter(i => ITEMS[i].kind === 'med' || ITEMS[i].kind === 'tonic').slice(0, BRING_MAX), rest = [...r.bag]; for (const m of meds) rest.splice(rest.indexOf(m), 1);
    p.load.bag = meds; store(p, rest); const all = [...r.bag, ...loadItems({ ...p.load, bag: [] })]; fresh = find(p, all); p.tally.earned += value; p.tally.jobs += (r.jobs ?? []).filter(j => j.ok).length; p.tally.relics += all.filter(i => ITEMS[i].kind === 'relic').length - +(!!brought && all.includes(brought)); // 自己带进去的不算
  } else { store(p, kept); fresh = find(p, kept); }
  const found = findReward(fresh); p.money += found; p.mast[hero] = (p.mast[hero] ?? 0) + xp;
  p.xp += xp; while (p.xp >= levelNeed(p.level)) { p.xp -= levelNeed(p.level); p.level++; }
  return { xp, level: p.level, levels: p.level - from, money: value, jobs: r.jobs ?? [], bonus, fresh, found, kept, hero, from: was, ...master(p.mast[hero]) };
}

/** 从存储读出的数据做一次清洗，旧存档或损坏字段回落到默认值 */
export function sanitize(raw: unknown): Profile {
  const b = newProfile(), d = (raw && typeof raw === 'object' ? raw : {}) as Partial<Profile>, ids = (a: unknown) => (Array.isArray(a) ? a.filter(isItem) : []);
  for (const k of ['money', 'level', 'xp', 'raids', 'wins', 'kills', 'best'] as const) if (Number.isFinite(d[k])) b[k] = Math.max(k === 'level' ? 1 : 0, d[k]!);
  const lo = (l: Partial<Loadout> | null | undefined): Loadout => { const e = emptyLoad(); if (!l) return e; const c = Array.isArray(l.c) ? l.c : []; return { c: [0, 1].map(i => (isItem(c[i]) && ITEMS[c[i]].kind === 'charm' ? c[i] : null)) as Loadout['c'], armor: isItem(l.armor) && ITEMS[l.armor].kind === 'armor' ? l.armor : null, pack: isItem(l.pack) && ITEMS[l.pack].kind === 'pack' ? l.pack : null, bag: ids(l.bag).slice(0, BRING_MAX), r: isItem(l.r) && ITEMS[l.r].kind === 'relic' ? l.r : null }; };
  const num = (o: unknown, k: string, max = 1e9) => { const v = (o as Record<string, unknown> | undefined)?.[k]; return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0; };
  for (const f of FAC_IDS) b.fac[f as FacId] = num(d.fac, f, FACS[f].cost.length); for (const h of HERO_IDS) { const x = num(d.mast, h); if (x) b.mast[h] = x; } for (const k of Object.keys(b.tally) as (keyof Tally)[]) b.tally[k] = num(d.tally, k); for (const g of GOAL_IDS) { const n = num(d.got, g, 4); if (n) b.got[g] = n; }
  if (num(d, 'seed', 2e9)) b.seed = num(d, 'seed', 2e9); if (d.deal && Array.isArray(d.deal.got)) b.deal = { n: num(d.deal, 'n'), got: d.deal.got.filter(i => Number.isInteger(i)).slice(0, 5) };
  if (d.stash) b.stash = ids(d.stash).slice(0, stashMax(b)); b.load = lo(d.load); b.escrow = d.escrow ? lo(d.escrow) : null; if (d.name) b.name = cleanName(d.name);
  if (d.hero && Object.hasOwn(HEROES, d.hero)) b.hero = d.hero;
  if (d.talents && typeof d.talents === 'object') for (const t of TALENTS) { const n = d.talents[t.id]; if (Number.isInteger(n)) b.talents[t.id] = Math.max(0, Math.min(t.max, n!)); }
  if (pointsLeft(b) < 0 || TALENTS.some(t => b.talents[t.id] && !unlocked(b.talents, t.id))) b.talents = {}; // 学识树改过层级，不合规的整棵退回，点数不丢
  b.seen = [...new Set(d.seen ? ids(d.seen) : [...b.seen, ...b.stash, ...loadItems(b.load)])]; return b;
}
