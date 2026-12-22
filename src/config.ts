export type Rarity = 'common' | 'rare' | 'epic' | 'legend';
export interface ItemDef { id: string; name: string; icon: string; size: number; value: number; rarity: Rarity; weight: number }

/** weight 是掉落权重；高级箱子会放大稀有物品的权重 */
export const ITEMS: Record<string, ItemDef> = Object.fromEntries(([
  { id: 'scrap', name: '废旧零件', icon: '🔩', size: 1, value: 40, rarity: 'common', weight: 30 },
  { id: 'battery', name: '电池组', icon: '🔋', size: 1, value: 70, rarity: 'common', weight: 24 },
  { id: 'medkit', name: '医疗包', icon: '💊', size: 1, value: 90, rarity: 'common', weight: 16 },
  { id: 'tool', name: '工程工具箱', icon: '🧰', size: 2, value: 160, rarity: 'common', weight: 14 },
  { id: 'chip', name: '加密芯片', icon: '💾', size: 1, value: 260, rarity: 'rare', weight: 9 },
  { id: 'optic', name: '军用光学镜', icon: '🔭', size: 2, value: 420, rarity: 'rare', weight: 6 },
  { id: 'gold', name: '金条', icon: '🪙', size: 1, value: 650, rarity: 'epic', weight: 3 },
  { id: 'drone', name: '无人机核心', icon: '🛸', size: 3, value: 1300, rarity: 'epic', weight: 1.6 },
  { id: 'core', name: '聚变核心', icon: '💠', size: 2, value: 2600, rarity: 'legend', weight: 0.5 },
] as ItemDef[]).map(i => [i.id, i]));

export const RARITY_COLOR: Record<Rarity, string> = { common: '#aab7c4', rare: '#4fb3ff', epic: '#c77dff', legend: '#ffb020' };
const RARITY_BOOST: Record<Rarity, number> = { common: 0, rare: 1, epic: 1.6, legend: 2.2 };

/** tier 0 = 普通，1 = 高级，2 = 核心区 */
export function rollLoot(tier: number): string[] {
  const defs = Object.values(ITEMS);
  const weights = defs.map(d => d.weight * Math.pow(2.2, RARITY_BOOST[d.rarity] * tier));
  const total = weights.reduce((a, b) => a + b, 0);
  const out: string[] = [];
  for (let n = 2 + Math.floor(Math.random() * (2 + tier)); n > 0; n--) {
    let r = Math.random() * total, i = 0;
    while (i < defs.length - 1 && (r -= weights[i]) > 0) i++;
    out.push(defs[i].id);
  }
  return out;
}

export interface WeaponDef {
  name: string; damage: number; headMul: number; pellets: number; rpm: number; mag: number; reserve: number;
  reload: number; spread: number; adsSpread: number; recoil: number; range: number; falloff: number; auto: boolean;
}
export const WEAPONS: WeaponDef[] = [
  { name: '脉冲步枪', damage: 19, headMul: 2, pellets: 1, rpm: 560, mag: 30, reserve: 120, reload: 1.5, spread: 0.014, adsSpread: 0.003, recoil: 0.008, range: 120, falloff: 35, auto: true },
  { name: '破门霰弹枪', damage: 13, headMul: 1.5, pellets: 10, rpm: 75, mag: 6, reserve: 24, reload: 1.9, spread: 0.055, adsSpread: 0.035, recoil: 0.045, range: 45, falloff: 9, auto: false },
];

export interface EnemyDef {
  name: string; hp: number; speed: number; damage: number; xp: number; burst: number; shotGap: number; cooldown: number;
  range: number; projSpeed: number; spread: number; scale: number; color: number; tier: number;
}
export const ENEMIES: Record<string, EnemyDef> = {
  guard: { name: '巡逻机兵', hp: 110, speed: 3.4, damage: 9, xp: 40, burst: 4, shotGap: 0.13, cooldown: 1.5, range: 24, projSpeed: 38, spread: 0.035, scale: 1, color: 0xd9643a, tier: 0 },
  rusher: { name: '突袭机兵', hp: 70, speed: 5.6, damage: 13, xp: 35, burst: 2, shotGap: 0.18, cooldown: 1.0, range: 9, projSpeed: 30, spread: 0.06, scale: 0.88, color: 0xe0b32e, tier: 0 },
  heavy: { name: '重装机兵', hp: 320, speed: 2.3, damage: 11, xp: 90, burst: 10, shotGap: 0.09, cooldown: 2.4, range: 28, projSpeed: 34, spread: 0.055, scale: 1.3, color: 0x8b3fb5, tier: 1 },
};

export const PLAYER = {
  hp: 150, shield: 50, armor: 75, shieldDelay: 4, shieldRegen: 25, speed: 6.6, adsSpeed: 0.6, jump: 7, gravity: 19,
  dashSpeed: 30, dashTime: 0.17, dashCd: 5, dashMax: 2, grenadeCd: 8, grenadeDamage: 110, grenadeRadius: 5,
  ultCharge: 900, ultTime: 7, bag: 12, bigBag: 18, medHeal: 80, medTime: 1.5,
};
export const RAID = { time: 8 * 60, extractHold: 10, extractRadius: 3.6 };
/** 威胁等级：每隔 step 秒升一级，敌人更强、来一波追兵、掉落更好 */
export const THREAT = { step: 75, max: 5, hp: 0.18, damage: 0.12, maxAlive: 18 };

/** 联机：time 秒；interp/rewind 毫秒 */
export const PVP = { maxPlayers: 6, time: 7 * 60, countdown: 3, interp: 100, rewind: 400 };

export const SHOP = [
  { id: 'armor', name: '复合护甲', desc: `开局 +${PLAYER.armor} 护甲`, price: 400 },
  { id: 'bag', name: '远征背包', desc: `${PLAYER.bag} → ${PLAYER.bigBag} 格`, price: 500 },
  { id: 'meds', name: '急救补给', desc: '开局携带 2 个医疗包', price: 200 },
] as const;
export type ShopId = (typeof SHOP)[number]['id'];
