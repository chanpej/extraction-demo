import { HEROES, PLAYER, type HeroId } from './config';
import { CHARMS, ITEMS, type CharmId } from './items';

// ---------- 流派与印记 ----------
/** 四种印记：命中叠层，两种不同的印记碰在一起会触发反应 */
export type School = 'blood' | 'fire' | 'curse' | 'steam';
export const SCHOOLS: Record<School, { name: string; icon: string; color: number; mark: string; does: string }> = {
  blood: { name: '血祭', icon: '🩸', color: 0xe0404a, mark: '血痕', does: '持续流血' }, fire: { name: '炉火', icon: '🔥', color: 0xff8a2a, mark: '灼烧', does: '持续灼烧' },
  curse: { name: '深渊', icon: '🐙', color: 0xa86aff, mark: '诅咒', does: '每层受到的伤害 +4%' }, steam: { name: '汽轮', icon: '⚙️', color: 0x6fd0dc, mark: '汽蚀', does: '3 层减速，叠满 5 层过压爆裂' },
};
export const SCHOOL_IDS = Object.keys(SCHOOLS) as School[];
/** 每个职业的攻击天生带一种印记 */
export const NATIVE: Record<HeroId, School> = { warden: 'blood', rivet: 'steam', binder: 'curse', lantern: 'fire' };
export type ReactId = 'boil' | 'rite' | 'rend' | 'ghost' | 'blast' | 'bind';
export const REACTS: Record<ReactId, { of: [School, School]; name: string; color: number; desc: string }> = {
  boil: { of: ['blood', 'fire'], name: '沸血', color: 0xff5a30, desc: '血液沸腾，目标越残，伤害越高' }, rite: { of: ['blood', 'curse'], name: '献祭', color: 0xe050c0, desc: '造成伤害，并为你和附近队友恢复生命与理智' },
  rend: { of: ['blood', 'steam'], name: '撕裂', color: 0xff8a90, desc: '所有血痕一次爆开，层数越多越痛' }, ghost: { of: ['fire', 'curse'], name: '鬼火', color: 0x9a7aff, desc: '炸开幽焰，把诅咒传给周围的敌人' },
  blast: { of: ['fire', 'steam'], name: '蒸汽爆', color: 0xffd8a0, desc: '大范围爆炸，震飞并打断敌人' }, bind: { of: ['curse', 'steam'], name: '禁锢', color: 0x70b0ff, desc: '触手缠住目标，使其无法移动' },
};
export const REACT_IDS = Object.keys(REACTS) as ReactId[];
export const reactOf = (a: School, b: School): ReactId => REACT_IDS.find(k => REACTS[k].of.includes(a) && REACTS[k].of.includes(b) && a !== b)!;
/** 印记持续时间、层数上限、每层每秒伤害、每层易伤；反应的间隔与基础伤害；同队不同人触发算“合击” */
export const MARK = { time: 6, max: 5, dot: { blood: 3.2, fire: 4.2, curse: 0, steam: 0 } as Record<School, number>, vuln: 0.04, slowAt: 3, react: 1, combo: 1.5, dmg: { boil: 34, rite: 38, rend: 16, ghost: 40, blast: 46, bind: 40 } as Record<ReactId, number>, /** 汽蚀叠满时的过压 */ burst: 42, /** 死亡时印记传染的距离 */ spill: 4.5 };
/** 同流派集齐的张数对应的效果 */
export const SET = { one: 1, two: 2, four: 4, /** 只有一张时，每第几次命中附带印记 */ every: 3 };
/** 一张、两张、四张各自的效果 */
export const setText = (s: School, hero: HeroId): [string, string, string] => [NATIVE[hero] === s ? `你的攻击天生附带${SCHOOLS[s].mark}` : `每第 ${SET.every} 次命中附带${SCHOOLS[s].mark}`, NATIVE[hero] === s ? `每次命中多叠 1 层${SCHOOLS[s].mark}` : `每次命中都附带${SCHOOLS[s].mark}`, `${SCHOOLS[s].mark}威力翻倍，相关反应伤害 +60%`];
export const countSchools = (augs: Iterable<AugId>): Record<School, number> => { const n = { blood: 0, fire: 0, curse: 0, steam: 0 }; for (const id of augs) { const s = augment(id).school; if (s) n[s]++; } return n; };

// ---------- 禁忌契约（局内三选一） ----------
export type AugTier = 'silver' | 'gold' | 'prism';
export const TIER_NAME: Record<AugTier, string> = { silver: '低语', gold: '誓言', prism: '禁忌' };
export const AUGMENTS = [
  // 觉醒：开局第一次选择，决定这一局的打法
  { id: 'w_wave', tier: 'prism', hero: 'warden', school: 'blood', icon: '🌙', name: '月牙血刃', desc: '三连斩的最后一击挥出一道血刃，穿透 14 米内的所有敌人' }, { id: 'w_duel', tier: 'prism', hero: 'warden', school: 'blood', icon: '⚔️', name: '以血还血', desc: '弹反后恢复 35 生命，4 秒内的下一击造成 2.2 倍伤害并叠 3 层血痕' }, { id: 'w_shadow', tier: 'prism', hero: 'warden', school: 'blood', icon: '🌑', name: '影袭', desc: '钩爪后隐身 2.5 秒，现身的第一击伤害 +80%，击杀立刻刷新钩爪' },
  { id: 'r_quake', tier: 'prism', hero: 'rivet', school: 'steam', icon: '🌋', name: '震地锤', desc: '每第 3 锤砸裂地面，震飞 5 米内的敌人' }, { id: 'r_engine', tier: 'prism', hero: 'rivet', school: 'steam', icon: '🚂', name: '全速引擎', desc: '冲拳蓄力快一倍、冷却 -45%，命中叠 3 层汽蚀' }, { id: 'r_fort', tier: 'prism', hero: 'rivet', school: 'steam', icon: '🏰', name: '移动堡垒', desc: '力场附近受到的伤害 -35%；力场消失时爆炸，重创周围敌人' },
  { id: 'b_split', tier: 'prism', hero: 'binder', school: 'curse', icon: '🕸️', name: '分裂虚空', desc: '虚空弹命中后裂成两枚，追踪附近的敌人' }, { id: 'b_whisper', tier: 'prism', hero: 'binder', school: 'curse', icon: '🌀', name: '低语风暴', desc: '三重低语变成五重，冷却 -25%' }, { id: 'b_pact', tier: 'prism', hero: 'binder', school: 'curse', icon: '🐙', name: '触手亲缘', desc: '深渊触手范围 +35%、时间 +60%；敌人死在触手里会立刻刷新它' },
  { id: 'l_flare', tier: 'prism', hero: 'lantern', school: 'fire', icon: '💥', name: '爆燃', desc: '灯焰弹命中时爆开，烧到 3.5 米内的所有敌人' }, { id: 'l_judge', tier: 'prism', hero: 'lantern', school: 'fire', icon: '⚡', name: '审判光链', desc: '光链同时连接附近另外两个敌人，伤害 +25%' }, { id: 'l_sanct', tier: 'prism', hero: 'lantern', school: 'fire', icon: '⛪', name: '焚罪圣所', desc: '圣光区会灼烧踏入的敌人；站在里面的己方伤害 +25%' },
  // 血祭
  { id: 'leech', tier: 'silver', school: 'blood', icon: '🩸', name: '血契', desc: '造成伤害的 8% 转化为生命，目标流血时翻倍' }, { id: 'frenzy', tier: 'silver', school: 'blood', icon: '🐺', name: '嗜血', desc: '每次击杀攻速 +10%，最多叠 5 层，持续 12 秒' }, { id: 'execute', tier: 'gold', school: 'blood', icon: '⚰️', name: '临终祷告', desc: '对生命低于 35% 的敌人伤害 +50%' }, { id: 'thorns', tier: 'gold', school: 'blood', icon: '🌵', name: '荆棘冠', desc: '把受到伤害的 35% 反弹给攻击者，并留下 2 层血痕' },
  { id: 'glass', tier: 'prism', school: 'blood', icon: '🔮', name: '玻璃之躯', desc: '伤害 +60%，但失去全部护盾' }, { id: 'moon', tier: 'prism', school: 'blood', icon: '🌕', name: '血月', desc: '血痕上限提高到 8 层，目标每有一层，你对它的伤害 +6%' },
  // 炉火
  { id: 'cinder', tier: 'silver', school: 'fire', icon: '🕯️', name: '余烬', desc: '灼烧伤害 +80%' }, { id: 'kindle', tier: 'silver', school: 'fire', icon: '🔥', name: '助燃', desc: '对灼烧中的敌人伤害 +25%' }, { id: 'wildfire', tier: 'gold', school: 'fire', icon: '🌾', name: '野火', desc: '灼烧会不断蔓延到 5 米内的其他敌人' }, { id: 'boom', tier: 'gold', school: 'fire', icon: '💥', name: '尸爆', desc: '击杀敌人时引发爆炸并点燃周围，可以连锁' },
  { id: 'surge', tier: 'gold', school: 'fire', icon: '🔆', name: '炉心过热', desc: '大招充能 +60%，释放大招时点燃 10 米内的敌人' }, { id: 'phoenix', tier: 'prism', school: 'fire', icon: '🦅', name: '不死契约', desc: '首次受到致命伤时，恢复 60% 生命、无敌 1.5 秒，并点燃周围' },
  // 深渊
  { id: 'hex', tier: 'silver', school: 'curse', icon: '🧿', name: '恶咒', desc: '诅咒每层的易伤从 4% 提高到 8%' }, { id: 'calm', tier: 'silver', school: 'curse', icon: '🧊', name: '铁石心肠', desc: '理智流失 -45%' }, { id: 'abyss', tier: 'gold', school: 'curse', icon: '🕳️', name: '深渊回望', desc: '理智低于 50 时，伤害 +30%' }, { id: 'chain', tier: 'gold', school: 'curse', icon: '🔗', name: '连锁诅咒', desc: '每第 4 次命中会弹向附近 2 个敌人，造成 60% 伤害' },
  { id: 'tentacle', tier: 'prism', school: 'curse', icon: '🦑', name: '寄生触须', desc: '每第 6 次命中，在目标脚下唤出触手缠住敌人' },
  // 汽轮
  { id: 'rapid', tier: 'silver', school: 'steam', icon: '⏱️', name: '急促齿轮', desc: '普攻间隔 -15%' }, { id: 'light', tier: 'silver', school: 'steam', icon: '🪶', name: '空骨', desc: '移速 +10%，位移技能冷却 -20%' }, { id: 'barrier', tier: 'silver', school: 'steam', icon: '🔵', name: '黄铜外壳', desc: '护盾上限 +40，提前 1.5 秒开始恢复' }, { id: 'cool', tier: 'silver', school: 'steam', icon: '❄️', name: '冷却管', desc: 'E 技能冷却 -30%' },
  { id: 'frost', tier: 'gold', school: 'steam', icon: '🌊', name: '深海寒意', desc: '命中使目标减速 35%，持续 1.5 秒' }, { id: 'pressure', tier: 'gold', school: 'steam', icon: '🧨', name: '高压', desc: '每移动 16 米蓄满压力：下一击伤害翻倍，并震退周围敌人' }, { id: 'echo', tier: 'prism', school: 'steam', icon: '🔁', name: '回声', desc: 'E 技能可以储存 2 次，冷却 -15%' },
  // 不属于任何流派
  { id: 'reach', tier: 'silver', icon: '🦾', name: '长臂之影', desc: '近战距离 +25%，法术飞行速度 +25%' }, { id: 'spring', tier: 'silver', icon: '🐸', name: '蛙足', desc: '可以在空中再跳一次' }, { id: 'doctor', tier: 'silver', icon: '🩺', name: '瘟疫医师', desc: '用药时间减半，效果 +50%' },
  { id: 'greed', tier: 'gold', icon: '💰', name: '贪婪之触', desc: '背包每 £500 伤害 +5%（最多 +50%）。超过 £2000 时附近的人都能感知到你' }, { id: 'nose', tier: 'gold', icon: '🔍', name: '鬣狗之鼻', desc: '搜索速度翻倍，每个新箱子多 1 件物品' }, { id: 'first', tier: 'gold', icon: '🗡️', name: '暗处一击', desc: '对满状态的敌人伤害 +40%' }, { id: 'smuggle', tier: 'gold', icon: '🚪', name: '走私暗门', desc: '撤离读秒减半，背包 +4 格' }, { id: 'ghost', tier: 'gold', icon: '🌫️', name: '雾行', desc: '使用位移技能后隐身 1.5 秒' },
  { id: 'twin', tier: 'prism', icon: '♊', name: '双生', desc: '近战每次命中追加 40% 伤害；法术多射出一枚' }, { id: 'catalyst', tier: 'prism', icon: '⚗️', name: '催化剂', desc: '反应伤害 +80%，触发间隔减半' }, { id: 'midas', tier: 'prism', icon: '👑', name: '黄衣之印', desc: '击杀的敌人必定额外掉落一件稀有以上物品' }, { id: 'titan', tier: 'prism', icon: '🗿', name: '巨人之血', desc: '最大生命 +120，移速 -8%' },
] as const satisfies readonly { id: string; tier: AugTier; icon: string; name: string; desc: string; school?: School; hero?: HeroId }[];
export type AugId = (typeof AUGMENTS)[number]['id'];
export interface Augment { id: AugId; tier: AugTier; icon: string; name: string; desc: string; school?: School; hero?: HeroId }
const BY = new Map<string, Augment>(AUGMENTS.map(a => [a.id, a as Augment])); export const augment = (id: AugId): Augment => BY.get(id)!;
export const xpNeed = (level: number) => 25 + level * 45;
/** 局内等级带来的成长；开局只有普攻、副技能和位移 */
export const GROW = { skillAt: 2, ultAt: 4, base: 0.79, dmg: 0.07, hp: 9 };
/** 等级带来的伤害倍率，4 级时正好是 1；超过 50 表示不受等级影响（测试与菜单用） */
export const levelPower = (level: number) => (level > 50 ? 1 : GROW.base + (level - 1) * GROW.dmg);
/** 第一次给出本职业的三种觉醒；之后三个选项偏向已经走上的流派，不属于流派的最多一张 */
export function offer(owned: ReadonlySet<AugId>, level: number, avoid: readonly AugId[] = [], hero?: HeroId): AugId[] {
  const all = AUGMENTS as readonly Augment[]; if (hero && !all.some(a => a.hero && owned.has(a.id))) return all.filter(a => a.hero === hero).map(a => a.id).sort(() => Math.random() - 0.5);
  const prism = Math.min(0.32, 0.12 + level * 0.03), gold = Math.min(0.5, 0.35 + level * 0.03), r = Math.random(), tier: AugTier = r < prism ? 'prism' : r < prism + gold ? 'gold' : 'silver', have = countSchools(owned), out: AugId[] = []; let plain = 0;
  const list = all.filter(a => !owned.has(a.id) && (!a.hero || (a.hero === hero && tier === 'prism'))).map(a => ({ a, k: (a.tier === tier ? 0 : 2) + (avoid.includes(a.id) ? 1 : 0) + Math.random() / (a.school && have[a.school] ? 1.7 : 1) + (a.hero ? 0.35 : 0) })).sort((x, y) => x.k - y.k);
  for (const { a } of list) { if (out.length === 3) break; if (!a.school && plain++) continue; out.push(a.id); } for (const { a } of list) if (out.length < 3 && !out.includes(a.id)) out.push(a.id);
  // 反应要靠别家的印记：三张里至少给一张
  if (hero && out.every(i => { const s = augment(i).school; return !s || s === NATIVE[hero]; })) { const x = list.find(({ a }) => a.school && a.school !== NATIVE[hero]); if (x) out[2] = x.a.id; } return out;
}

// ---------- 学识（局外永久成长，刻意保持小幅度） ----------
export type Branch = '猎杀' | '求生' | '搜刮';
export const BRANCHES: { id: Branch; icon: string; desc: string }[] = [{ id: '猎杀', icon: '🗡️', desc: '打得更狠' }, { id: '求生', icon: '🕯️', desc: '活得更久' }, { id: '搜刮', icon: '🧳', desc: '赚得更多' }];
/** 第 1–4 层分别要先在本系更低的层里投入几点 */
export const TIER_NEED = [0, 3, 6, 9];
export const TALENTS = [
  { id: 'atk', branch: '猎杀', tier: 0, icon: '🔪', name: '熟练手法', desc: '普攻间隔 -2%', max: 3 }, { id: 'ultstart', branch: '猎杀', tier: 0, icon: '🔆', name: '蓄势待发', desc: '开局大招充能 +10%', max: 3 }, { id: 'skillcd', branch: '猎杀', tier: 1, icon: '✨', name: '仪式专精', desc: 'E 技能冷却 -4%', max: 3 }, { id: 'ambush', branch: '猎杀', tier: 1, icon: '🌑', name: '暗处出手', desc: '暗杀伤害 +8%', max: 2 }, { id: 'veteran', branch: '猎杀', tier: 2, icon: '📈', name: '身经百战', desc: '局内经验 +5%', max: 2 }, { id: 'choice', branch: '猎杀', tier: 3, icon: '🎴', name: '老猎人的眼光', desc: '每局多换 1 次契约', max: 1 },
  { id: 'hp', branch: '求生', tier: 0, icon: '❤️', name: '强健体魄', desc: '最大生命 +6', max: 3 }, { id: 'calm', branch: '求生', tier: 0, icon: '🧘', name: '坚定意志', desc: '理智流失 -6%', max: 3 }, { id: 'shift', branch: '求生', tier: 1, icon: '💨', name: '身轻如燕', desc: '位移技能冷却 -5%', max: 3 }, { id: 'medic', branch: '求生', tier: 1, icon: '🩹', name: '久病成医', desc: '急救包和镇定剂效果 +8%', max: 2 }, { id: 'ward', branch: '求生', tier: 2, icon: '🛡️', name: '及时喘息', desc: '护盾提前 0.4 秒开始恢复', max: 2 }, { id: 'grit', branch: '求生', tier: 3, icon: '🔥', name: '困兽', desc: '每局一次：生命低于 30% 时护盾立刻回满', max: 1 },
  { id: 'search', branch: '搜刮', tier: 0, icon: '🖐️', name: '巧手', desc: '搜索速度 +12%', max: 3 }, { id: 'bag', branch: '搜刮', tier: 0, icon: '🎒', name: '暗袋', desc: '背包 +1 格', max: 3 }, { id: 'extract', branch: '搜刮', tier: 1, icon: '⚓', name: '熟门熟路', desc: '撤离读秒 -0.5 秒', max: 3 }, { id: 'appraise', branch: '搜刮', tier: 1, icon: '💷', name: '鉴赏眼光', desc: '出售价格 +4%', max: 3 }, { id: 'broker', branch: '搜刮', tier: 2, icon: '📋', name: '讨价还价', desc: '委托赏金 +15%', max: 2 }, { id: 'scent', branch: '搜刮', tier: 3, icon: '👃', name: '寻宝直觉', desc: '小地图上好箱子的显示范围 50 → 80 米', max: 1 },
] as const;
export type TalentId = (typeof TALENTS)[number]['id'];
export type Talents = Partial<Record<TalentId, number>>;
/** 本系在更低的层里一共投了几点 */
export const below = (t: Talents, id: TalentId) => { const me = TALENTS.find(x => x.id === id)!; return TALENTS.reduce((s, x) => s + (x.branch === me.branch && x.tier < me.tier ? (t[x.id] ?? 0) : 0), 0); };
export const unlocked = (t: Talents, id: TalentId) => below(t, id) >= TIER_NEED[TALENTS.find(x => x.id === id)!.tier];
export const levelNeed = (level: number) => 250 + level * 120;

// ---------- 汇总：所有加成最后都落到这一张表上 ----------
export interface Mods { hp: number; shield: number; shieldDelay: number; speed: number; airJumps: number; dmg: number; atk: number; reach: number; shiftCd: number; shiftMax: number; skillCd: number; skillMax: number; ultRate: number; mag: number; ghost: boolean; twin: boolean; bag: number; medTime: number; medHeal: number; search: number; extract: number; calm: number; /** 大招是否已解锁 */ ultOn: boolean; volley: number; charge: number; punchCd: number; /** 暗杀伤害与局内经验的倍率 */ sneak: number; xp: number }
export interface Gear { c: [string | null, string | null]; armor: string | null; pack: string | null; /** 执掌的禁忌遗物 */ r: string | null }
export function buildMods(hero: HeroId, augs: ReadonlySet<AugId>, t: Talents, gear: Pick<Gear, 'pack' | 'c'>, level = 99, /** 职业专精等级 */ mast = 0): Mods {
  const up = level > 50 ? 0 : level - 1;
  const a = HEROES[hero], h = (id: AugId) => augs.has(id), r = (id: TalentId) => t[id] ?? 0, c = (id: CharmId) => gear.c.reduce((s, x) => s + (x && ITEMS[x].charm === id ? CHARMS[id].v[ITEMS[x].rarity] : 0), 0);
  return {
    hp: a.hp + up * GROW.hp + r('hp') * 6 + (mast >= 2 ? 5 : 0) + (mast >= 6 ? 5 : 0) + c('heart') + (h('titan') ? 120 : 0), shield: h('glass') ? 0 : a.shield + (h('barrier') ? 40 : 0), shieldDelay: PLAYER.shieldDelay - (h('barrier') ? 1.5 : 0) - r('ward') * 0.4, speed: a.speed * (1 + c('wind')) * (h('light') ? 1.1 : 1) * (h('titan') ? 0.92 : 1), airJumps: h('spring') ? 1 : 0,
    dmg: (1 + c('edge')) * (h('glass') ? 1.6 : 1), atk: (h('rapid') ? 0.85 : 1) * (1 - r('atk') * 0.02), reach: h('reach') ? 1.25 : 1, shiftCd: a.shift.cd * (h('light') ? 0.8 : 1) * (1 - c('cog')) * (1 - r('shift') * 0.05) * (mast >= 4 ? 0.97 : 1), shiftMax: a.shift.max, skillCd: a.skill.cd * (h('cool') ? 0.7 : 1) * (h('echo') ? 0.85 : 1) * (1 - c('cog')) * (1 - r('skillcd') * 0.04) * (mast >= 7 ? 0.97 : 1), skillMax: level < GROW.skillAt ? 0 : h('echo') ? 2 : 1,
    ultRate: h('surge') ? 1.6 : 1, mag: a.mag, ghost: h('ghost') || h('w_shadow'), twin: h('twin'), bag: PLAYER.bag + r('bag') + (h('smuggle') ? 4 : 0) + (gear.pack ? ITEMS[gear.pack].power! : 0), medTime: h('doctor') ? 0.5 : 1, medHeal: (h('doctor') ? 1.5 : 1) * (1 + r('medic') * 0.08), sneak: 1 + r('ambush') * 0.08, xp: 1 + r('veteran') * 0.05, search: (h('nose') ? 2 : 1) * (1 + r('search') * 0.12), extract: (h('smuggle') ? 0.5 : 1) * (1 - r('extract') * 0.05), ultOn: level >= GROW.ultAt, volley: h('b_whisper') ? 5 : 3, charge: h('r_engine') ? 2 : 1, punchCd: h('r_engine') ? 0.55 : 1, calm: (h('calm') ? 0.55 : 1) * (1 - Math.min(0.7, c('mind'))) * (1 - r('calm') * 0.06),
  };
}
