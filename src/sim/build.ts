import { HEROES, PLAYER, type HeroId } from './config';
import { CHARMS, ITEMS, type CharmId } from './items';

// ---------- 禁忌契约（局内三选一） ----------
export type AugTier = 'silver' | 'gold' | 'prism';
export const TIER_NAME: Record<AugTier, string> = { silver: '低语', gold: '誓言', prism: '禁忌' };
export const AUGMENTS = [
  { id: 'rapid', tier: 'silver', icon: '⏱️', name: '急促低语', desc: '普攻间隔 -15%' }, { id: 'reach', tier: 'silver', icon: '🦾', name: '长臂之影', desc: '近战距离 +25%，法术飞行速度 +25%' },
  { id: 'leech', tier: 'silver', icon: '🩸', name: '血契', desc: '造成伤害的 8% 转化为生命' }, { id: 'barrier', tier: 'silver', icon: '🔵', name: '珍珠硬壳', desc: '护盾上限 +40，提前 1.5 秒开始恢复' },
  { id: 'light', tier: 'silver', icon: '🪶', name: '空骨', desc: '移速 +10%，位移技能冷却 -20%' }, { id: 'spring', tier: 'silver', icon: '🐸', name: '蛙足', desc: '可以在空中再跳一次' },
  { id: 'doctor', tier: 'silver', icon: '🩺', name: '瘟疫医师', desc: '用药时间减半，效果 +50%' }, { id: 'cool', tier: 'silver', icon: '❄️', name: '冷血', desc: 'E 技能冷却 -30%' }, { id: 'calm', tier: 'silver', icon: '🧊', name: '铁石心肠', desc: '理智流失 -45%' },
  { id: 'chain', tier: 'gold', icon: '🔗', name: '连锁诅咒', desc: '每第 4 次命中会弹向附近 2 个敌人，造成 60% 伤害' }, { id: 'boom', tier: 'gold', icon: '💥', name: '尸爆', desc: '击杀敌人时引发爆炸，可以连锁' },
  { id: 'greed', tier: 'gold', icon: '💰', name: '贪婪之触', desc: '背包每 £500 伤害 +5%（最多 +50%）。超过 £2000 时附近的人都能感知到你' }, { id: 'nose', tier: 'gold', icon: '🔍', name: '鬣狗之鼻', desc: '搜索速度翻倍，每个新箱子多 1 件物品' },
  { id: 'execute', tier: 'gold', icon: '⚰️', name: '临终祷告', desc: '对生命低于 35% 的敌人伤害 +50%' }, { id: 'first', tier: 'gold', icon: '🗡️', name: '暗处一击', desc: '对满状态的敌人伤害 +40%' }, { id: 'surge', tier: 'gold', icon: '🔆', name: '群星归位', desc: '大招充能 +60%' },
  { id: 'smuggle', tier: 'gold', icon: '🚪', name: '走私暗门', desc: '撤离读秒减半，背包 +4 格' }, { id: 'ghost', tier: 'gold', icon: '🌫️', name: '雾行', desc: '使用位移技能后隐身 1.5 秒' }, { id: 'frost', tier: 'gold', icon: '🧊', name: '深海寒意', desc: '命中使目标减速 35%，持续 1.5 秒' },
  { id: 'thorns', tier: 'gold', icon: '🌵', name: '荆棘冠', desc: '把受到伤害的 25% 反弹给攻击者' }, { id: 'abyss', tier: 'gold', icon: '🕳️', name: '深渊回望', desc: '理智低于 50 时，伤害 +30%' },
  { id: 'echo', tier: 'prism', icon: '🔁', name: '回声', desc: 'E 技能可以储存 2 次，冷却 -15%' }, { id: 'glass', tier: 'prism', icon: '🔮', name: '玻璃之躯', desc: '伤害 +60%，但失去全部护盾' }, { id: 'twin', tier: 'prism', icon: '♊', name: '双生', desc: '近战每次命中追加 40% 伤害；法术多射出一枚' },
  { id: 'phoenix', tier: 'prism', icon: '🔥', name: '不死契约', desc: '首次受到致命伤时，恢复 60% 生命并无敌 1.5 秒' }, { id: 'tentacle', tier: 'prism', icon: '🐙', name: '寄生触须', desc: '每第 6 次命中，在目标脚下唤出触手缠住敌人' }, { id: 'midas', tier: 'prism', icon: '👑', name: '黄衣之印', desc: '击杀的敌人必定额外掉落一件稀有以上物品' }, { id: 'titan', tier: 'prism', icon: '🗿', name: '巨人之血', desc: '最大生命 +120，移速 -8%' },
] as const satisfies readonly { id: string; tier: AugTier; icon: string; name: string; desc: string }[];
export type Augment = (typeof AUGMENTS)[number];
export type AugId = Augment['id'];
export const augment = (id: AugId): Augment => AUGMENTS.find(a => a.id === id)!;
export const xpNeed = (level: number) => 75 + level * 45;
/** 三个选项同一品质；某品质不够三个时用其他品质补齐 */
export function offer(owned: ReadonlySet<AugId>, level: number, avoid: readonly AugId[] = []): AugId[] {
  const prism = Math.min(0.32, 0.12 + level * 0.03), gold = Math.min(0.5, 0.35 + level * 0.03), r = Math.random(), tier: AugTier = r < prism ? 'prism' : r < prism + gold ? 'gold' : 'silver';
  return AUGMENTS.filter(a => !owned.has(a.id)).map(a => ({ id: a.id, k: (a.tier === tier ? 0 : 2) + (avoid.includes(a.id) ? 1 : 0) + Math.random() * 0.9 })).sort((a, b) => a.k - b.k).slice(0, 3).map(a => a.id);
}

// ---------- 天赋（局外永久成长，刻意保持小幅度） ----------
export const TALENTS = [
  { id: 'atk', branch: '猎杀', name: '熟练手法', desc: '普攻间隔 -2%', max: 3 }, { id: 'ultstart', branch: '猎杀', name: '蓄势待发', desc: '开局大招充能 +10%', max: 3 }, { id: 'skillcd', branch: '猎杀', name: '仪式专精', desc: 'E 技能冷却 -4%', max: 3 },
  { id: 'hp', branch: '求生', name: '强健体魄', desc: '最大生命 +6', max: 3 }, { id: 'calm', branch: '求生', name: '坚定意志', desc: '理智流失 -6%', max: 3 }, { id: 'shift', branch: '求生', name: '身轻如燕', desc: '位移技能冷却 -5%', max: 3 },
  { id: 'search', branch: '搜刮', name: '巧手', desc: '搜索速度 +12%', max: 3 }, { id: 'bag', branch: '搜刮', name: '暗袋', desc: '背包 +1 格', max: 3 }, { id: 'extract', branch: '搜刮', name: '熟门熟路', desc: '撤离读秒 -0.5 秒', max: 3 },
] as const;
export type TalentId = (typeof TALENTS)[number]['id'];
export type Talents = Partial<Record<TalentId, number>>;
export const levelNeed = (level: number) => 250 + level * 120;

// ---------- 汇总：所有加成最后都落到这一张表上 ----------
export interface Mods { hp: number; shield: number; shieldDelay: number; speed: number; airJumps: number; dmg: number; atk: number; reach: number; shiftCd: number; shiftMax: number; skillCd: number; skillMax: number; ultRate: number; mag: number; ghost: boolean; twin: boolean; bag: number; medTime: number; medHeal: number; search: number; extract: number; calm: number }
export interface Gear { c: [string | null, string | null]; armor: string | null; pack: string | null; /** 执掌的禁忌遗物 */ r: string | null }
export function buildMods(hero: HeroId, augs: ReadonlySet<AugId>, t: Talents, gear: Pick<Gear, 'pack' | 'c'>): Mods {
  const a = HEROES[hero], h = (id: AugId) => augs.has(id), r = (id: TalentId) => t[id] ?? 0, c = (id: CharmId) => gear.c.reduce((s, x) => s + (x && ITEMS[x].charm === id ? CHARMS[id].v[ITEMS[x].rarity] : 0), 0);
  return {
    hp: a.hp + r('hp') * 6 + c('heart') + (h('titan') ? 120 : 0), shield: h('glass') ? 0 : a.shield + (h('barrier') ? 40 : 0), shieldDelay: PLAYER.shieldDelay - (h('barrier') ? 1.5 : 0), speed: a.speed * (1 + c('wind')) * (h('light') ? 1.1 : 1) * (h('titan') ? 0.92 : 1), airJumps: h('spring') ? 1 : 0,
    dmg: (1 + c('edge')) * (h('glass') ? 1.6 : 1), atk: (h('rapid') ? 0.85 : 1) * (1 - r('atk') * 0.02), reach: h('reach') ? 1.25 : 1, shiftCd: a.shift.cd * (h('light') ? 0.8 : 1) * (1 - c('cog')) * (1 - r('shift') * 0.05), shiftMax: a.shift.max, skillCd: a.skill.cd * (h('cool') ? 0.7 : 1) * (h('echo') ? 0.85 : 1) * (1 - c('cog')) * (1 - r('skillcd') * 0.04), skillMax: h('echo') ? 2 : 1,
    ultRate: h('surge') ? 1.6 : 1, mag: a.mag, ghost: h('ghost'), twin: h('twin'), bag: PLAYER.bag + r('bag') + (h('smuggle') ? 4 : 0) + (gear.pack ? ITEMS[gear.pack].power! : 0), medTime: h('doctor') ? 0.5 : 1, medHeal: h('doctor') ? 1.5 : 1, search: (h('nose') ? 2 : 1) * (1 + r('search') * 0.12), extract: (h('smuggle') ? 0.5 : 1) * (1 - r('extract') * 0.05), calm: (h('calm') ? 0.55 : 1) * (1 - Math.min(0.7, c('mind'))) * (1 - r('calm') * 0.06),
  };
}
