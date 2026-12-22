export type AugTier = 'silver' | 'gold' | 'prism';
export const TIER_NAME: Record<AugTier, string> = { silver: '白银', gold: '黄金', prism: '棱彩' };

export const AUGMENTS = [
  { id: 'gale', tier: 'silver', icon: '💨', name: '疾风连射', desc: '冲刺后 2 秒内射速 +40%' },
  { id: 'hands', tier: 'silver', icon: '🧤', name: '快手', desc: '换弹时间 -45%' },
  { id: 'mag', tier: 'silver', icon: '🧷', name: '扩容弹匣', desc: '弹匣容量 +50%' },
  { id: 'leech', tier: 'silver', icon: '🩸', name: '吸能弹头', desc: '造成伤害的 6% 转化为生命' },
  { id: 'barrier', tier: 'silver', icon: '🛡️', name: '护盾增幅', desc: '护盾上限 +40，提前 1.5 秒开始恢复' },
  { id: 'light', tier: 'silver', icon: '👟', name: '轻装上阵', desc: '移速 +15%，冲刺次数 +1' },
  { id: 'chain', tier: 'gold', icon: '⚡', name: '连锁爆头', desc: '爆头时弹射附近 2 个敌人，造成 60% 伤害' },
  { id: 'boom', tier: 'gold', icon: '💥', name: '连环爆破', desc: '击杀敌人时引发爆炸，可连锁' },
  { id: 'greed', tier: 'gold', icon: '💰', name: '贪婪之力', desc: '背包每 ¥500 伤害 +6%（最多 +60%），但敌人能从更远处发现你' },
  { id: 'nose', tier: 'gold', icon: '🔍', name: '寻宝嗅觉', desc: '搜索速度翻倍，每个物资箱多 1 件物资' },
  { id: 'execute', tier: 'gold', icon: '🎯', name: '处决协议', desc: '对生命低于 35% 的敌人伤害 +60%' },
  { id: 'surge', tier: 'gold', icon: '🔆', name: '高频过载', desc: '大招充能 +60%，持续时间 +3 秒' },
  { id: 'smuggle', tier: 'gold', icon: '🚪', name: '走私通道', desc: '撤离读秒减半，背包 +4 格' },
  { id: 'trinade', tier: 'prism', icon: '🎆', name: '三重榴弹', desc: '榴弹一次射出 3 颗，但最大生命减半' },
  { id: 'glass', tier: 'prism', icon: '🔮', name: '玻璃大炮', desc: '伤害 +80%，但失去全部护盾' },
  { id: 'twin', tier: 'prism', icon: '♊', name: '双重弹道', desc: '弹丸数量翻倍，单发伤害 -25%，散布变大' },
  { id: 'phoenix', tier: 'prism', icon: '🔥', name: '不死协议', desc: '本局首次受到致命伤时，恢复 60% 生命并无敌 1.5 秒' },
] as const satisfies readonly { id: string; tier: AugTier; icon: string; name: string; desc: string }[];

export type Augment = (typeof AUGMENTS)[number];
export type AugId = Augment['id'];
export const augment = (id: AugId): Augment => AUGMENTS.find(a => a.id === id)!;

/** 升到下一级所需经验 */
export const xpNeed = (level: number) => 70 + level * 45;

/** 三个选项同一品质，等级越高越容易出高品质；某品质不足三个时用其他品质补齐 */
export function offer(owned: ReadonlySet<AugId>, level: number, avoid: readonly AugId[] = []): AugId[] {
  const prism = Math.min(0.3, 0.1 + level * 0.03), gold = Math.min(0.5, 0.35 + level * 0.03), r = Math.random();
  const tier: AugTier = r < prism ? 'prism' : r < prism + gold ? 'gold' : 'silver';
  const rank = (a: Augment) => (a.tier === tier ? 0 : 2) + (avoid.includes(a.id) ? 1 : 0) + Math.random() * 0.9;
  return AUGMENTS.filter(a => !owned.has(a.id)).map(a => ({ id: a.id, k: rank(a) })).sort((a, b) => a.k - b.k).slice(0, 3).map(a => a.id);
}
