export interface P2 { x: number; z: number }

/** 1 米网格 A*，只覆盖地面层 */
export class Nav {
  readonly n: number; readonly blocked: Uint8Array;
  private cost: Float32Array; private prev: Int32Array; private mark: Uint32Array; private shut: Uint32Array; private stamp = 1;
  constructor(readonly half: number) {
    this.n = half * 2; const c = this.n * this.n;
    this.blocked = new Uint8Array(c); this.cost = new Float32Array(c); this.prev = new Int32Array(c); this.mark = new Uint32Array(c); this.shut = new Uint32Array(c);
  }
  /** 只遍历障碍周围的格子 */
  private each(cx: number, cz: number, r: number, f: (x: number, z: number) => boolean) {
    const lo = (v: number) => Math.max(0, Math.floor(v - r + this.half)), hi = (v: number) => Math.min(this.n, Math.ceil(v + r + this.half));
    for (let j = lo(cz); j < hi(cz); j++) for (let i = lo(cx); i < hi(cx); i++) if (f(i + 0.5 - this.half, j + 0.5 - this.half)) this.blocked[j * this.n + i] = 1;
  }
  /** 可旋转的矩形障碍，yaw 与 three.js 的 rotation.y 一致 */
  blockRect(cx: number, cz: number, hw: number, hd: number, yaw = 0, pad = 0.55) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    this.each(cx, cz, Math.hypot(hw, hd) + pad, (x, z) => { const dx = x - cx, dz = z - cz; return Math.abs(dx * c - dz * s) < hw + pad && Math.abs(dx * s + dz * c) < hd + pad; });
  }
  blockCircle(cx: number, cz: number, r: number, pad = 0.55) { this.each(cx, cz, r + pad, (x, z) => Math.hypot(x - cx, z - cz) < r + pad); }

  /** 重新开放一个格子（码头栈桥架在水面上） */
  free(x: number, z: number) { this.blocked[this.cell(x, z)] = 0; }
  private cell(x: number, z: number) { const c = (v: number) => Math.max(0, Math.min(this.n - 1, Math.floor(v + this.half))); return c(z) * this.n + c(x); }
  private point(c: number): P2 { return { x: (c % this.n) + 0.5 - this.half, z: Math.floor(c / this.n) + 0.5 - this.half }; }
  isFree(x: number, z: number) { return Math.abs(x) < this.half && Math.abs(z) < this.half && !this.blocked[this.cell(x, z)]; }
  private freeCell(x: number, z: number) {
    const c = this.cell(x, z); if (!this.blocked[c]) return c;
    const ci = c % this.n, cj = Math.floor(c / this.n);
    for (let r = 1; r < 14; r++) {
      let best = -1, bd = Infinity;
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= this.n || j >= this.n || this.blocked[j * this.n + i]) continue;
        const d = di * di + dj * dj; if (d < bd) { bd = d; best = j * this.n + i; }
      }
      if (best >= 0) return best;
    }
    return -1;
  }
  randomNear(x: number, z: number, rMin: number, rMax: number): P2 | null {
    for (let k = 0; k < 24; k++) { const a = Math.random() * Math.PI * 2, r = rMin + Math.random() * (rMax - rMin), p = { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r }; if (this.isFree(p.x, p.z)) return p; }
    return null;
  }
  clearLine(a: P2, b: P2) {
    const d = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.ceil(d / 0.25);
    for (let i = 1; i <= steps; i++) if (!this.isFree(a.x + ((b.x - a.x) * i) / steps, a.z + ((b.z - a.z) * i) / steps)) return false;
    return true;
  }
  path(from: P2, to: P2): P2[] {
    const n = this.n, s = this.freeCell(from.x, from.z), g = this.freeCell(to.x, to.z); if (s < 0 || g < 0) return [];
    if (++this.stamp > 4e9) { this.stamp = 1; this.mark.fill(0); this.shut.fill(0); }
    const { cost, prev, mark, shut, blocked, stamp } = this, open = stamp, gi = g % n, gj = Math.floor(g / n);
    const h = (c: number) => { const a = Math.abs((c % n) - gi), b = Math.abs(Math.floor(c / n) - gj); return (Math.max(a, b) + 0.414 * Math.min(a, b)) * 1.15; }; // 略微高估，换取大地图上的速度
    const heap: [number, number][] = [[h(s), s]]; cost[s] = 0; prev[s] = -1; mark[s] = open;
    while (heap.length) {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        let i = 0;
        for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= last[0]) break; heap[i] = heap[c]; i = c; }
        heap[i] = last;
      }
      const c = top[1]; if (c === g) break; if (shut[c] === stamp) continue; shut[c] = stamp;
      const ci = c % n, cj = Math.floor(c / n);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const i = ci + di, j = cj + dj; if ((!di && !dj) || i < 0 || j < 0 || i >= n || j >= n) continue;
        const m = j * n + i; if (blocked[m] || (di && dj && (blocked[cj * n + i] || blocked[j * n + ci]))) continue;
        const nc = cost[c] + (di && dj ? 1.414 : 1); if (mark[m] === open && nc >= cost[m]) continue;
        cost[m] = nc; prev[m] = c; mark[m] = open;
        const node: [number, number] = [nc + h(m), m]; let k = heap.push(node) - 1;
        while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= node[0]) break; heap[k] = heap[p]; k = p; }
        heap[k] = node;
      }
    }
    if (s !== g && mark[g] !== open) return [];
    const raw: P2[] = []; for (let c = g; c !== -1; c = prev[c]) raw.push(this.point(c)); raw.reverse();
    const out: P2[] = []; let i = 0;
    while (i < raw.length - 1) { let j = Math.min(raw.length - 1, i + 28); while (j > i + 1 && !this.clearLine(raw[i], raw[j])) j--; out.push(raw[j]); i = j; }
    return out.length ? out : raw;
  }
}
