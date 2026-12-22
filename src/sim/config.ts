export const PLAYER = {
  shieldDelay: 4.5, shieldRegen: 28, jump: 7, gravity: 19, dashSpeed: 30, dashTime: 0.17, dashCd: 5, adsSpeed: 0.62, runMul: 1.32, runDelay: 1.1,
  bag: 16, medHeal: 80, medTime: 1.6, cellTime: 1.6, cellArmor: 40, nadeDamage: 110, nadeRadius: 5.5, ultCharge: 1000, ultPassive: 1 / 260,
};
export const MATCH = { time: 15 * 60, countdown: 3, extractOpen: 270, searchTime: 0.65, extractHold: 10, extractRadius: 4, interp: 100, rewind: 400, maxHumans: 6, maxAgents: 12, reconnect: 60, threatStep: 140, threatMax: 5, mechCap: 60, drops: [120, 320, 540] };

// ---------- 特工 ----------
export interface AgentDef { name: string; role: string; color: number; hp: number; shield: number; speed: number; dash: number; skill: string; skillDesc: string; skillCd: number; ult: string; ultDesc: string; ultTime: number; icon: string; ultIcon: string }
export const AGENTS = {
  gale: { name: '烈风', role: '突击', color: 0xff8a2a, hp: 150, shield: 50, speed: 6.6, dash: 2, skill: '脉冲榴弹', skillDesc: '投出一枚触碰即爆的榴弹', skillCd: 8, ult: '过载', ultDesc: '7 秒内无限弹药、射速 +50%，并透视附近敌人', ultTime: 7, icon: '💣', ultIcon: '⚡' },
  aegis: { name: '铁卫', role: '重装', color: 0x3f8cff, hp: 200, shield: 75, speed: 6, dash: 1, skill: '力场护盾', skillDesc: '在身前展开一面可以穿过射击的护盾，持续 7 秒', skillCd: 13, ult: '震地重击', ultDesc: '重创并击飞 9 米内的所有敌人', ultTime: 0.5, icon: '🛡️', ultIcon: '🔨' },
  shade: { name: '幽影', role: '刺客', color: 0x9b5cff, hp: 140, shield: 50, speed: 7, dash: 2, skill: '光学迷彩', skillDesc: '隐身 4 秒并加速，开火会解除', skillCd: 13, ult: '猎杀视界', ultDesc: '8 秒内透视附近敌人、移速 +25%、伤害 +25%', ultTime: 8, icon: '👻', ultIcon: '👁️' },
  spring: { name: '灵泉', role: '支援', color: 0x2fcf8f, hp: 150, shield: 60, speed: 6.5, dash: 2, skill: '治疗力场', skillDesc: '放下持续 6 秒的力场，每秒治疗自己和队友 22 点', skillCd: 14, ult: '生命脉冲', ultDesc: '立即为自己和附近队友回满生命护盾，并无敌 2.5 秒', ultTime: 2.5, icon: '💚', ultIcon: '✨' },
} satisfies Record<string, AgentDef>;
export type AgentId = keyof typeof AGENTS;
export const AGENT_IDS = Object.keys(AGENTS) as AgentId[];

// ---------- 机兵 ----------
export interface MechDef { name: string; hp: number; speed: number; damage: number; xp: number; burst: number; gap: number; cooldown: number; range: number; bolt: number; spread: number; scale: number; tier: number; color: number }
export const MECHS = {
  guard: { name: '巡逻机兵', hp: 110, speed: 3.4, damage: 8, xp: 40, burst: 4, gap: 0.13, cooldown: 1.6, range: 24, bolt: 36, spread: 0.035, scale: 1, tier: 0, color: 0xd9643a },
  rusher: { name: '突袭机兵', hp: 75, speed: 5.6, damage: 11, xp: 35, burst: 2, gap: 0.18, cooldown: 1.1, range: 9, bolt: 28, spread: 0.06, scale: 0.88, tier: 0, color: 0xe0b32e },
  sniper: { name: '狙击机兵', hp: 90, speed: 2.8, damage: 42, xp: 55, burst: 1, gap: 1.1, cooldown: 2.8, range: 55, bolt: 110, spread: 0.006, scale: 1.05, tier: 1, color: 0x2f9e8f },
  heavy: { name: '重装机兵', hp: 340, speed: 2.3, damage: 10, xp: 90, burst: 10, gap: 0.09, cooldown: 2.6, range: 28, bolt: 32, spread: 0.055, scale: 1.3, tier: 1, color: 0x7d3fb5 },
  boss: { name: '守护者', hp: 3000, speed: 2.4, damage: 13, xp: 400, burst: 14, gap: 0.08, cooldown: 2.2, range: 34, bolt: 36, spread: 0.05, scale: 1.9, tier: 3, color: 0xb02a3a },
} satisfies Record<string, MechDef>;
export type MechId = keyof typeof MECHS;
export const MECH_IDS = Object.keys(MECHS) as MechId[];
export const THREAT = { hp: 0.14, damage: 0.1 };

export type Mode = 'ffa' | 'duo' | 'coop';
export const MODE_NAME: Record<Mode, string> = { ffa: '各自为战', duo: '双人小队', coop: '全员合作' };
export const DIFF_NAME = ['新兵', '老兵', '精英'];
export const BOT_NAMES = ['渡鸦', '白狼', '铁砧', '夜莺', '赤狐', '灰隼', '海妖', '石匠', '蝎尾', '寒鸦', '猎户', '磐石', '流萤', '黑曜', '信天翁', '雷鸣'];
