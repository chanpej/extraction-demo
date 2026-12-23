export type Rarity = 0 | 1 | 2 | 3;
export const RARITY_NAME = ['寻常', '稀有', '诡秘', '禁忌'], RARITY_COLOR = ['#a9a392', '#5fa3c7', '#a874d8', '#e0912f'];
export type RelicId = 'bell' | 'eye' | 'mask' | 'glass' | 'tide' | 'ember' | 'key' | 'goat';
export type Kind = 'relic' | 'loot' | 'med' | 'tonic' | 'charm' | 'armor' | 'pack';
/** 三大类：装备能穿在身上，补给能用掉，财物只能卖钱或拿去升级设施 */
export type Group = 'gear' | 'use' | 'loot';
export const GROUP_IDS: Group[] = ['gear', 'use', 'loot'];
export const GROUPS: Record<Group, { name: string; icon: string }> = { gear: { name: '装备', icon: '🗡️' }, use: { name: '补给', icon: '🩹' }, loot: { name: '财物', icon: '💰' } };
export const SLOT: Record<Kind, string> = { charm: '护符', armor: '护甲', pack: '背包', relic: '遗物', med: '治疗', tonic: '理智', loot: '财物' };
export type CharmId = 'edge' | 'cog' | 'heart' | 'mind' | 'wind';
/** mad：携带时每分钟损失的理智 */
export interface ItemDef { id: string; name: string; icon: string; size: number; value: number; rarity: Rarity; kind: Kind; weight: number; desc: string; mad: number; power?: number; charm?: CharmId; relic?: RelicId; gain?: string; curse?: string }
const L = (id: string, name: string, icon: string, size: number, value: number, rarity: Rarity, weight: number, desc: string, mad = 0): ItemDef => ({ id, name, icon, size, value, rarity, kind: 'loot', weight, desc, mad });
const list: ItemDef[] = [
  L('gear', '黄铜齿轮', '⚙️', 1, 45, 0, 24, '还带着机油的余温'), L('candle', '鲸油蜡烛', '🕯️', 1, 70, 0, 20, '烧起来有海的味道'), L('goblet', '银高脚杯', '🏆', 2, 170, 0, 12, '杯底刻着没人认识的字'),
  L('watch', '停摆的怀表', '⌚', 1, 280, 1, 9, '永远停在 3 点 33 分', 1), L('page', '古籍残页', '📜', 1, 340, 1, 7, '墨迹偶尔会动', 3), L('idol', '黄金小像', '🗿', 1, 720, 2, 3, '看久了，它会换表情', 5),
  L('pearl', '深海黑珍珠', '🦪', 2, 1150, 2, 2, '贴近耳边能听到潮声', 7), L('heartbox', '跳动的木匣', '🫀', 3, 1700, 2, 1.3, '千万别打开', 9), L('tome', '无名之书', '📕', 2, 3200, 3, 0.5, '你不记得自己是怎么拿到它的', 16),
  { id: 'medkit', name: '急救包', icon: '🩹', size: 1, value: 90, rarity: 0, kind: 'med', weight: 13, desc: '恢复 90 生命', mad: 0 }, { id: 'tonic', name: '镇定剂', icon: '🧪', size: 1, value: 100, rarity: 0, kind: 'tonic', weight: 13, desc: '恢复 45 理智', mad: 0 },
  { id: 'armor1', name: '硬皮大衣', icon: '🧥', size: 2, value: 210, rarity: 0, kind: 'armor', weight: 4, power: 40, desc: '护甲 40', mad: 0 }, { id: 'armor2', name: '黄铜胸甲', icon: '🛡️', size: 2, value: 540, rarity: 1, kind: 'armor', weight: 3, power: 75, desc: '护甲 75', mad: 0 }, { id: 'armor3', name: '深潜重甲', icon: '🤿', size: 2, value: 1550, rarity: 2, kind: 'armor', weight: 1, power: 110, desc: '护甲 110', mad: 0 },
  { id: 'pack1', name: '医生皮包', icon: '👜', size: 2, value: 250, rarity: 0, kind: 'pack', weight: 3, power: 4, desc: '背包 +4 格', mad: 0 }, { id: 'pack2', name: '远征行囊', icon: '🧳', size: 3, value: 920, rarity: 2, kind: 'pack', weight: 1, power: 9, desc: '背包 +9 格', mad: 0 },
];
export const CHARMS: Record<CharmId, { name: string; icon: string; v: [number, number, number, number]; text: (v: number) => string }> = {
  edge: { name: '磨刀石护符', icon: '🔪', v: [0.05, 0.08, 0.12, 0.17], text: v => `伤害 +${Math.round(v * 100)}%` }, cog: { name: '发条护符', icon: '🕰️', v: [0.06, 0.09, 0.13, 0.18], text: v => `技能与位移冷却 -${Math.round(v * 100)}%` },
  heart: { name: '铁心护符', icon: '❤️', v: [15, 26, 40, 60], text: v => `最大生命 +${v}` }, mind: { name: '银铃护符', icon: '🔔', v: [0.12, 0.2, 0.3, 0.45], text: v => `理智流失 -${Math.round(v * 100)}%` }, wind: { name: '鸦羽护符', icon: '🪶', v: [0.03, 0.045, 0.06, 0.08], text: v => `移速 +${(v * 100).toFixed(1).replace('.0', '')}%` },
};
export const CHARM_IDS = Object.keys(CHARMS) as CharmId[];
/** 禁忌遗物：同时只能执掌一件。cd 大于 0 的按 T 主动使用 */
export const RELICS: Record<RelicId, { name: string; icon: string; gain: string; curse: string; cd: number; value: number; mad: number }> = {
  bell: { name: '溺亡者之钟', icon: '🔔', gain: '在脚下敲响幻钟，8 秒内把 35 米内的怪物引过去', curse: '每隔 45 秒左右会自己响一次', cd: 28, value: 1500, mad: 5 },
  eye: { name: '无瞳之眼', icon: '👁️', gain: '看穿墙壁，看见 24 米内的一切活物', curse: '理智上限降为 60', cd: 0, value: 1900, mad: 4 },
  mask: { name: '苍白面具', icon: '🎭', gain: '怪物把你当成同类，4 米外不会攻击你', curse: '出手会暴露 8 秒；无法使用急救包', cd: 0, value: 2100, mad: 6 },
  glass: { name: '逆流沙漏', icon: '⏳', gain: '回到 4 秒前的位置与生命', curse: '每次使用失去 15 点理智', cd: 40, value: 2200, mad: 4 },
  tide: { name: '潮汐之心', icon: '🌊', gain: '在黑暗中伤害 +40%', curse: '在灯光下伤害 -25%，且灯光不再安抚你', cd: 0, value: 1700, mad: 5 },
  ember: { name: '不熄的火种', icon: '🔥', gain: '黑暗不再侵蚀你，理智缓慢恢复', curse: '一切都能从更远处看见你', cd: 0, value: 1600, mad: 0 },
  key: { name: '银钥匙', icon: '🗝️', gain: '站定 5 秒打开一道门，立刻带着东西离开', curse: '只能用一次；门会吞掉背包里一半的东西', cd: 1, value: 2600, mad: 6 },
  goat: { name: '黑山羊之种', icon: '🐐', gain: '每次击杀恢复 35 生命与 6 理智', curse: '护盾不再自动恢复', cd: 0, value: 1800, mad: 5 },
};
export const RELIC_IDS = Object.keys(RELICS) as RelicId[];
for (const id of RELIC_IDS) { const d = RELICS[id]; list.push({ id: `r_${id}`, name: d.name, icon: d.icon, size: 2, value: d.value, rarity: 3, kind: 'relic', weight: 0, relic: id, desc: `得：${d.gain}\n失：${d.curse}`, gain: d.gain, curse: d.curse, mad: d.mad }); }
export const relicOf = (id: string | null | undefined): RelicId | null => (id ? (ITEMS[id].relic ?? null) : null);
const DROP = [3.2, 2.2, 1.1, 0.35], COST = [230, 520, 1080, 2200];
for (const c of CHARM_IDS) for (const r of [0, 1, 2, 3] as Rarity[]) list.push({ id: c + r, name: CHARMS[c].name, icon: CHARMS[c].icon, size: 1, value: COST[r], rarity: r, kind: 'charm', weight: DROP[r], charm: c, desc: CHARMS[c].text(CHARMS[c].v[r]), mad: r === 3 ? 3 : 0 });
export const ITEMS: Record<string, ItemDef> = Object.fromEntries(list.map(i => [i.id, i]));
export const isItem = (id: unknown): id is string => typeof id === 'string' && Object.hasOwn(ITEMS, id);
export const valueOf = (ids: readonly string[]) => ids.reduce((s, i) => s + ITEMS[i].value, 0);
export const madness = (ids: readonly string[]) => ids.reduce((s, i) => s + ITEMS[i].mad, 0);
export const buyPrice = (id: string) => Math.round((ITEMS[id].value * 1.6) / 10) * 10;
export const SHOP_ITEMS = ['medkit', 'tonic', 'armor1', 'armor2', 'pack1', 'edge0', 'cog0', 'heart0', 'mind0', 'wind0', 'edge2', 'cog2', 'heart2', 'mind2', 'wind2', 'armor3', 'pack2'];
const BOOST = [1, 2.1, 3.6, 5.5];
/** tier 0 普通 1 高级 2 核心 3 降临/首领 */
export function rollLoot(tier: number, count = 1 + Math.floor(Math.random() * (2 + Math.min(tier, 2)))): string[] {
  const w = list.map(d => d.weight * Math.pow(BOOST[d.rarity], tier)), total = w.reduce((a, b) => a + b, 0);
  return Array.from({ length: count }, () => { let r = Math.random() * total, i = 0; while (i < list.length - 1 && (r -= w[i]) > 0) i++; return list[i].id; });
}
export const groupOf = (id: string): Group => { const k = ITEMS[id].kind; return k === 'loot' ? 'loot' : k === 'med' || k === 'tonic' ? 'use' : 'gear'; };
/** 格子上的一行效果 */
export const brief = (id: string) => { const d = ITEMS[id]; return d.kind === 'relic' ? (RELICS[d.relic!].cd > 1 ? '按 T 使用' : RELICS[d.relic!].cd ? '按 T · 一次性' : '持续生效') : d.kind === 'pack' ? `+${d.power} 格` : d.kind === 'med' ? '生命 +90' : d.kind === 'tonic' ? '理智 +45' : d.desc.replace('技能与位移冷却', '冷却').replace('最大生命', '生命'); };
export interface Worn { c: [string | null, string | null]; armor: string | null; pack: string | null; r: string | null }
/** 和身上穿的比：new 有空位，up 更好，same 差不多，down 更差；不能装备的返回 null */
export function versus(id: string, w: Worn): { k: 'new' | 'up' | 'same' | 'down'; old: string | null } | null {
  const d = ITEMS[id]; if (groupOf(id) !== 'gear') return null; if (d.kind === 'relic') return w.r ? { k: 'same', old: w.r } : { k: 'new', old: null };
  const [a, b] = w.c, old = d.kind === 'armor' ? w.armor : d.kind === 'pack' ? w.pack : !a || !b ? null : ITEMS[a].rarity <= ITEMS[b].rarity ? a : b; if (!old) return { k: 'new', old: null };
  const s = (x: string) => (d.kind === 'charm' ? ITEMS[x].rarity : ITEMS[x].power!), n = s(id) - s(old); return { k: n > 0 ? 'up' : n < 0 ? 'down' : 'same', old };
}
