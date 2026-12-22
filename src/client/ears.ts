import type { EarKind } from '../sim/protocol';

/** 声纹：把听到的动静画成准星周围的声波。越近波形越高、越集中 */
export const EARS: Record<EarKind, { name: string; icon: string; c: string }> = {
  step: { name: '脚步', icon: '👣', c: '#f0e6cc' }, melee: { name: '兵器', icon: '⚔️', c: '#ff8a68' }, spell: { name: '法术', icon: '🔮', c: '#c39aff' }, skill: { name: '技能', icon: '💥', c: '#ffc060' }, beast: { name: '怪物', icon: '🐾', c: '#8fdc96' }, search: { name: '翻找', icon: '📦', c: '#e8d070' },
};
interface Echo { k: EarKind; a: number; d: number; m: number; t: number; seed: number }
const LIFE = 1.05, BARS = 15, wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Ears {
  private g: CanvasRenderingContext2D; private list: Echo[] = []; private loud = 0; private t = 0; private blank = true; private spike = 0; enabled = true;
  constructor(private el: HTMLCanvasElement) { this.g = el.getContext('2d')!; }
  clear() { this.list = []; this.loud = this.spike = 0; this.wipe(); }
  private wipe() { if (!this.blank) this.g.clearRect(0, 0, this.el.width, this.el.height); this.blank = true; }
  /** a 是世界方位角，d 强弱，m 距离档 */
  add(k: EarKind, a: number, d: number, m: number) { const e = this.list.find(x => x.k === k && Math.abs(wrap(x.a - a)) < 0.3); if (e) { e.a += wrap(a - e.a) * 0.6; e.d = Math.max(d, e.d * 0.7); e.m = m; e.t = 0; } else { this.list.push({ k, a, d, m, t: 0, seed: Math.random() * 9 }); if (this.list.length > 9) this.list.shift(); } }
  /** 自己弄出的一声响动 */
  burst(v: number) { this.spike = Math.max(this.spike, v); }
  /** yaw 是视角；own 是自己此刻的脚步音量 0–1 */
  update(dt: number, yaw: number, own: number) {
    this.t += dt; this.spike = Math.max(0, this.spike - dt * 1.8); const want = Math.max(own, this.spike); this.loud += (want - this.loud) * (1 - Math.exp(-(want > this.loud ? 16 : 5) * dt)); for (const e of this.list) e.t += dt; this.list = this.list.filter(e => e.t < LIFE); if (!this.enabled || (!this.list.length && this.loud < 0.03)) { this.wipe(); return; }
    const g = this.g, W = this.el.width, C = W / 2, k = W / 520, fwd = Math.atan2(-Math.sin(yaw), -Math.cos(yaw)); g.clearRect(0, 0, W, W); this.blank = false; g.lineCap = 'round';
    for (const e of this.list) {
      const s = EARS[e.k], fade = Math.min(1, e.t * 12) * (1 - (e.t / LIFE) ** 2), phi = wrap(fwd - e.a), wide = 0.16 + 0.05 * e.m, R = (168 + e.t * 16) * k, amp = (9 + 40 * e.d) * k; g.strokeStyle = s.c; g.lineWidth = 2.6 * k; g.globalAlpha = fade * (0.45 + 0.55 * e.d); g.beginPath();
      for (let i = 0; i < BARS; i++) { const u = (i / (BARS - 1)) * 2 - 1, env = Math.cos(u * 1.45) ** 1.5, wave = 0.35 + 0.65 * Math.abs(Math.sin(this.t * 13 + i * 1.7 + e.seed) * Math.cos(this.t * 7.3 - i * 0.9)), len = Math.max(1.2 * k, amp * env * wave), a = phi + u * wide, x = Math.sin(a), y = -Math.cos(a); g.moveTo(C + x * R, C + y * R); g.lineTo(C + x * (R + len), C + y * (R + len)); } g.stroke();
      g.globalAlpha = fade * 0.95; const x = C + Math.sin(phi) * (R - 17 * k), y = C - Math.cos(phi) * (R - 17 * k); g.font = `${14 * k}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.icon, x, y); g.font = `700 ${10.5 * k}px "Microsoft YaHei",sans-serif`; g.fillStyle = s.c; g.shadowColor = '#000'; g.shadowBlur = 4 * k; g.fillText(e.m ? `${e.m * 10}+米` : '近处', C + Math.sin(phi) * (R - 36 * k), C - Math.cos(phi) * (R - 36 * k)); g.shadowBlur = 0;
    }
    if (this.loud > 0.03) { const n = 13, y = C + 108 * k; g.globalAlpha = Math.min(0.85, 0.25 + this.loud); g.strokeStyle = this.loud > 0.65 ? '#ff9a6a' : this.loud > 0.3 ? '#e8d8a8' : '#9fc8b0'; g.lineWidth = 2.4 * k; g.beginPath(); for (let i = 0; i < n; i++) { const u = (i - (n - 1) / 2) / n, h = (1 + 17 * this.loud * Math.cos(u * 2.6) * (0.35 + 0.65 * Math.abs(Math.sin(this.t * 11 + i * 1.3)))) * k, x = C + (i - (n - 1) / 2) * 5.2 * k; g.moveTo(x, y - h / 2); g.lineTo(x, y + h / 2); } g.stroke(); } g.globalAlpha = 1;
  }
}
