import type { Cmd, FighterState } from './fighter';
export type V3 = [number, number, number];
/** [物品唯一编号, 物品种类] */
export type Item = [number, string];

export type C2S =
  | { t: 'join'; name: string; code: string } | { t: 'start' } | { t: 'leave' } | { t: 'quit' } | { t: 'ping'; c: number }
  | { t: 'cmd'; c: Cmd } | { t: 'open'; id: number } | { t: 'close' } | { t: 'take'; u: number } | { t: 'put'; u: number };

export interface BoxInfo { id: number; name: string; tier: number; p: V3; small: boolean; empty: boolean }
export interface MemberInfo { id: number; name: string; color: number; host: boolean; state: 'lobby' | 'alive' | 'dead' | 'out' }
export interface Score { name: string; color: number; out: boolean; value: number; kills: number }
/** [编号, x, y, z, yaw, pitch, 武器] */
export type Pose = [number, number, number, number, number, number, number];
export interface SelfState { f: FighterState; hp: number; sh: number; ar: number; med: number; ex: number; k: number }

export type S2C =
  | { t: 'error'; m: string } | { t: 'pong'; c: number } | { t: 'joined'; id: number; code: string }
  | { t: 'lobby'; members: MemberInfo[]; playing: boolean; last: Score[] }
  | { t: 'start'; x: number; z: number; boxes: BoxInfo[]; ext: { x: number; z: number }[]; wait: number }
  | { t: 'go' } | { t: 's'; ts: number; ack: number; me: SelfState; ps: Pose[]; left: number }
  | { t: 'bag'; items: Item[]; cap: number } | { t: 'box'; id: number; name: string; items: Item[]; hidden: number } | { t: 'shut' }
  | { t: 'boxAdd'; b: BoxInfo } | { t: 'boxSet'; id: number; empty: boolean }
  | { t: 'shot'; id: number; w: number; o: V3; e: V3[] } | { t: 'hit'; head: boolean; kill: boolean } | { t: 'hurt'; p: V3 }
  | { t: 'nade'; n: number; p: V3; v: V3 } | { t: 'boom'; n: number; p: V3 }
  | { t: 'gone'; id: number; how: 'dead' | 'out'; p: V3; msg: string } | { t: 'note'; m: string; c: string }
  | { t: 'over'; win: boolean; reason: string; items: string[]; kills: number; time: number };
