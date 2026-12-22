import type * as THREE from 'three';
import { MARK, NATIVE, SCHOOL_IDS, SET, levelPower, reactOf, type ReactId, type School } from './build';
import type { Monster } from './monster';
import type { Agent } from './room';

export interface Mark { n: number; t: number; by: Agent | null }
export type Marks = Record<School, Mark>;
export const newMarks = (): Marks => ({ blood: { n: 0, t: 0, by: null }, fire: { n: 0, t: 0, by: null }, curse: { n: 0, t: 0, by: null }, steam: { n: 0, t: 0, by: null } });
/** 每种印记 4 位，合成一个整数随快照下发 */
export const packMarks = (m: Marks) => SCHOOL_IDS.reduce((s, k, i) => s | (Math.min(15, m[k].n) << (i * 4)), 0);
export const unpackMarks = (v: number): Record<School, number> => ({ blood: v & 15, fire: (v >> 4) & 15, curse: (v >> 8) & 15, steam: (v >> 12) & 15 });
type Unit = Agent | Monster;
export interface MarkHost {
  foes(team: number): { x: Unit; c: THREE.Vector3 }[]; center(x: Unit): THREE.Vector3; alive(x: Unit): boolean; life(x: Unit): number; sees(a: THREE.Vector3, b: THREE.Vector3): boolean;
  /** 不触发命中效果的直接伤害，返回实际数值 */ harm(by: Agent, x: Unit, n: number): number; push(x: Unit, from: THREE.Vector3, v: number): void; stagger(x: Unit, t: number): void; root(x: Unit, t: number): void;
  /** 为 by 和附近队友恢复 */ bless(by: Agent, hp: number, san: number): void; tell(k: ReactId, x: Unit, by: Agent, n: number, combo: boolean): void; /** 过压的表现 */ burst(x: Unit, by: Agent, n: number): void;
}

/** 印记的叠加、持续伤害与反应 */
export class Reactor {
  constructor(private h: MarkHost) {}
  /** 印记与反应共用的威力：等级、护符、玻璃之躯等都算在内 */
  power(by: Agent, s: School) { return by.f.mods.dmg * levelPower(by.level) * (by.sets[s] >= SET.four ? 2 : 1); }
  /** 一次普通命中：天生的印记，加上选过的流派；只有一张时隔几下才附带一次 */
  hit(by: Agent, x: Unit) { const own = NATIVE[by.f.hero]; this.add(x, own, by, by.sets[own] >= SET.two ? 2 : 1); for (const s of SCHOOL_IDS) if (s !== own && (by.sets[s] >= SET.two || (by.sets[s] && by.hits % SET.every === 0))) this.add(x, s, by, 1); }
  add(x: Unit, s: School, by: Agent, n = 1) {
    if (!this.h.alive(x)) return; const m = x.marks[s]; m.n = Math.min(MARK.max + (s === 'blood' && by.augs.has('moon') ? 3 : 0), m.n + n); m.t = MARK.time; m.by = by; if (s === 'steam' && m.n >= MARK.max) { m.n = 0; this.h.stagger(x, 0.4); this.h.burst(x, by, this.h.harm(by, x, MARK.burst * this.power(by, 'steam'))); return; } if (x.reactT > 0) return;
    for (const o of SCHOOL_IDS) if (o !== s && x.marks[o].n > 0) { this.react(x, s, o, by, x.marks[o].by); return; }
  }
  private react(x: Unit, s: School, o: School, by: Agent, other: Agent | null) {
    const k = reactOf(s, o), combo = !!other && other !== by && other.team === by.team, h = this.h, blood = x.marks.blood.n, at = h.center(x).clone(), P = by.f.mods.dmg * levelPower(by.level) * (by.augs.has('catalyst') ? 1.8 : 1) * (by.sets[s] >= SET.four || by.sets[o] >= SET.four ? 1.6 : 1) * (combo ? MARK.combo : 1), D = MARK.dmg[k] * P;
    x.marks[s].n = x.marks[o].n = 0; x.reactT = MARK.react * (by.augs.has('catalyst') ? 0.5 : 1); by.f.ult = Math.min(1, by.f.ult + 0.02); if (combo) { by.f.ult = Math.min(1, by.f.ult + 0.04); other!.f.ult = Math.min(1, other!.f.ult + 0.06); }
    const around = (r: number, f: (u: Unit, d: number) => void) => { for (const t of h.foes(by.team)) { const d = t.c.distanceTo(at); if (d < r && (t.x === x || h.sees(at, t.c))) f(t.x, d); } }; let n = 0;
    if (k === 'boil') n = h.harm(by, x, D * (1 + 1.4 * (1 - h.life(x)))); else if (k === 'rend') n = h.harm(by, x, D * Math.max(1, blood)); else if (k === 'rite') { n = h.harm(by, x, D); h.bless(by, 16 * Math.sqrt(P), 5); } else if (k === 'bind') { h.root(x, 1.4); n = h.harm(by, x, D); }
    else if (k === 'ghost') around(4.5, u => { const e = h.harm(by, u, D * (u === x ? 1 : 0.7)); if (u === x) n = e; else if (h.alive(u)) { u.marks.curse = { n: Math.min(MARK.max, u.marks.curse.n + 2), t: MARK.time, by }; } });
    else around(5, (u, d) => { const e = h.harm(by, u, D * (1 - (d / 5) * 0.4)); if (u === x) n = e; if (h.alive(u)) { h.push(u, at, u === x ? 6 : 10); h.stagger(u, 0.45); } });
    h.tell(k, x, by, n, combo);
  }
  /** 死者身上的印记传给旁边的敌人；若它们带着别的印记，当场引爆 */
  spill(x: Unit, by: Agent) { const c = this.h.center(x).clone(), has = SCHOOL_IDS.filter(s => x.marks[s].n > 0); if (!has.length) return; const near = this.h.foes(by.team).filter(t => t.x !== x && t.c.distanceTo(c) < MARK.spill); for (const t of near) for (const s of has) if (this.h.alive(t.x)) this.add(t.x, s, x.marks[s].by?.alive ? x.marks[s].by! : by, 1); }
  /** 每步推进：倒计时、每半秒一跳的持续伤害、野火蔓延 */
  tick(x: Unit, dt: number) {
    if (x.reactT > 0) x.reactT -= dt; let any = false; for (const s of SCHOOL_IDS) { const m = x.marks[s]; if (m.n && (m.t -= dt) <= 0) m.n = 0; if (m.n) any = true; } if (!any) return; if ((x.dotT -= dt) > 0) return; x.dotT = 0.5;
    for (const s of SCHOOL_IDS) { const m = x.marks[s], by = m.by; if (!m.n || !by || !MARK.dot[s]) continue; this.h.harm(by, x, MARK.dot[s] * m.n * 0.5 * this.power(by, s) * (s === 'fire' && by.augs.has('cinder') ? 1.8 : 1)); if (!this.h.alive(x)) return; if (s === 'fire' && by.augs.has('wildfire') && (x.spread = !x.spread)) { const c = this.h.center(x), next = this.h.foes(by.team).filter(t => t.x !== x && !t.x.marks.fire.n && t.c.distanceTo(c) < 5).sort((p, q) => p.c.distanceTo(c) - q.c.distanceTo(c))[0]; if (next) this.add(next.x, 'fire', by, 2); } }
  }
  /** 目标身上的印记让这次攻击增加多少 */
  static bonus(a: Agent, x: Unit) { const m = x.marks, v = Math.min(0.6, m.curse.n * MARK.vuln * (a.augs.has('hex') ? 2 : 1) * (a.sets.curse >= SET.four ? 2 : 1)); return (1 + v) * (m.fire.n && a.augs.has('kindle') ? 1.25 : 1) * (a.augs.has('moon') ? 1 + 0.06 * m.blood.n : 1); }
}
