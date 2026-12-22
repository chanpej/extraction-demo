import type { AugId, TalentId, Talents, Gear } from './build';
import type { AgentId, Mode } from './config';
import type { Cmd, FighterState } from './fighter';
import type { Profile } from './profile';

export type V3 = [number, number, number];
/** [唯一编号, 种类, 护甲剩余耐久?] */
export type Item = [number, string, number?];

export interface RoomOpts { mode: Mode; bots: number; diff: number }
export type Op =
  | { k: 'agent'; id: AgentId } | { k: 'name'; name: string } | { k: 'buy'; id: string } | { k: 'sell'; i: number } | { k: 'sellLoot' }
  | { k: 'equip'; i: number; slot?: number } | { k: 'unequip'; slot: 'w0' | 'w1' | 'armor' | 'pack' | 'bag'; i?: number } | { k: 'talent'; id: TalentId } | { k: 'respec' };

export type C2S =
  | { t: 'hello'; token: string } | { t: 'op'; op: Op } | { t: 'ping'; c: number }
  | { t: 'solo'; diff: number } | { t: 'quick' } | { t: 'create' } | { t: 'join'; code: string } | { t: 'opts'; o: RoomOpts } | { t: 'start' } | { t: 'leave' }
  | { t: 'cmd'; c: Cmd } | { t: 'open'; id: number } | { t: 'close' } | { t: 'take'; u: number } | { t: 'use'; u: number } | { t: 'drop'; u: number }
  | { t: 'pick'; i: number } | { t: 'reroll' } | { t: 'pause'; on: boolean } | { t: 'quit' };

export interface BoxInfo { id: number; name: string; tier: number; p: V3; ry: number; kind: 0 | 1 | 2; empty: boolean } // kind 0 固定箱 1 背包 2 空投
export interface AgentInfo { id: number; name: string; agent: AgentId; team: number; bot: boolean }
export interface MemberInfo { name: string; agent: AgentId; level: number; host: boolean; you: boolean; state: 'lobby' | 'alive' | 'dead' | 'out' }
export interface Score { name: string; agent: AgentId; bot: boolean; out: boolean; value: number; kills: number; you?: boolean }
/** [编号, x, y, z, yaw, pitch, 武器编码, 标记位, 生命比例] */
export type Pose = [number, number, number, number, number, number, number, number, number];
export const FLAG = { cloak: 1, invul: 2, ult: 4, reveal: 8, ally: 16, slow: 32 };
/** [编号, 种类序号, x, z, yaw, pitch, 生命比例, 标记位] 标记位 1=瞄准中 8=透视 */
export type MechPose = [number, number, number, number, number, number, number, number];
export interface SelfState { f: FighterState; hp: [number, number, number]; mx: [number, number, number]; med: [number, number]; ex: [number, number]; k: number; lv: number; xp: number; inv: boolean }
export interface WallInfo { id: number; p: V3; yaw: number; ally: boolean; hp: number; left: number }
export interface ZoneInfo { id: number; p: V3; r: number; left: number; ally: boolean }
export interface Settle { xp: number; level: number; levels: number; money: number }

export type S2C =
  | { t: 'error'; m: string } | { t: 'pong'; c: number } | { t: 'profile'; p: Profile } | { t: 'left' }
  | { t: 'joined'; code: string; kind: 'solo' | 'quick' | 'private' }
  | { t: 'lobby'; members: MemberInfo[]; playing: boolean; opts: RoomOpts; last: Score[]; auto: number }
  | { t: 'start'; id: number; agent: AgentId; x: number; z: number; agents: AgentInfo[]; boxes: BoxInfo[]; walls: WallInfo[]; zones: ZoneInfo[]; ext: { x: number; z: number }[]; wait: number; solo: boolean; mode: Mode; tal: Talents }
  | { t: 'agentAdd'; a: AgentInfo } | { t: 'go' } | { t: 's'; ts: number; ack: number; me: SelfState | null; sp: number; ps: Pose[]; ms: MechPose[]; mk: [number, number, number][]; left: number }
  | { t: 'inv'; gear: Gear; armor: number; bag: Item[]; cap: number } | { t: 'box'; id: number; name: string; items: Item[]; hidden: number } | { t: 'shut' }
  | { t: 'boxAdd'; b: BoxInfo } | { t: 'boxSet'; id: number; empty: boolean }
  | { t: 'aug'; own: AugId[]; pending: number; choices: AugId[]; rerolls: number }
  | { t: 'shot'; id: number; g: string; e: V3[] } | { t: 'hit'; hits: [number, number, number, number, number][] } // [x, y, z, 伤害, 0 普通 1 爆头 2 击杀 3 护盾]
  | { t: 'hurt'; p: V3; n: number } | { t: 'chain'; a: V3; b: V3 }
  | { t: 'nade'; n: number; p: V3; v: V3 } | { t: 'boom'; n: number; p: V3; r: number; k: 'nade' | 'aug' | 'rocket' | 'slam' }
  | { t: 'bolt'; n: number; p: V3; v: V3; k: 0 | 1 | 2 } | { t: 'boltEnd'; n: number }
  | { t: 'wall'; w: WallInfo } | { t: 'wallSet'; id: number; hp: number } | { t: 'zone'; z: ZoneInfo } | { t: 'fx'; k: 'pulse' | 'phoenix' | 'heal' | 'ult'; p: V3; id: number }
  | { t: 'gone'; id: number; how: 'dead' | 'out'; p: V3; a: string; b: string; g: string; you: 0 | 1 | 2 } | { t: 'mechGone'; id: number; p: V3; kind: number }
  | { t: 'note'; m: string; c: string; big?: boolean } | { t: 'threat'; n: number } | { t: 'drop'; x: number; z: number; eta: number }
  | { t: 'over'; win: boolean; reason: string; items: string[]; kills: number; mechs: number; time: number; augs: AugId[]; settle: Settle | null };
