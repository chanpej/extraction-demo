import { AGENTS, PLAYER, type AgentId } from './config';
import { ITEMS } from './items';

// ---------- 海克斯 ----------
export type AugTier = 'silver' | 'gold' | 'prism';
export const TIER_NAME: Record<AugTier, string> = { silver: '白银', gold: '黄金', prism: '棱彩' };
export const AUGMENTS = [
  { id: 'gale', tier: 'silver', icon: '💨', name: '疾风连射', desc: '冲刺后 2 秒内射速 +40%' },
  { id: 'hands', tier: 'silver', icon: '🧤', name: '快手', desc: '换弹时间 -45%' },
  { id: 'mag', tier: 'silver', icon: '🧷', name: '扩容弹匣', desc: '弹匣容量 +50%' },
  { id: 'leech', tier: 'silver', icon: '🩸', name: '吸能弹头', desc: '造成伤害的 8% 转化为生命' },
  { id: 'barrier', tier: 'silver', icon: '🔵', name: '护盾增幅', desc: '护盾上限 +40，提前 1.5 秒开始恢复' },
  { id: 'light', tier: 'silver', icon: '👟', name: '轻装上阵', desc: '移速 +12%，冲刺次数 +1' },
  { id: 'spring', tier: 'silver', icon: '🦘', name: '弹簧靴', desc: '可以在空中再跳一次' },
  { id: 'doctor', tier: 'silver', icon: '🩺', name: '战地医师', desc: '医疗和充能用时减半，治疗量 +50%' },
  { id: 'cool', tier: 'silver', icon: '❄️', name: '冷却核心', desc: '技能冷却 -30%' },
  { id: 'reclaim', tier: 'silver', icon: '♻️', name: '弹药回收', desc: '击杀后立即装满两把武器的弹匣' },
  { id: 'chain', tier: 'gold', icon: '🔗', name: '连锁爆头', desc: '爆头会弹射附近 2 个敌人，造成 60% 伤害' },
  { id: 'boom', tier: 'gold', icon: '💥', name: '连环爆破', desc: '击杀敌人时引发爆炸，可以连锁' },
  { id: 'greed', tier: 'gold', icon: '💰', name: '贪婪之力', desc: '背包每 ¥500 伤害 +5%（最多 +50%）。超过 ¥2000 时附近所有人都能看到你的悬赏标记' },
  { id: 'nose', tier: 'gold', icon: '🔍', name: '寻宝嗅觉', desc: '搜索速度翻倍，每个新箱子多 1 件物资' },
  { id: 'execute', tier: 'gold', icon: '🎯', name: '处决协议', desc: '对生命低于 35% 的敌人伤害 +50%' },
  { id: 'first', tier: 'gold', icon: '🗡️', name: '先发制人', desc: '对满状态的敌人伤害 +40%' },
  { id: 'surge', tier: 'gold', icon: '🔆', name: '高频过载', desc: '大招充能 +60%，持续时间 +2 秒' },
  { id: 'smuggle', tier: 'gold', icon: '🚪', name: '走私通道', desc: '撤离读秒减半，背包 +4 格' },
  { id: 'aerial', tier: 'gold', icon: '🪂', name: '空袭专家', desc: '身在空中时伤害 +30%，且没有腾空散布' },
  { id: 'ghost', tier: 'gold', icon: '🌫️', name: '暗影步', desc: '冲刺后隐身 1.5 秒' },
  { id: 'frost', tier: 'gold', icon: '🧊', name: '冰霜弹头', desc: '命中使目标减速 35%，持续 1.5 秒' },
  { id: 'thorns', tier: 'gold', icon: '🌵', name: '反伤装甲', desc: '把受到伤害的 25% 反弹给攻击者' },
  { id: 'echo', tier: 'prism', icon: '🔁', name: '技能回响', desc: '技能可以储存 2 次，冷却 -15%' },
  { id: 'glass', tier: 'prism', icon: '🔮', name: '玻璃大炮', desc: '伤害 +60%，但失去全部护盾' },
  { id: 'twin', tier: 'prism', icon: '♊', name: '双重弹道', desc: '弹丸数量翻倍，单发伤害 -35%，散布变大' },
  { id: 'phoenix', tier: 'prism', icon: '🔥', name: '不死协议', desc: '首次受到致命伤时，恢复 60% 生命并无敌 1.5 秒' },
  { id: 'burst', tier: 'prism', icon: '🎇', name: '爆裂弹头', desc: '每第 6 次开火附带一次范围爆炸' },
  { id: 'midas', tier: 'prism', icon: '👑', name: '点金手', desc: '你击杀的敌人必定额外掉落一件稀有以上物资' },
  { id: 'titan', tier: 'prism', icon: '🗿', name: '泰坦之躯', desc: '最大生命 +120，移速 -8%' },
] as const satisfies readonly { id: string; tier: AugTier; icon: string; name: string; desc: string }[];
export type Augment = (typeof AUGMENTS)[number];
export type AugId = Augment['id'];
export const augment = (id: AugId): Augment => AUGMENTS.find(a => a.id === id)!;
export const xpNeed = (level: number) => 75 + level * 45;

/** 三个选项同一品质；某品质不够三个时用其他品质补齐 */
export function offer(owned: ReadonlySet<AugId>, level: number, avoid: readonly AugId[] = []): AugId[] {
  const prism = Math.min(0.32, 0.12 + level * 0.03), gold = Math.min(0.5, 0.35 + level * 0.03), r = Math.random();
  const tier: AugTier = r < prism ? 'prism' : r < prism + gold ? 'gold' : 'silver';
  return AUGMENTS.filter(a => !owned.has(a.id)).map(a => ({ id: a.id, k: (a.tier === tier ? 0 : 2) + (avoid.includes(a.id) ? 1 : 0) + Math.random() * 0.9 })).sort((a, b) => a.k - b.k).slice(0, 3).map(a => a.id);
}

// ---------- 天赋（局外永久成长，刻意保持小幅度） ----------
export const TALENTS = [
  { id: 'reload', branch: '突击', name: '战斗熟练', desc: '换弹时间 -4%', max: 3 },
  { id: 'ultstart', branch: '突击', name: '蓄势待发', desc: '开局大招充能 +10%', max: 3 },
  { id: 'skillcd', branch: '突击', name: '技能专精', desc: '技能冷却 -4%', max: 3 },
  { id: 'hp', branch: '生存', name: '强健体魄', desc: '最大生命 +6', max: 3 },
  { id: 'med', branch: '生存', name: '急救训练', desc: '医疗用时 -8%', max: 3 },
  { id: 'dash', branch: '生存', name: '身轻如燕', desc: '冲刺冷却 -6%', max: 3 },
  { id: 'search', branch: '搜刮', name: '快手翻找', desc: '搜索速度 +12%', max: 3 },
  { id: 'bag', branch: '搜刮', name: '收纳大师', desc: '背包 +1 格', max: 3 },
  { id: 'extract', branch: '搜刮', name: '撤离预案', desc: '撤离读秒 -0.5 秒', max: 3 },
] as const;
export type TalentId = (typeof TALENTS)[number]['id'];
export type Talents = Partial<Record<TalentId, number>>;
export const levelNeed = (level: number) => 250 + level * 120;

// ---------- 汇总：所有加成最后都落到这一张表上 ----------
export interface Mods {
  hp: number; shield: number; shieldDelay: number; speed: number; dashMax: number; dashCd: number; airJumps: number; mag: number; reload: number;
  gale: boolean; ghost: boolean; aerial: boolean; twin: boolean; skillCd: number; skillMax: number; ultRate: number; ultBonus: number;
  bag: number; medTime: number; medHeal: number; search: number; extract: number;
}
export interface Gear { w: [string, string]; armor: string | null; pack: string | null }

export function buildMods(agent: AgentId, augs: ReadonlySet<AugId>, t: Talents, gear: Pick<Gear, 'pack'>): Mods {
  const a = AGENTS[agent], h = (id: AugId) => augs.has(id), r = (id: TalentId) => t[id] ?? 0;
  return {
    hp: a.hp + r('hp') * 6 + (h('titan') ? 120 : 0), shield: h('glass') ? 0 : a.shield + (h('barrier') ? 40 : 0), shieldDelay: PLAYER.shieldDelay - (h('barrier') ? 1.5 : 0),
    speed: a.speed * (h('light') ? 1.12 : 1) * (h('titan') ? 0.92 : 1), dashMax: a.dash + (h('light') ? 1 : 0), dashCd: PLAYER.dashCd * (1 - r('dash') * 0.06), airJumps: h('spring') ? 1 : 0,
    mag: h('mag') ? 1.5 : 1, reload: (h('hands') ? 0.55 : 1) * (1 - r('reload') * 0.04), gale: h('gale'), ghost: h('ghost'), aerial: h('aerial'), twin: h('twin'),
    skillCd: a.skillCd * (h('cool') ? 0.7 : 1) * (h('echo') ? 0.85 : 1) * (1 - r('skillcd') * 0.04), skillMax: h('echo') ? 2 : 1, ultRate: h('surge') ? 1.6 : 1, ultBonus: h('surge') && a.ultTime > 1 ? 2 : 0,
    bag: PLAYER.bag + r('bag') + (h('smuggle') ? 4 : 0) + (gear.pack ? ITEMS[gear.pack].power! : 0), medTime: (h('doctor') ? 0.5 : 1) * (1 - r('med') * 0.08), medHeal: h('doctor') ? 1.5 : 1,
    search: (h('nose') ? 2 : 1) * (1 + r('search') * 0.12), extract: (h('smuggle') ? 0.5 : 1) * (1 - r('extract') * 0.05),
  };
}
