export const PLAYER = { shieldDelay: 5, shieldRegen: 25, jump: 6.1, gravity: 19, /** 疾跑倍率、起步时间、地面加速与制动 */ runMul: 1.44, runUp: 0.42, accel: 21, brake: 27, bag: 16, medHeal: 90, medTime: 1.6, tonicTime: 1.4, tonicSan: 45, ultCharge: 1100, ultPassive: 1 / 240 };
export const MATCH = { time: 14 * 60, countdown: 3, extractOpen: 240, searchTime: 0.65, extractHold: 10, extractRadius: 4, interp: 100, rewind: 400, maxHumans: 6, /** 双人小队模式最多几支真人小队 */ sides: 3, maxAgents: 12, reconnect: 60, threatStep: 130, threatMax: 5, monsterCap: 60, drops: [110, 300, 500] };
/** 理智：0–100。越低法术越强，也越容易看见不存在的东西 */
export const SANITY = { drain: 0.2, light: 0.45, near: 0.8, nearDist: 11, power: 0.4, broken: 5, lampRadius: 7.5 };

// ---------- 调查员 ----------
export interface Ability { name: string; desc: string; icon: string }
export interface HeroDef { name: string; role: string; line: string; color: number; hp: number; shield: number; speed: number; melee: boolean; mag: number; reload: number; prim: Ability; sec: Ability; shift: Ability & { cd: number; max: number }; skill: Ability & { cd: number }; ult: Ability & { time: number } }
export const HEROES = {
  warden: { name: '守夜人', role: '近战 · 刺客', line: '“我猎杀的东西，都曾经有名字。”', color: 0xb8402f, hp: 175, shield: 60, speed: 3.95, melee: true, mag: 0, reload: 0,
    prim: { name: '细剑三连', desc: '快速三连斩，第三下伤害更高', icon: '🗡️' }, sec: { name: '格挡', desc: '减少正面 70% 伤害；抢在命中前一刻格挡，可震退近战、弹回法术', icon: '✋' },
    shift: { name: '蒸汽钩爪', desc: '射向墙面或地面，把自己拉过去', icon: '🪝', cd: 6, max: 1 }, skill: { name: '血祭', desc: '献出 25 生命，5 秒内攻速 +45%', icon: '🩸', cd: 11 }, ult: { name: '狂猎', desc: '8 秒内吸血 40%、移速 +25%，每次击杀刷新钩爪', icon: '🌑', time: 8 } },
  rivet: { name: '铆钉', role: '近战 · 坦克', line: '“锅炉不停，我就不停。”', color: 0xc98a3a, hp: 270, shield: 80, speed: 3.55, melee: true, mag: 0, reload: 0,
    prim: { name: '战锤横扫', desc: '沉重的大范围横扫，可同时击中多个敌人', icon: '🔨' }, sec: { name: '蒸汽冲拳', desc: '按住蓄力，松开冲出；把人撞上墙会造成重创', icon: '👊' },
    shift: { name: '喷汽跳跃', desc: '向前高高跃起', icon: '💨', cd: 6, max: 1 }, skill: { name: '齿轮力场', desc: '展开一面挡住敌方法术的护盾，持续 7 秒', icon: '⚙️', cd: 13 }, ult: { name: '锅炉过载', desc: '重创并震飞 9 米内的所有敌人', icon: '💥', time: 0.6 } },
  binder: { name: '缚咒师', role: '远程 · 输出', line: '“它们在听。所以我说得很轻。”', color: 0x7a4fd0, hp: 150, shield: 50, speed: 3.75, melee: false, mag: 14, reload: 1.35,
    prim: { name: '虚空弹', desc: '发射会轻微追踪的虚空弹', icon: '🔮' }, sec: { name: '三重低语', desc: '短暂蓄力后连发三枚，消耗 4 点理智', icon: '🌀' },
    shift: { name: '虚空闪现', desc: '瞬间向移动方向闪出 5 米', icon: '✨', cd: 5, max: 2 }, skill: { name: '深渊触手', desc: '在指定位置唤出触手，缠住并持续伤害敌人', icon: '🐙', cd: 11 }, ult: { name: '旧日之眼', desc: '召出巨眼，把周围敌人吸入并撕扯 4 秒', icon: '👁️', time: 1 } },
  lantern: { name: '提灯人', role: '远程 · 辅助', line: '“只要还有一盏灯亮着。”', color: 0xe0b04a, hp: 160, shield: 60, speed: 3.7, melee: false, mag: 18, reload: 1.25,
    prim: { name: '灯焰弹', desc: '灼烧敌人，也能治疗命中的队友', icon: '🔥' }, sec: { name: '光链', desc: '按住连接准星处的目标：治疗队友，灼烧敌人', icon: '🔗' },
    shift: { name: '烛影滑行', desc: '化作烛影向前滑行，期间难以被看清', icon: '🕯️', cd: 6, max: 1 }, skill: { name: '圣光区', desc: '放下灯火：为己方恢复生命与理智，并照出隐身者', icon: '🏮', cd: 13 }, ult: { name: '破晓', desc: '自己与附近队友回满生命和理智、无敌 2 秒，并眩晕附近怪物', icon: '🌅', time: 2 } },
} satisfies Record<string, HeroDef>;
export type HeroId = keyof typeof HEROES;
export const HERO_IDS = Object.keys(HEROES) as HeroId[];

/** 近战连段：windup 出手到命中的时间，gap 到下一击的间隔 */
export interface Swing { dmg: number; windup: number; gap: number; reach: number; arc: number; push: number }
/** 挥砍动画相对关键帧的放慢倍数，要和下面的 windup 一致 */
export const TEMPO = 1.4;
export const SWINGS: Record<'warden' | 'rivet', Swing[]> = {
  warden: [{ dmg: 43, windup: 0.14, gap: 0.48, reach: 3.1, arc: 0.45, push: 1.4 }, { dmg: 43, windup: 0.14, gap: 0.48, reach: 3.1, arc: 0.45, push: 1.4 }, { dmg: 70, windup: 0.24, gap: 0.8, reach: 3.4, arc: 0.55, push: 4 }],
  rivet: [{ dmg: 70, windup: 0.31, gap: 0.95, reach: 3.4, arc: 0.2, push: 4 }, { dmg: 70, windup: 0.31, gap: 0.95, reach: 3.4, arc: 0.2, push: 4 }],
};
/** 弹反：窗口时长、两次弹反之间的最短间隔、怪物出手前多久亮出提示 */
export const PARRY = { window: 0.24, cd: 0.5, cue: 0.34, maxDelay: 0.25 };
export const SPELL = { binder: { dmg: 27, gap: 0.44, speed: 29, turn: 1.3, life: 1.9 }, whisper: { dmg: 27, charge: 0.6, cd: 2, san: 4 }, lantern: { dmg: 29, gap: 0.48, speed: 29, turn: 0.6, life: 1.8 }, beam: { heal: 42, dmg: 42, range: 20 }, punch: { dmg: 45, bonus: 60, wall: 55, time: 0.42, speed: 18 }, hook: { range: 30, speed: 18, time: 1.7 }, glide: 13.5, blink: 5, leap: [7.5, 11] };

// ---------- 怪物 ----------
export interface MonsterDef { name: string; hp: number; speed: number; damage: number; xp: number; melee: number; windup: number; cooldown: number; range: number; bolt: number; burst: number; scale: number; tier: number; fear: number; /** 平时的察觉距离 */ sense: number; /** 先跟踪再动手 */ stalk: boolean; /** 扑击伤害，0 表示不会扑击 */ pounce: number }
export const MONSTERS = {
  deep: { name: '深潜者', hp: 150, speed: 3.85, damage: 24, xp: 45, melee: 2.5, windup: 0.56, cooldown: 1.6, range: 2.1, bolt: 0, burst: 0, scale: 1, tier: 0, fear: 1, sense: 19, stalk: true, pounce: 36 },
  cult: { name: '邪教徒', hp: 110, speed: 2.45, damage: 15, xp: 50, melee: 0, windup: 0.75, cooldown: 2.8, range: 24, bolt: 19, burst: 3, scale: 1, tier: 0, fear: 0.6, sense: 21, stalk: false, pounce: 0 },
  brute: { name: '深潜者祭司', hp: 460, speed: 2.8, damage: 46, xp: 120, melee: 3.3, windup: 0.85, cooldown: 2.1, range: 2.8, bolt: 0, burst: 0, scale: 1.42, tier: 1, fear: 1.6, sense: 17, stalk: false, pounce: 0 },
  shog: { name: '修格斯', hp: 3200, speed: 2.2, damage: 48, xp: 420, melee: 6, windup: 0.95, cooldown: 2.1, range: 5, bolt: 16, burst: 5, scale: 2.1, tier: 3, fear: 3.5, sense: 19, stalk: false, pounce: 0 },
  lure: { name: '诱灯者', hp: 280, speed: 3.75, damage: 34, xp: 110, melee: 2.8, windup: 0.52, cooldown: 1.5, range: 2.4, bolt: 0, burst: 0, scale: 1.16, tier: 1, fear: 1.8, sense: 6.5, stalk: false, pounce: 52 },
  fry: { name: '深潜幼体', hp: 58, speed: 4.1, damage: 9, xp: 17, melee: 1.75, windup: 0.44, cooldown: 1.5, range: 1.45, bolt: 0, burst: 0, scale: 0.62, tier: 0, fear: 0.3, sense: 18, stalk: false, pounce: 0 },
} satisfies Record<string, MonsterDef>;
export type MonsterId = keyof typeof MONSTERS;
export const MONSTER_IDS = Object.keys(MONSTERS) as MonsterId[];
export const THREAT = { hp: 0.19, damage: 0.11, /** 带搭档时怪物更耐打 */ mate: 1.2 };
/** 怪物强度随难度变化 */
export const TIER_HP = [0.8, 1.05, 1.4], TIER_DMG = [0.55, 0.86, 1.3];
/** 难度更多体现在行为上：同时扑上来的近战数量、出手前摇倍率、AI 调查员对真人的伤害 */
export const TIER_PACK = [1, 2, 3], TIER_WIND = [1.2, 1, 0.86], TIER_RIVAL = [0.32, 0.5, 0.82];
/** 开局这么多秒内，AI 调查员只对贴近的真人动手，免得刚落地就被围攻 */
export const TRUCE = [120, 90, 75];
/** AI 调查员对真人的伤害从 start 起步，RAMP 秒内升到该难度的水平：开局遭遇战要有还手和撤退的余地 */
export const RIVAL_START = 0.36, RIVAL_RAMP = 180;
/** 潜行：走得慢，但怪物更难察觉；从背后或趁其不备出手算暗杀 */
export const STEALTH = { low: 0.5, speed: 0.5, detect: 0.42, run: 1.35, melee: 2.6, spell: 1.7 };

export type Mode = 'ffa' | 'duo' | 'coop';
export const MODE_NAME: Record<Mode, string> = { ffa: '各自为战', duo: '双人小队', coop: '全员合作' };
export const DIFF_NAME = ['初访者', '老练者', '无可救药'];
export const BOT_NAMES = ['渡鸦', '奥古斯特', '夜莺', '莫里亚蒂', '黑荆棘', '伊莎贝尔', '钟表匠', '掘墓人', '灰鸽', '维克托', '药剂师', '哑先知', '海因里希', '白蜡', '蜡像师', '洛伦佐'];

// ---------- 委托：每局随机两条，活着带回来才结算 ----------
export type JobId = 'deep' | 'cult' | 'lure' | 'relic' | 'brink' | 'rich' | 'sneak' | 'brute' | 'boss' | 'quiet';
export const JOBS: Record<JobId, { name: string; desc: string; need: number; money: number; xp: number }> = {
  deep: { name: '清理码头', desc: '放逐 4 只深潜者', need: 4, money: 600, xp: 120 }, cult: { name: '打断仪式', desc: '放逐 3 名邪教徒', need: 3, money: 600, xp: 120 }, lure: { name: '熄灭假灯', desc: '找出并放逐 1 只诱灯者', need: 1, money: 700, xp: 150 },
  relic: { name: '禁忌藏品', desc: '带着至少一件禁忌遗物撤离', need: 1, money: 900, xp: 150 }, brink: { name: '疯狂边缘', desc: '撤离时理智低于 40', need: 1, money: 650, xp: 140 }, rich: { name: '满载而归', desc: '带出价值 £3500 的东西', need: 3500, money: 700, xp: 140 },
  sneak: { name: '无声之刃', desc: '暗杀 2 只怪物', need: 2, money: 650, xp: 140 }, brute: { name: '拔除祭司', desc: '放逐 1 名深潜者祭司', need: 1, money: 700, xp: 150 }, boss: { name: '弑神者', desc: '放逐教堂里的修格斯', need: 1, money: 2600, xp: 500 }, quiet: { name: '过客', desc: '撤离时没有击倒任何调查员', need: 1, money: 450, xp: 90 },
};
export const JOB_IDS = Object.keys(JOBS) as JobId[];
/** 紧张感调度：平静超过 gap 秒就派出跟踪者；每过一分钟间隔缩短 step 秒，不低于 min */
export const PACE = { clear: 54, gap: 62, step: 7, min: 26, diff: [1.2, 1, 0.72], relief: 30 };
