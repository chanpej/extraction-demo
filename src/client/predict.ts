import * as THREE from 'three';
import { MATCH } from '../sim/config';
import { BTN, STEP, ULTT_KEY, ULT_KEY, differs, type Cmd, type Fighter, type FighterState } from '../sim/fighter';

/** 自己的角色：先在本地算出结果，再用服务器快照核对。不碰画面，无画面联机测试也用这一份 */
export class Predictor {
  q: number; hist: { c: Cmd; s: FighterState }[] = []; corrections = 0; offset: number | null = null;
  constructor(readonly f: Fighter, private base = 0, private time: () => number = () => performance.now()) { this.q = base; }
  /** 用最快到达的包估计服务器时钟 */
  clock(ts: number) { const s = ts - this.time(); if (this.offset === null || s > this.offset || s < this.offset - 300) this.offset = s; else this.offset += (s - this.offset) * 0.01; }
  get now() { return this.time() + (this.offset ?? 0); }
  /** 画面上其他单位所处的服务器时刻 */
  get view() { return this.now - MATCH.interp; }
  step(c: Cmd) { const r = this.f.step(c); this.hist.push({ c, s: this.f.snap() }); if (this.hist.length > 180) this.hist.shift(); return r; }
  /** 预测与服务器不一致时，回到服务器状态并重放尚未确认的输入；返回画面需要平滑掉的位移 */
  reconcile(state: FighterState, ack: number): THREE.Vector3 | null {
    const f = this.f, at = this.hist.find(h => h.c.q === ack); this.hist = this.hist.filter(h => h.c.q >= ack);
    if (at) { const du = state.n[ULT_KEY] - at.s.n[ULT_KEY]; if (Math.abs(du) > 1e-4 && f.ultT <= 0 && at.s.n[ULTT_KEY] <= 0 && state.n[ULTT_KEY] <= 0) { f.ult = THREE.MathUtils.clamp(f.ult + du, 0, 1); for (const h of this.hist) h.s.n[ULT_KEY] += du; } if (!differs(at.s, state)) return null; } else if (ack !== this.base && this.hist.length) return null;
    const before = f.pos.clone(); f.restore(state); for (const h of this.hist) { if (h.c.q > ack) f.step(h.c); h.s = f.snap(); } this.corrections++; return before.sub(f.pos);
  }
}

/** 输入缓冲：稍早按下的键先记着，能用时立刻生效，连点和落地起跳才不会丢 */
const HOLD: [number, number][] = [[BTN.fire, 0.34], [BTN.jump, 0.13], [BTN.shift, 0.16], [BTN.skill, 0.2], [BTN.ult, 0.2]];
export class InputBuffer {
  private left = new Map<number, number>(); private once = 0;
  press(b: number) { const t = HOLD.find(h => h[0] === b)?.[1]; if (t) this.left.set(b, t); else this.once |= b; }
  clear() { this.left.clear(); this.once = 0; }
  /** 本步要发送的按键位 */
  take(f: Fighter): number {
    let b = this.once; this.once = 0;
    for (const [k, t] of this.left) { if (t <= 0) { this.left.delete(k); continue; } this.left.set(k, t - STEP); if (k !== BTN.jump || f.grounded || f.airJ < f.mods.airJumps) b |= k; }
    return b;
  }
  /** 已经生效的键不再重复触发 */
  used(b: number) { this.left.delete(b); }
}
