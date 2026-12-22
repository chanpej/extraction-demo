export type Rarity = 0 | 1 | 2 | 3;
export const RARITY_NAME = ['普通', '稀有', '史诗', '传说'], RARITY_COLOR = ['#aab7c4', '#4fb3ff', '#c77dff', '#ffb020'];
export type Kind = 'loot' | 'med' | 'cell' | 'weapon' | 'armor' | 'pack';

// ---------- 武器 ----------
export interface WeaponDef {
  name: string; desc: string; damage: number; head: number; pellets: number; rpm: number; mag: number; reload: number;
  spread: number; adsSpread: number; bloom: number; recoil: number; range: number; falloff: number; auto: boolean; zoom: number; value: number;
}
export const WEAPONS = {
  rifle: { name: '脉冲步枪', desc: '全能，中距离稳定', damage: 17, head: 2, pellets: 1, rpm: 560, mag: 30, reload: 1.5, spread: 0.014, adsSpread: 0.002, bloom: 0.0022, recoil: 0.0075, range: 130, falloff: 35, auto: true, zoom: 50, value: 220 },
  shotgun: { name: '破门霰弹枪', desc: '贴脸爆发', damage: 12, head: 1.4, pellets: 10, rpm: 78, mag: 6, reload: 1.8, spread: 0.055, adsSpread: 0.038, bloom: 0, recoil: 0.045, range: 45, falloff: 9, auto: false, zoom: 65, value: 220 },
  smg: { name: '蜂群冲锋枪', desc: '近距离泼水，跑打无压力', damage: 12, head: 1.6, pellets: 1, rpm: 860, mag: 40, reload: 1.35, spread: 0.02, adsSpread: 0.01, bloom: 0.0012, recoil: 0.005, range: 80, falloff: 17, auto: true, zoom: 62, value: 280 },
  cannon: { name: '裁决手炮', desc: '重击点射，奖励准头', damage: 46, head: 2, pellets: 1, rpm: 165, mag: 8, reload: 1.4, spread: 0.008, adsSpread: 0.001, bloom: 0.012, recoil: 0.03, range: 100, falloff: 26, auto: false, zoom: 55, value: 300 },
  rail: { name: '轨道狙击枪', desc: '开镜后一击制敌', damage: 88, head: 2.2, pellets: 1, rpm: 46, mag: 5, reload: 2.2, spread: 0.05, adsSpread: 0, bloom: 0, recoil: 0.05, range: 200, falloff: 200, auto: false, zoom: 22, value: 420 },
} satisfies Record<string, WeaponDef>;
export type WeaponId = keyof typeof WEAPONS;
export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
const RARITY_DMG = [1, 1.07, 1.14, 1.22], RARITY_VALUE = [1, 2.2, 4.5, 9];

// ---------- 物品 ----------
export interface ItemDef { id: string; name: string; icon: string; size: number; value: number; rarity: Rarity; kind: Kind; weight: number; desc: string; weapon?: WeaponId; power?: number }
const list: ItemDef[] = [
  { id: 'scrap', name: '废旧零件', icon: '🔩', size: 1, value: 40, rarity: 0, kind: 'loot', weight: 26, desc: '聊胜于无' },
  { id: 'battery', name: '电池组', icon: '🔋', size: 1, value: 75, rarity: 0, kind: 'loot', weight: 22, desc: '到处都缺电' },
  { id: 'tool', name: '工程工具箱', icon: '🧰', size: 2, value: 170, rarity: 0, kind: 'loot', weight: 13, desc: '沉，但值点钱' },
  { id: 'chip', name: '加密芯片', icon: '💾', size: 1, value: 260, rarity: 1, kind: 'loot', weight: 9, desc: '小巧的硬通货' },
  { id: 'optic', name: '军用光学镜', icon: '🔭', size: 2, value: 440, rarity: 1, kind: 'loot', weight: 6, desc: '精密仪器' },
  { id: 'gold', name: '金条', icon: '🪙', size: 1, value: 700, rarity: 2, kind: 'loot', weight: 3, desc: '永不过时' },
  { id: 'drone', name: '无人机核心', icon: '🛸', size: 3, value: 1400, rarity: 2, kind: 'loot', weight: 1.7, desc: '占地方，但很贵' },
  { id: 'hex', name: '海克斯晶核', icon: '💠', size: 2, value: 3000, rarity: 3, kind: 'loot', weight: 0.5, desc: '一切纷争的源头' },
  { id: 'medkit', name: '医疗包', icon: '💊', size: 1, value: 90, rarity: 0, kind: 'med', weight: 13, desc: '恢复 80 生命' },
  { id: 'cell', name: '护盾电池', icon: '🔌', size: 1, value: 90, rarity: 0, kind: 'cell', weight: 10, desc: '充满护盾并修复 40 护甲' },
  { id: 'armor1', name: '轻型护甲', icon: '🦺', size: 2, value: 200, rarity: 0, kind: 'armor', weight: 4, power: 40, desc: '护甲 40' },
  { id: 'armor2', name: '复合护甲', icon: '🛡️', size: 2, value: 520, rarity: 1, kind: 'armor', weight: 3, power: 75, desc: '护甲 75' },
  { id: 'armor3', name: '海克斯战甲', icon: '🔰', size: 2, value: 1500, rarity: 2, kind: 'armor', weight: 1, power: 110, desc: '护甲 110' },
  { id: 'pack1', name: '战术背包', icon: '🎒', size: 2, value: 240, rarity: 0, kind: 'pack', weight: 3, power: 4, desc: '背包 +4 格' },
  { id: 'pack2', name: '远征背包', icon: '🧳', size: 3, value: 900, rarity: 2, kind: 'pack', weight: 1, power: 9, desc: '背包 +9 格' },
];
const DROP = [2.4, 2.2, 1.1, 0.35];
for (const w of WEAPON_IDS) for (const r of [0, 1, 2, 3] as Rarity[]) {
  const free = isFree(w + r), d = WEAPONS[w];
  list.push({ id: w + r, name: d.name, icon: '🔫', size: w === 'rail' ? 3 : 2, value: free ? 0 : Math.round((d.value * RARITY_VALUE[r]) / 10) * 10, rarity: r, kind: 'weapon', weight: free ? 0 : DROP[r], weapon: w, desc: free ? '标配，免费发放' : `${d.desc}${r ? ` · 伤害 +${Math.round((RARITY_DMG[r] - 1) * 100)}%` : ''}` });
}
export const ITEMS: Record<string, ItemDef> = Object.fromEntries(list.map(i => [i.id, i]));
export const isItem = (id: unknown): id is string => typeof id === 'string' && Object.hasOwn(ITEMS, id);
/** 标配武器：免费、不掉落、不进仓库 */
export function isFree(id: string) { return id === 'rifle0' || id === 'shotgun0'; }
export const FREE_KIT: [string, string] = ['rifle0', 'shotgun0'];

const cache = new Map<string, WeaponDef & { type: WeaponId; rarity: Rarity }>();
/** 带品质加成的武器数值 */
export function gun(id: string) {
  let g = cache.get(id);
  if (!g) {
    const it = ITEMS[id], d = WEAPONS[it.weapon!];
    g = { ...d, damage: d.damage * RARITY_DMG[it.rarity], mag: Math.round(d.mag * (it.rarity === 3 ? 1.2 : 1)), type: it.weapon!, rarity: it.rarity }; cache.set(id, g);
  }
  return g;
}

export const valueOf = (ids: readonly string[]) => ids.reduce((s, i) => s + ITEMS[i].value, 0);
export const buyPrice = (id: string) => Math.round((ITEMS[id].value * 1.6) / 10) * 10;
export const SHOP_ITEMS = ['medkit', 'cell', 'armor1', 'armor2', 'pack1', 'smg0', 'cannon0', 'rail0', 'rifle1', 'shotgun1', 'rifle2', 'shotgun2', 'smg2', 'cannon2', 'rail2', 'armor3', 'pack2'];

const BOOST = [1, 2.1, 3.6, 5.5];
/** tier 0 普通 1 高级 2 核心 3 空投/首领 */
export function rollLoot(tier: number, count = 1 + Math.floor(Math.random() * (2 + Math.min(tier, 2)))): string[] {
  const w = list.map(d => d.weight * Math.pow(BOOST[d.rarity], tier)), total = w.reduce((a, b) => a + b, 0);
  return Array.from({ length: count }, () => { let r = Math.random() * total, i = 0; while (i < list.length - 1 && (r -= w[i]) > 0) i++; return list[i].id; });
}
