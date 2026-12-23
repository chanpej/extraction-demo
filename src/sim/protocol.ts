import type { AugId, ReactId, TalentId, Talents, Gear } from './build';
import type { HeroId, JobId, Mode } from './config';
import type { Cmd, FighterState } from './fighter';
import type { FacId, GoalId } from './office';
import type { Profile } from './profile';

export type V3 = [number, number, number];
/** [唯一编号, 种类, 护甲剩余耐久?] */
export type Item = [number, string, number?];
export interface RoomOpts { mode: Mode; bots: number; diff: number; /** 是否出现在房间列表里；关掉后只能凭房间号加入 */ open?: boolean }
/** 房间列表里的一行 */
export interface RoomInfo { code: string; host: string; n: number; max: number; mode: Mode; bots: number; diff: number; playing: boolean }
export type Op = { k: 'hero'; id: HeroId } | { k: 'name'; name: string } | { k: 'buy'; id: string } | { k: 'sell'; i: number } | { k: 'sellLoot' } | { k: 'equip'; i: number; slot?: number } | { k: 'unequip'; slot: 'c0' | 'c1' | 'armor' | 'pack' | 'bag' | 'r'; i?: number } | { k: 'talent'; id: TalentId } | { k: 'respec' } | { k: 'build'; id: FacId } | { k: 'craft'; id: string } | { k: 'deal'; i: number } | { k: 'claim'; id: GoalId } | { k: 'auto' } | { k: 'strip' };
export type C2S =
  | { t: 'hello'; token: string } | { t: 'op'; op: Op } | { t: 'ping'; c: number } | { t: 'solo'; diff: number; /** 训练场 */ drill?: boolean; /** AI 搭档的职业 */ mate?: HeroId | null } | { t: 'quick' } | { t: 'create' } | { t: 'rooms' } | { t: 'side'; n: number } | { t: 'join'; code: string } | { t: 'opts'; o: RoomOpts } | { t: 'start' } | { t: 'leave' }
  | { t: 'cmd'; c: Cmd } | { t: 'open'; id: number } | { t: 'close' } | { t: 'take'; u: number } | { t: 'use'; u: number } | { t: 'drop'; u: number } | { t: 'pick'; i: number } | { t: 'reroll' } | { t: 'pause'; on: boolean } | { t: 'quit' };
export interface BoxInfo { id: number; name: string; tier: number; p: V3; ry: number; kind: 0 | 1 | 2; empty: boolean } // kind 0 固定箱 1 遗物袋 2 降临祭品
export interface AgentInfo { id: number; name: string; hero: HeroId; team: number; bot: boolean; /** 专精等级，决定称号 */ ml: number }
export interface MemberInfo { name: string; hero: HeroId; level: number; ml: number; host: boolean; you: boolean; /** 双人小队模式里的队伍 0–2 */ side: number; state: 'lobby' | 'alive' | 'dead' | 'out' }
export interface Score { name: string; hero: HeroId; bot: boolean; out: boolean; value: number; kills: number; you?: boolean }
/** [编号, x, y, z, yaw, pitch, 标记位, 生命比例, 印记] */
export type Pose = [number, number, number, number, number, number, number, number, number];
export const FLAG = { cloak: 1, invul: 2, ult: 4, reveal: 8, ally: 16, slow: 32, block: 64, charge: 128, rage: 256, stun: 512, beam: 1024, root: 2048, low: 4096 };
/** [编号, 种类序号, x, z, yaw, 生命比例, 标记位] 标记位 1 蓄力中 2 已惊醒 4 跟踪中 8 透视 16 扑击中 32 力竭 64 蓄力扑击 128 即将命中（弹反提示） 512 眩晕 2048 定身 */
export type MonsterPose = [number, number, number, number, number, number, number, number];
export interface SelfState { f: FighterState; hp: [number, number, number]; mx: [number, number, number]; san: number; dread: number; med: [number, number]; ex: [number, number]; k: number; lv: number; xp: number; inv: boolean; /** 身上的印记；蓄势状态 1 以血还血 2 影袭 4 高压 */ mk: number; bf: number; /** 遗物冷却与引导 [剩余, 总长, 引导进度] */ rl: [number, number, number] }
export interface JobState { id: JobId; n: number; done: boolean }
export interface WallInfo { id: number; p: V3; yaw: number; ally: boolean; hp: number; left: number }
export type ZoneKind = 'light' | 'tent' | 'eye';
export interface ZoneInfo { id: number; k: ZoneKind; p: V3; r: number; left: number; ally: boolean }
export type BoomKind = 'corpse' | 'slam' | 'howl' | 'wall' | 'flare' | 'steam';
export interface Settle { xp: number; level: number; levels: number; money: number; jobs: { id: JobId; ok: boolean }[]; bonus: number; /** 图鉴新点亮的条目与奖金 */ fresh: string[]; found: number; /** 保险匣保住的 */ kept: string[]; /** 职业专精：from 是结算前的等级，have/need 是当前进度 */ hero: HeroId; from: number; lv: number; have: number; need: number }
/** 弹道种类：0 虚空弹 1 低语 2 灯焰 3 邪教咒 4 修格斯黏液 5 血刃 */
export type OrbKind = 0 | 1 | 2 | 3 | 4 | 5;
/** 声纹的种类：脚步、兵器、法术、技能与反应、怪物、翻找 */
export type EarKind = 'step' | 'melee' | 'spell' | 'skill' | 'beast' | 'search';
export type S2C =
  | { t: 'error'; m: string } | { t: 'pong'; c: number } | { t: 'profile'; p: Profile } | { t: 'left' } | { t: 'joined'; code: string; kind: 'solo' | 'quick' | 'private' }
  | { t: 'rooms'; list: RoomInfo[]; online: number; /** 服务器是否对局域网开放，以及朋友该打开的网址 */ open: boolean; lan: string[] }
  | { t: 'lobby'; members: MemberInfo[]; playing: boolean; opts: RoomOpts; last: Score[]; auto: number }
  | { t: 'start'; /** 自己的专精等级 */ ml: number; /** 输入序号从这里接着数，重连前的旧输入不会混进来 */ q: number; id: number; hero: HeroId; x: number; z: number; agents: AgentInfo[]; boxes: BoxInfo[]; walls: WallInfo[]; zones: ZoneInfo[]; ext: { x: number; z: number }[]; wait: number; solo: boolean; drill: boolean; mode: Mode; tal: Talents }
  | { t: 'agentAdd'; a: AgentInfo } | { t: 'go' } | { t: 's'; ts: number; ack: number; me: SelfState | null; sp: number; ps: Pose[]; ms: MonsterPose[]; mk: [number, number, number][]; left: number }
  | { t: 'inv'; gear: Gear; armor: number; bag: Item[]; cap: number } | { t: 'box'; id: number; name: string; items: Item[]; hidden: number } | { t: 'shut' } | { t: 'boxAdd'; b: BoxInfo } | { t: 'boxSet'; id: number; empty: boolean }
  | { t: 'aug'; lv: number; own: AugId[]; pending: number; choices: AugId[]; rerolls: number }
  | { t: 'act'; id: number; k: 'swing' | 'cast' | 'shift' | 'punch' | 'skill'; n: number; p?: V3 } // 其他角色的动作
  | { t: 'orb'; n: number; id: number; k: OrbKind; p: V3; v: V3; tg: number } | { t: 'orbEnd'; n: number; p: V3 } | { t: 'beam'; id: number; to: V3; heal: boolean }
  | { t: 'hit'; hits: [number, number, number, number, number][] } // [x, y, z, 数值, 0 普通 1 重击 2 击杀 3 被挡 4 治疗]
  | { t: 'hurt'; p: V3; n: number; b: 0 | 1 | 2 } // b 1 格挡 2 弹反
  | { t: 'react'; k: ReactId; p: V3; n: number; me: boolean; co: boolean } // 印记反应；co 表示与队友合击
  | { t: 'pop'; m: string; c: string } // 屏幕中央的短词
  | { t: 'ear'; s: number; k: EarKind; x: number; z: number; h: number; d: number } // 声纹：s 发声者编号（0 不明），x z 大致位置（近处准，远处按 5 米取整），h 在楼上 1 / 楼下 -1，d 强弱 0–1
  | { t: 'track'; l: [number, number, number, number][] } // 还在出声的东西挪到了哪里：编号、x、z、高低
  | { t: 'chain'; a: V3; b: V3 } | { t: 'jobs'; j: JobState[] } | { t: 'rumor'; r: { x: number; z: number; id: string } | null } | { t: 'toll'; p: V3; left: number } | { t: 'cry'; k: 'stalk' | 'notice' | 'chant'; m: number; x: number; z: number } | { t: 'boom'; p: V3; r: number; k: BoomKind } | { t: 'wall'; w: WallInfo } | { t: 'wallSet'; id: number; hp: number } | { t: 'zone'; z: ZoneInfo } | { t: 'fx'; k: 'pulse' | 'phoenix' | 'heal' | 'ult' | 'parry' | 'mad' | 'sneak' | 'rewind' | 'gate' | 'open'; p: V3; id: number }
  | { t: 'gone'; id: number; how: 'dead' | 'out'; p: V3; a: string; b: string; h: string; you: 0 | 1 | 2 } | { t: 'monGone'; id: number; p: V3; kind: number } | { t: 'note'; m: string; c: string; big?: boolean } | { t: 'threat'; n: number } | { t: 'drop'; x: number; z: number; eta: number }
  | { t: 'over'; win: boolean; reason: string; items: string[]; kills: number; mons: number; time: number; augs: AugId[]; settle: Settle | null };
