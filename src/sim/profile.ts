import { HEROES, JOBS, type HeroId, type JobId } from './config';
import { ITEMS, SHOP_ITEMS, buyPrice, isItem, valueOf } from './items';
import { TALENTS, levelNeed, type Talents } from './build';
import type { Op, Settle } from './protocol';

export interface Loadout { c: [string | null, string | null]; armor: string | null; pack: string | null; bag: string[]; r: string | null }
export interface Profile {
  name: string; money: number; stash: string[]; load: Loadout; hero: HeroId; level: number; xp: number; talents: Talents;
  raids: number; wins: number; kills: number; best: number;
  /** 进图时带走的装备；服务器异常重启时原样退还 */
  escrow: Loadout | null;
}
export const STASH_MAX = 60, BRING_MAX = 4;
const emptyLoad = (): Loadout => ({ c: [null, null], armor: null, pack: null, bag: [], r: null });
/** 还没起名字的人 */
export const NO_NAME = '无名调查员', NAME_MAX = 12;
export const newProfile = (): Profile => ({ name: NO_NAME, money: 800, stash: ['medkit', 'medkit', 'tonic', 'edge0'], load: emptyLoad(), hero: 'warden', level: 1, xp: 0, talents: {}, raids: 0, wins: 0, kills: 0, best: 0, escrow: null });
export const pointsLeft = (p: Profile) => p.level - 1 - Object.values(p.talents).reduce((a, b) => a + (b ?? 0), 0);
export const cleanName = (s: unknown) => [...String(s ?? '').replace(/[\p{C}\u115f\u1160\u2800\u3164\uffa0]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX).join('').trim() || NO_NAME; // 去掉看不见的字符；按字切，不会把表情切成半个

function store(p: Profile, ids: string[]) { for (const id of ids) { if (p.stash.length < STASH_MAX) p.stash.push(id); else p.money += ITEMS[id].value; } }
const loadItems = (l: Loadout) => [...l.c.filter(x => x !== null), ...(l.armor ? [l.armor] : []), ...(l.pack ? [l.pack] : []), ...(l.r ? [l.r] : []), ...l.bag];

/** 执行一次基地操作，返回错误信息或 null。只在服务器调用 */
export function applyOp(p: Profile, op: Op): string | null {
  const l = p.load, idx = (i: unknown, a: unknown[]) => typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < a.length;
  switch (op?.k) {
    case 'hero': if (!Object.hasOwn(HEROES, op.id)) return '无效的调查员'; p.hero = op.id; return null;
    case 'name': p.name = cleanName(op.name); return null;
    case 'buy': {
      if (!SHOP_ITEMS.includes(op.id)) return '商店没有这件物品'; const c = buyPrice(op.id);
      if (p.money < c) return '资金不足'; if (p.stash.length >= STASH_MAX) return '仓库已满'; p.money -= c; p.stash.push(op.id); return null;
    }
    case 'sell': if (!idx(op.i, p.stash)) return '物品不存在'; p.money += ITEMS[p.stash.splice(op.i, 1)[0]].value; return null;
    case 'sellLoot': { const junk = p.stash.filter(i => ITEMS[i].kind === 'loot'); p.money += valueOf(junk); p.stash = p.stash.filter(i => ITEMS[i].kind !== 'loot'); return null; }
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
    case 'talent': { const t = TALENTS.find(x => x.id === op.id); if (!t) return '无效的天赋'; if (pointsLeft(p) <= 0) return '没有可用的天赋点'; if ((p.talents[t.id] ?? 0) >= t.max) return '已经满级'; p.talents[t.id] = (p.talents[t.id] ?? 0) + 1; return null; }
    case 'respec': p.talents = {}; return null;
    default: return '未知操作';
  }
}

export function beginRaid(p: Profile): Loadout { const l = p.load; p.escrow = structuredClone(l); p.load = emptyLoad(); p.raids++; return l; }
export function refund(p: Profile) { if (!p.escrow) return; store(p, loadItems(p.escrow)); p.escrow = null; }
export interface RaidResult { win: boolean; kills: number; mons: number; gear: { c: [string | null, string | null]; armor: string | null; pack: string | null; r: string | null }; bag: string[]; time: number; jobs?: { id: JobId; ok: boolean }[] }
export function endRaid(p: Profile, r: RaidResult): Settle {
  p.escrow = null; p.kills += r.kills;
  const value = r.win ? valueOf(r.bag) : 0, xp = Math.round(30 + r.kills * 60 + r.mons * 12 + value / 12 + (r.win ? 150 : 0) + Math.min(r.time, 480) / 8) + (r.win ? (r.jobs ?? []).reduce((s, j) => s + (j.ok ? JOBS[j.id].xp : 0), 0) : 0), from = p.level, bonus = r.win ? (r.jobs ?? []).reduce((s, j) => s + (j.ok ? JOBS[j.id].money : 0), 0) : 0; p.money += bonus;
  if (r.win) {
    p.wins++; p.best = Math.max(p.best, value); p.load = { ...emptyLoad(), c: [...r.gear.c], armor: r.gear.armor, pack: r.gear.pack, r: r.gear.r };
    const meds = r.bag.filter(i => ITEMS[i].kind === 'med' || ITEMS[i].kind === 'tonic').slice(0, BRING_MAX), rest = [...r.bag]; for (const m of meds) rest.splice(rest.indexOf(m), 1);
    p.load.bag = meds; store(p, rest);
  }
  p.xp += xp; while (p.xp >= levelNeed(p.level)) { p.xp -= levelNeed(p.level); p.level++; }
  return { xp, level: p.level, levels: p.level - from, money: value, jobs: r.jobs ?? [], bonus };
}

/** 从存储读出的数据做一次清洗，旧存档或损坏字段回落到默认值 */
export function sanitize(raw: unknown): Profile {
  const b = newProfile(), d = (raw && typeof raw === 'object' ? raw : {}) as Partial<Profile>, ids = (a: unknown) => (Array.isArray(a) ? a.filter(isItem) : []);
  for (const k of ['money', 'level', 'xp', 'raids', 'wins', 'kills', 'best'] as const) if (Number.isFinite(d[k])) b[k] = Math.max(k === 'level' ? 1 : 0, d[k]!);
  const lo = (l: Partial<Loadout> | null | undefined): Loadout => { const e = emptyLoad(); if (!l) return e; const c = Array.isArray(l.c) ? l.c : []; return { c: [0, 1].map(i => (isItem(c[i]) && ITEMS[c[i]].kind === 'charm' ? c[i] : null)) as Loadout['c'], armor: isItem(l.armor) && ITEMS[l.armor].kind === 'armor' ? l.armor : null, pack: isItem(l.pack) && ITEMS[l.pack].kind === 'pack' ? l.pack : null, bag: ids(l.bag).slice(0, BRING_MAX), r: isItem(l.r) && ITEMS[l.r].kind === 'relic' ? l.r : null }; };
  if (d.stash) b.stash = ids(d.stash).slice(0, STASH_MAX); b.load = lo(d.load); b.escrow = d.escrow ? lo(d.escrow) : null; if (d.name) b.name = cleanName(d.name);
  if (d.hero && Object.hasOwn(HEROES, d.hero)) b.hero = d.hero;
  if (d.talents && typeof d.talents === 'object') for (const t of TALENTS) { const n = d.talents[t.id]; if (Number.isInteger(n)) b.talents[t.id] = Math.max(0, Math.min(t.max, n!)); }
  if (pointsLeft(b) < 0) b.talents = {}; return b;
}
