import type { EarKind } from '../sim/protocol';

/** 声纹：看不见的敌人每发出声音，就在屏幕外圈的大矩形上、对应的方向画出波形和箭头。上边是前方，下边是背后 */
export const EARS: Record<EarKind, { name: string; icon: string; c: string }> = {
  step: { name: '脚步', icon: '👟', c: '#f0e6cc' }, melee: { name: '兵器', icon: '⚔️', c: '#ff9a70' }, spell: { name: '法术', icon: '🔮', c: '#c39aff' }, skill: { name: '技能', icon: '💥', c: '#ffc060' }, beast: { name: '怪物', icon: '🐙', c: '#9af0a2' }, search: { name: '翻找', icon: '📦', c: '#e8d070' },
};
/** s 是发声者编号（0 为不明来源），a 是世界方位角，d 强弱 0–1，m 约多少米；v 是显示程度，看得见本人时降到 0 */
export interface Echo { s: number; k: EarKind; a: number; to: number; d: number; m: number; t: number; hold: number; v: number; ask: number; seen: boolean }
/** 多久没再出声就消失；几米内算贴身 */
const LIFE = 1.3, CLOSE = 8, BARS = 15, wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** 声源相对视线的角度：0 正前、正值在右、±π 背后 */
export const bearing = (yaw: number, a: number) => wrap(Math.atan2(-Math.sin(yaw), -Math.cos(yaw)) - a);
/** 方向几乎重合的声源合成一束，以最近的那个为准 */
export function cluster(list: Echo[], gap = 0.2) { const out: { e: Echo; n: number }[] = []; for (const e of [...list].sort((p, q) => p.m - q.m)) { const g = out.find(o => Math.abs(wrap(o.e.a - e.a)) < gap); if (g) g.n++; else out.push({ e, n: 1 }); } return out; }
/** 从中心朝 phi 方向射出，落在半宽 w、半高 h 的矩形边上的哪一点；返回从左上角起顺时针量的周长位置 */
export function rim(phi: number, w: number, h: number) { const x = Math.sin(phi), y = -Math.cos(phi), k = Math.min(w / Math.max(Math.abs(x), 1e-6), h / Math.max(Math.abs(y), 1e-6)), px = x * k, py = y * k; return py <= -h + 1e-3 ? px + w : px >= w - 1e-3 ? 2 * w + py + h : py >= h - 1e-3 ? 2 * w + 2 * h + (w - px) : 4 * w + 2 * h + (h - py); }
/** 周长位置对应的坐标与朝外的方向 */
export function along(t: number, w: number, h: number) { const P = 4 * (w + h), s = ((t % P) + P) % P; if (s < 2 * w) return { x: s - w, y: -h, nx: 0, ny: -1 }; if (s < 2 * (w + h)) return { x: w, y: s - 2 * w - h, nx: 1, ny: 0 }; if (s < 4 * w + 2 * h) return { x: w - (s - 2 * w - 2 * h), y: h, nx: 0, ny: 1 }; return { x: -w, y: h - (s - 4 * w - 2 * h), nx: -1, ny: 0 }; }

export class Ears {
  private g: CanvasRenderingContext2D; private list: Echo[] = []; private t = 0; private blank = true; enabled = true;
  constructor(private el: HTMLCanvasElement) { this.g = el.getContext('2d')!; el.style.display = 'none'; }
  clear() { this.list = []; this.wipe(); }
  private wipe() { if (!this.blank) this.el.style.display = 'none'; this.blank = true; }
  add(s: number, k: EarKind, a: number, d: number, m: number) {
    const e = this.list.find(x => (s ? x.s === s : !x.s && Math.abs(wrap(x.to - a)) < 0.3)); if (!e) { this.list.push({ s, k, a, to: a, d, m, t: 0, hold: 0, v: 0, ask: 0, seen: false }); return; }
    e.to = a; e.d = d; e.m = m; e.t = 0; if (k !== 'step' && k !== 'beast') { e.k = k; e.hold = 0.8; } else if (e.hold <= 0) e.k = k; // 出招的图标多留一会儿，不被脚步盖掉
  }
  /** seen 回答“这个发声者此刻是不是看得见”，看得见就不画 */
  update(dt: number, yaw: number, seen: (s: number) => boolean) {
    this.t += dt; for (const e of this.list) { e.t += dt; e.hold -= dt; e.a += wrap(e.to - e.a) * (1 - Math.exp(-14 * dt)); if ((e.ask -= dt) <= 0) { e.ask = 0.12; e.seen = !!e.s && seen(e.s); } e.v += (+!e.seen - e.v) * (1 - Math.exp(-14 * dt)); } this.list = this.list.filter(e => e.t < LIFE);
    const show = this.enabled ? cluster(this.list.filter(e => !e.seen || e.v > 0.05)) : []; if (!show.length) { this.wipe(); return; } const W = innerWidth, H = innerHeight, g = this.g; if (this.el.width !== W || this.el.height !== H) { this.el.width = W; this.el.height = H; } else g.clearRect(0, 0, W, H); if (this.blank) { this.el.style.display = 'block'; this.blank = false; }
    const k = Math.min(1.5, H / 820), w = W * 0.29, h = H * 0.29; g.save(); g.translate(W / 2, H * 0.48); g.globalAlpha = 0.12 * Math.max(...show.map(o => o.e.v)); g.strokeStyle = '#f0e6cc'; g.lineWidth = 1; g.strokeRect(-w, -h, w * 2, h * 2); for (const { e, n } of show.reverse()) this.draw(e, n, bearing(yaw, e.a), w, h, k); g.restore();
  }
  private draw(e: Echo, n: number, phi: number, w: number, h: number, k: number) {
    const g = this.g, s = EARS[e.k], near = Math.max(0.15, 1 - e.m / 32), wide = (40 + 46 * near) * k, amp = (16 + 24 * near) * k, t0 = rim(phi, w, h), p = along(t0, w, h);
    g.globalAlpha = e.v * Math.min(1, (LIFE - e.t) / 0.5) * (0.6 + 0.4 * near); g.strokeStyle = g.fillStyle = e.m <= CLOSE ? '#ff5a44' : s.c; g.lineCap = 'round'; g.shadowColor = '#000'; g.shadowBlur = 4 * k; g.lineWidth = (3.2 + 1.4 * near) * k; g.beginPath();
    for (let i = 0; i < BARS; i++) { const u = (i / (BARS - 1)) * 2 - 1, q = along(t0 + u * wide, w, h), wave = 0.4 + 0.6 * Math.abs(Math.sin(this.t * 12 + i * 1.7 + e.s) * Math.cos(this.t * 7 - i * 0.9)), len = Math.max(2 * k, amp * Math.cos(u * 1.4) * wave); g.moveTo(q.x, q.y); g.lineTo(q.x + q.nx * len, q.y + q.ny * len); } g.stroke();
    const dx = Math.sin(phi), dy = -Math.cos(phi), base = amp + 5 * k, size = (9 + 5 * near) * k, bx = p.x + dx * base, by = p.y + dy * base, len = size * 1.7; g.beginPath(); g.moveTo(bx + dx * len, by + dy * len); g.lineTo(bx - dy * size, by + dx * size); g.lineTo(bx + dx * size * 0.4, by + dy * size * 0.4); g.lineTo(bx + dy * size, by - dx * size); g.closePath(); g.fill();
    const ix = p.x - p.nx * 24 * k, iy = p.y - p.ny * 18 * k; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${19 * k}px sans-serif`; g.fillText(s.icon, ix, iy); g.font = `700 ${14 * k}px "Microsoft YaHei",sans-serif`; g.fillText(`${e.m}米${n > 1 ? ` ×${n}` : ''}`, ix, p.ny ? iy - p.ny * 21 * k : iy + 21 * k); g.shadowBlur = 0;
  }
}
