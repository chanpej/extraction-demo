import type { EarKind } from '../sim/protocol';

/** 声纹：附近的敌人每发出声音，就在准星周围对应的方向画出波形和箭头。圆环正上方是正前方，正下方是背后 */
export const EARS: Record<EarKind, { name: string; icon: string; c: string }> = {
  step: { name: '脚步', icon: '👟', c: '#f0e6cc' }, melee: { name: '兵器', icon: '⚔️', c: '#ff9a70' }, spell: { name: '法术', icon: '🔮', c: '#c39aff' }, skill: { name: '技能', icon: '💥', c: '#ffc060' }, beast: { name: '怪物', icon: '🐙', c: '#9af0a2' }, search: { name: '翻找', icon: '📦', c: '#e8d070' },
};
/** s 是发声者编号（0 为不明来源），a 是世界方位角，d 强弱 0–1，m 约多少米 */
export interface Echo { s: number; k: EarKind; a: number; to: number; d: number; m: number; t: number; hold: number }
/** 多久没再出声就消失；几米内算贴身 */
const LIFE = 1.3, CLOSE = 8, BARS = 13, wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** 声源在圆环上的角度：0 正前、正值在右、±π 背后 */
export const bearing = (yaw: number, a: number) => wrap(Math.atan2(-Math.sin(yaw), -Math.cos(yaw)) - a);
/** 方向几乎重合的声源合成一束，以最近的那个为准 */
export function cluster(list: Echo[], gap = 0.24) { const out: { e: Echo; n: number }[] = []; for (const e of [...list].sort((p, q) => p.m - q.m)) { const g = out.find(o => Math.abs(wrap(o.e.a - e.a)) < gap); if (g) g.n++; else out.push({ e, n: 1 }); } return out; }

export class Ears {
  private g: CanvasRenderingContext2D; private list: Echo[] = []; private t = 0; private blank = true; enabled = true;
  constructor(private el: HTMLCanvasElement) { this.g = el.getContext('2d')!; }
  clear() { this.list = []; this.wipe(); }
  private wipe() { if (!this.blank) this.g.clearRect(0, 0, this.el.width, this.el.height); this.blank = true; }
  add(s: number, k: EarKind, a: number, d: number, m: number) {
    const e = this.list.find(x => (s ? x.s === s : !x.s && Math.abs(wrap(x.to - a)) < 0.3)); if (!e) { this.list.push({ s, k, a, to: a, d, m, t: 0, hold: 0 }); return; }
    e.to = a; e.d = d; e.m = m; e.t = 0; if (k !== 'step' && k !== 'beast') { e.k = k; e.hold = 0.8; } else if (e.hold <= 0) e.k = k; // 出招的图标多留一会儿，不被脚步盖掉
  }
  update(dt: number, yaw: number) {
    this.t += dt; for (const e of this.list) { e.t += dt; e.hold -= dt; e.a += wrap(e.to - e.a) * (1 - Math.exp(-14 * dt)); } this.list = this.list.filter(e => e.t < LIFE); if (!this.enabled || !this.list.length) { this.wipe(); return; }
    const W = this.el.width; this.g.clearRect(0, 0, W, W); this.blank = false; for (const { e, n } of cluster(this.list).reverse()) this.draw(e, n, bearing(yaw, e.a), W / 2, W / 520); this.g.globalAlpha = 1;
  }
  private draw(e: Echo, n: number, phi: number, C: number, k: number) {
    const g = this.g, s = EARS[e.k], near = Math.max(0.15, 1 - e.m / 32), close = e.m <= CLOSE, fade = Math.min(1, (LIFE - e.t) / 0.5), wide = 0.16 + 0.12 * near, R = 160 * k, amp = (18 + 34 * near) * k, color = close ? '#ff6a52' : s.c, at = (r: number, a = phi): [number, number] => [C + Math.sin(a) * r, C - Math.cos(a) * r];
    g.globalAlpha = fade * (0.55 + 0.45 * near); g.strokeStyle = g.fillStyle = color; g.lineCap = 'round'; g.shadowColor = '#000'; g.shadowBlur = 3 * k;
    g.lineWidth = (3 + 1.2 * near) * k; g.beginPath(); for (let i = 0; i < BARS; i++) { const u = (i / (BARS - 1)) * 2 - 1, wave = 0.4 + 0.6 * Math.abs(Math.sin(this.t * 12 + i * 1.7 + e.s) * Math.cos(this.t * 7 - i * 0.9)), len = Math.max(1.5 * k, amp * Math.cos(u * 1.4) * wave); g.moveTo(...at(R, phi + u * wide)); g.lineTo(...at(R + len, phi + u * wide)); } g.stroke();
    const tip = R + amp + (22 + 8 * near) * k, base = R + amp + 6 * k, half = ((9 + 5 * near) * k) / base; g.beginPath(); g.moveTo(...at(tip)); g.lineTo(...at(base, phi - half)); g.lineTo(...at(base + 3 * k)); g.lineTo(...at(base, phi + half)); g.closePath(); g.fill();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${17 * k}px sans-serif`; g.fillText(s.icon, ...at(R - 16 * k)); g.font = `700 ${13 * k}px "Microsoft YaHei",sans-serif`; g.shadowBlur = 5 * k; g.fillText(`${e.m}米${n > 1 ? ` ×${n}` : ''}`, ...at(R - 38 * k)); g.shadowBlur = 0;
  }
}
