export interface P2 { x: number; z: number }

/** 1 米网格上的 A* 寻路，敌人只在地面层移动 */
export class Nav {
  readonly n: number;
  readonly blocked: Uint8Array;
  constructor(readonly half: number) { this.n = half * 2; this.blocked = new Uint8Array(this.n * this.n); }

  block(x0: number, z0: number, x1: number, z1: number, pad = 0.55) {
    for (let j = 0; j < this.n; j++) for (let i = 0; i < this.n; i++) {
      const x = i + 0.5 - this.half, z = j + 0.5 - this.half;
      if (x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad) this.blocked[j * this.n + i] = 1;
    }
  }
  private cell(x: number, z: number) {
    const c = (v: number) => Math.max(0, Math.min(this.n - 1, Math.floor(v + this.half)));
    return c(z) * this.n + c(x);
  }
  private point(c: number): P2 { return { x: (c % this.n) + 0.5 - this.half, z: Math.floor(c / this.n) + 0.5 - this.half }; }

  isFree(x: number, z: number) { return Math.abs(x) < this.half && Math.abs(z) < this.half && !this.blocked[this.cell(x, z)]; }
  private freeCell(x: number, z: number) {
    const c = this.cell(x, z);
    if (!this.blocked[c]) return c;
    const ci = c % this.n, cj = Math.floor(c / this.n);
    for (let r = 1; r < 14; r++) {
      let best = -1, bd = Infinity;
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= this.n || j >= this.n || this.blocked[j * this.n + i]) continue;
        const d = di * di + dj * dj;
        if (d < bd) { bd = d; best = j * this.n + i; }
      }
      if (best >= 0) return best;
    }
    return -1;
  }
  randomNear(x: number, z: number, rMin: number, rMax: number): P2 | null {
    for (let k = 0; k < 24; k++) {
      const a = Math.random() * Math.PI * 2, r = rMin + Math.random() * (rMax - rMin);
      const p = { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r };
      if (this.isFree(p.x, p.z)) return p;
    }
    return null;
  }
  clearLine(a: P2, b: P2) {
    const d = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.ceil(d / 0.25);
    for (let i = 1; i <= steps; i++) if (!this.isFree(a.x + ((b.x - a.x) * i) / steps, a.z + ((b.z - a.z) * i) / steps)) return false;
    return true;
  }
  path(from: P2, to: P2): P2[] {
    const n = this.n, s = this.freeCell(from.x, from.z), g = this.freeCell(to.x, to.z);
    if (s < 0 || g < 0) return [];
    const gi = g % n, gj = Math.floor(g / n);
    const h = (c: number) => { const a = Math.abs((c % n) - gi), b = Math.abs(Math.floor(c / n) - gj); return Math.max(a, b) + 0.414 * Math.min(a, b); };
    const cost = new Float32Array(n * n).fill(Infinity), prev = new Int32Array(n * n).fill(-1), done = new Uint8Array(n * n);
    const heap: [number, number][] = [[h(s), s]];
    cost[s] = 0;
    while (heap.length) {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        let i = 0;
        for (;;) {
          let c = i * 2 + 1;
          if (c >= heap.length) break;
          if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
          if (heap[c][0] >= last[0]) break;
          heap[i] = heap[c]; i = c;
        }
        heap[i] = last;
      }
      const c = top[1];
      if (c === g) break;
      if (done[c]) continue;
      done[c] = 1;
      const ci = c % n, cj = Math.floor(c / n);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const i = ci + di, j = cj + dj;
        if ((!di && !dj) || i < 0 || j < 0 || i >= n || j >= n) continue;
        const m = j * n + i;
        if (this.blocked[m] || done[m] || (di && dj && (this.blocked[cj * n + i] || this.blocked[j * n + ci]))) continue;
        const nc = cost[c] + (di && dj ? 1.414 : 1);
        if (nc >= cost[m]) continue;
        cost[m] = nc; prev[m] = c;
        const node: [number, number] = [nc + h(m), m];
        let k = heap.push(node) - 1;
        while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= node[0]) break; heap[k] = heap[p]; k = p; }
        heap[k] = node;
      }
    }
    if (s !== g && prev[g] < 0) return [];
    const raw: P2[] = [];
    for (let c = g; c !== -1; c = prev[c]) raw.push(this.point(c));
    raw.reverse();
    // 拉直路径，避免贴着网格走折线
    const out: P2[] = [];
    let i = 0;
    while (i < raw.length - 1) {
      let j = Math.min(raw.length - 1, i + 20);
      while (j > i + 1 && !this.clearLine(raw[i], raw[j])) j--;
      out.push(raw[j]); i = j;
    }
    return out.length ? out : raw;
  }
}
