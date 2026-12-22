export type Rarity = 0 | 1 | 2 | 3;
export const RARITY_NAME = ['寻常', '稀有', '诡秘', '禁忌'], RARITY_COLOR = ['#a9a392', '#5fa3c7', '#a874d8', '#e0912f'];
export type Kind = 'loot' | 'med' | 'tonic' | 'charm' | 'armor' | 'pack';
export type CharmId = 'edge' | 'cog' | 'heart' | 'mind' | 'wind';
/** mad：携带时每分钟损失的理智 */
export interface ItemDef { id: string; name: string; icon: string; size: number; value: number; rarity: Rarity; kind: Kind; weight: number; desc: string; mad: number; power?: number; charm?: CharmId }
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
