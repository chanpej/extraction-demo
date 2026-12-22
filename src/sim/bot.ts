import * as THREE from 'three';
import { BTN, type Cmd } from './fighter';
import { ITEMS, isFree, valueOf } from './items';
import type { P2 } from './nav';
import type { Agent, Box, Room } from './room';

/** 三档难度：反应时间、瞄准误差（弧度）、转身速度 */
const SKILL = [{ react: 0.7, err: 0.085, turn: 4.5, range: 22 }, { react: 0.48, err: 0.058, turn: 6.5, range: 26 }, { react: 0.3, err: 0.036, turn: 9, range: 32 }];
const RANGE = { rifle: 20, shotgun: 6, smg: 11, cannon: 18, rail: 34 };
interface Foe { id: number; pos: THREE.Vector3; aim: THREE.Vector3; dist: number }

/** AI 特工：和真人用同一套输入与规则行动——搜刮、交战、治疗、撤离 */
export class Brain {
  private q = 0; private yaw = 0; private pitch = 0; private foe: Foe | null = null; private seen = 0; private lost = 99; private senseT = Math.random() * 0.2; private planT = 0;
  private path: P2[] = []; private goal: P2 | null = null; private box: Box | null = null; private boxT = 0; private done = new Set<number>(); private lootT = 0;
  private strafe = 1; private strafeT = 0; private err = new THREE.Vector2(); private errT = 0; private bits = 0; private wantGun = 0; private gunT = 0;
  private stuckT = 0; private stuckP = new THREE.Vector3(); private side = 0; private leaving = false; private readonly greed: number; private readonly chase: number;
  constructor(private room: Room, private me: Agent, private diff: number) { this.greed = 2200 + Math.random() * 5000; this.chase = 0.8 + Math.random() * 4; /* 丢失目标后追多久：有人谨慎，有人死追 */ this.yaw = me.f.yaw; }

  private sense() {
    const me = this.me, eye = me.f.eye(); let best: Foe | null = null, score = Infinity;
    const consider = (id: number, pos: THREE.Vector3, aim: THREE.Vector3, w: number, hidden: boolean, k = 1) => {
      const dx = pos.x - me.f.pos.x, dz = pos.z - me.f.pos.z, dist = Math.hypot(dx, dz); const known = me.lastFoe === id && me.sinceHit < 4; if (dist > (known ? 60 : this.foe?.id === id ? SKILL[this.diff].range * 1.35 : SKILL[this.diff].range) * k || (hidden && dist > 4)) return;
      const front = (-dx * Math.sin(this.yaw) - dz * Math.cos(this.yaw)) / Math.max(dist, 0.1); if (front < 0.15 && dist > 7 && !known) return;
      const s = dist * w * (this.foe?.id === id ? 0.6 : 1) * (me.lastFoe === id ? 0.6 : 1); if (s < score && this.room.world.sees(eye, aim)) { score = s; best = { id, pos, aim, dist }; }
    };
    for (const a of this.room.agents) if (a !== me && a.alive && a.team !== me.team) consider(a.id, a.f.pos, a.f.chest(), 0.8, a.f.cloakT > 0, a.brain ? (this.room.extractOpen ? 0.6 : 0.35) : 1); // AI 之间不主动远距离交火，把对手留给真人
    for (const m of this.room.mechs) consider(m.id, m.pos, m.chest, 1, false);
    const b = best as Foe | null; if (b) { if (this.foe?.id !== b.id) this.seen = 0; this.foe = b; this.lost = 0; }
    return b;
  }
  private go(p: P2) { this.goal = p; this.path = this.room.world.nav.path(this.me.f.pos, p); }

  private plan() {
    const me = this.me, room = this.room, f = me.f, value = valueOf(me.bag.map(i => i[1])), full = room.used(me) >= me.cap - 1;
    if (!this.leaving && room.extractOpen && (value > this.greed || full || room.left < 240)) { this.leaving = true; this.box = null; }
    if (this.leaving) { const e = room.extracts.map(p => ({ p, d: Math.hypot(p.x - f.pos.x, p.z - f.pos.z) })).sort((a, b) => a.d - b.d)[0]; if (e.d > 1.5) this.go(e.p); else this.path = []; return; }
    if (this.box && !this.done.has(this.box.info.id) && this.path.length) return; // 战斗会打断路径，这时重新选目标
    if (full) { const p = this.path.length ? null : room.world.nav.randomNear(f.pos.x, f.pos.z, 8, 26); if (p) this.go(p); return; } // 包满但撤离未开：四处游走
    let best: Box | null = null, bs = Infinity;
    for (const b of room.boxes) {
      if (b.info.empty || this.done.has(b.info.id) || b.info.p[1] > 0.8) continue;
      const d = Math.hypot(b.center.x - f.pos.x, b.center.z - f.pos.z), core = Math.hypot(b.center.x, b.center.z) < 16 && this.diff < 2 ? 40 : 0, s = d - b.info.tier * 9 + core + Math.random() * 6;
      if (s < bs) { bs = s; best = b; }
    }
    this.box = best; this.boxT = 0; if (best) { const p = room.world.approach({ x: best.center.x, y: best.info.p[1], z: best.center.z }); if (p) this.go(p); else { this.done.add(best.info.id); this.box = null; this.planT = 0; } } else if (!this.path.length) { const p = room.world.nav.randomNear(f.pos.x, f.pos.z, 15, 60); if (p) this.go(p); }
  }
  private loot(dt: number): boolean {
    const b = this.box, me = this.me; if (!b) return false;
    if (b.info.empty && b.items.length === 0) { this.done.add(b.info.id); this.box = null; return false; }
    const d = Math.hypot(b.center.x - me.f.pos.x, b.center.z - me.f.pos.z); if (d > 2.4) return false;
    if (me.open !== b) this.room.open(me, b.info.id);
    this.boxT += dt;
    if ((this.lootT -= dt) <= 0) {
      this.lootT = 0.35; const it = b.items.slice(0, b.revealed).filter(i => this.room.used(me) + ITEMS[i[1]].size <= me.cap).sort((x, y) => ITEMS[y[1]].value / ITEMS[y[1]].size - ITEMS[x[1]].value / ITEMS[x[1]].size)[0];
      if (it) { this.room.take(me, it[0]); this.upgrade(); } else if (b.revealed >= b.items.length || this.boxT > 7) { this.done.add(b.info.id); me.open = null; this.box = null; this.planT = 0.5 + Math.random() * 3; } // 搜完会停下来观察一会儿
    }
    return true;
  }
  private upgrade() {
    for (const it of [...this.me.bag]) {
      const d = ITEMS[it[1]]; if (d.kind !== 'weapon') continue;
      const s = this.me.gear.w.findIndex(w => isFree(w) || ITEMS[w].rarity < d.rarity); if (s >= 0 && !this.me.gear.w.some(w => ITEMS[w].weapon === d.weapon)) { this.me.f.wi = this.wantGun = s; this.room.use(this.me, it[0]); return; }
    }
  }

  think(dt: number): Cmd {
    const me = this.me, f = me.f, sk = SKILL[this.diff], nav = this.room.world.nav; this.bits = 0; let wx = 0, wz = 0, look: THREE.Vector3 | null = null;
    if ((this.senseT -= dt) <= 0) { this.senseT = 0.13; if (!this.sense()) this.lost += 0.13; }
    const foe = this.foe, visible = !!foe && this.lost < 0.2, hpK = me.hp / f.mods.hp, weak = hpK < 0.5 && f.ult < 1, has = (k: 'med' | 'cell') => me.bag.some(i => ITEMS[i[1]].kind === k);
    if (foe && this.lost > this.chase) this.foe = null;

    if (foe && this.lost < this.chase) {
      this.seen = visible ? this.seen + dt : 0; look = foe.aim; const gunId = f.gun().type, ideal = RANGE[gunId];
      if ((this.gunT -= dt) <= 0) { this.gunT = 1.2; const fit = (i: number) => Math.abs(RANGE[f.gun(i).type] - foe.dist) + (f.ammo[i].mag + f.ammo[i].reserve === 0 ? 99 : 0) + (f.ammo[i].mag === 0 ? 8 : 0) - f.gun(i).rarity * 3; this.wantGun = fit(0) <= fit(1) ? 0 : 1; }
      if ((this.strafeT -= dt) <= 0) { this.strafeT = 0.45 + Math.random() * 0.8; this.strafe = Math.random() < 0.15 ? 0 : -Math.sign(this.strafe || 1); if (visible && Math.random() < 0.16) this.bits |= BTN.jump; if (visible && Math.random() < 0.12 + this.diff * 0.08) this.bits |= BTN.dash; }
      const dx = foe.pos.x - f.pos.x, dz = foe.pos.z - f.pos.z, l = Math.max(foe.dist, 0.1), fx = dx / l, fz = dz / l;
      const push = weak ? -1 : !visible ? 0 : foe.dist > ideal * 1.3 ? 1 : foe.dist < ideal * 0.6 ? -0.8 : 0; wx = fx * push - fz * this.strafe; wz = fz * push + fx * this.strafe;
      if (!visible) { if (weak && this.lost > 1) this.heal(has); else { if (!this.path.length || (this.planT -= dt) <= 0) { this.planT = 1; this.go(foe.pos); } const s = this.follow(); wx = s.x; wz = s.z; } }
      if ((this.errT -= dt) <= 0) { this.errT = 0.25 + Math.random() * 0.3; const e = sk.err * (0.4 + Math.random()) * (1 + Math.max(0, 1 - this.seen) * 0.8), a = Math.random() * 6.28; this.err.set(Math.cos(a) * e, Math.sin(a) * e * 0.6); }
      if (visible) {
        const d = foe.dist, s = f.agent;
        if (f.skill > 0 && ((s === 'gale' && d > 7 && d < 24 && this.seen > 0.8) || (s === 'aegis' && me.sinceHit < 0.4 && d > 6) || (s === 'shade' && (weak || (d > 9 && this.seen < 0.4))) || (s === 'spring' && hpK < 0.65))) this.bits |= BTN.skill;
        if (f.ult >= 1 && ((s === 'gale' && d < 28) || (s === 'shade' && d < 28) || (s === 'aegis' && d < 7) || (s === 'spring' && hpK < 0.4))) this.bits |= BTN.ult;
      }
    } else {
      if (this.foe) { this.foe = null; this.path = []; this.planT = 0; } const busy = this.loot(dt);
      if ((this.planT -= dt) <= 0 && !busy) { this.planT = 2.5; this.plan(); }
      if (hpK < 0.75 && has('med')) this.heal(has); else if (me.shieldGap > 60 && has('cell') && me.sinceHit > 3) this.bits |= BTN.cell;
      if (busy && this.box) look = this.box.center; else { const s = this.follow(); wx = s.x; wz = s.z; if (!this.path.length) this.yaw += dt * 0.9; }
      if (f.ammo[f.wi].mag < f.magOf(f.wi) * 0.5) this.bits |= BTN.reload;
    }

    // 转头：受转速限制，并带有随时间变化的误差
    const want = look ? { a: Math.atan2(-(look.x - f.pos.x), -(look.z - f.pos.z)) + this.err.x, p: Math.atan2(look.y - f.pos.y - 1.62, Math.hypot(look.x - f.pos.x, look.z - f.pos.z)) + this.err.y } : wx || wz ? { a: Math.atan2(-wx, -wz), p: 0 } : { a: this.yaw, p: 0 };
    const da = Math.atan2(Math.sin(want.a - this.yaw), Math.cos(want.a - this.yaw)), dp = want.p - this.pitch, max = sk.turn * dt; this.yaw += THREE.MathUtils.clamp(da * 0.3, -max, max); this.pitch += THREE.MathUtils.clamp(dp * 0.3, -max, max);
    if (visible && foe && this.seen > sk.react && Math.abs(da) < 0.09 + 0.6 / Math.max(foe.dist, 3)) { this.bits |= BTN.fire; if (!f.gun().auto && f.fireCd <= 0) this.bits |= BTN.click; if (foe.dist > 14) this.bits |= BTN.aim; if (f.bloom > 0.02 && foe.dist > 18) this.bits &= ~BTN.fire; }

    // 卡住检测
    if (wx || wz) { if ((this.stuckT += dt) > 0.9) { this.stuckT = 0; if (this.stuckP.distanceTo(f.pos) < 0.6) { this.bits |= BTN.jump; this.side = this.side ? 0 : Math.random() < 0.5 ? 1 : -1; if (this.goal) this.path = nav.path(f.pos, this.goal); } else this.side = 0; this.stuckP.copy(f.pos); } }
    if (this.side) { const t = wx; wx = wx * 0.5 - wz * this.side; wz = wz * 0.5 + t * this.side; }
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw); // 世界方向换算成相对视角的前后左右
    return { q: ++this.q, x: THREE.MathUtils.clamp(wx * c - wz * s, -1, 1), z: THREE.MathUtils.clamp(-wx * s - wz * c, -1, 1), a: this.yaw, p: this.pitch, b: this.bits, w: this.wantGun, r: this.room.time };
  }
  private heal(has: (k: 'med' | 'cell') => boolean) { if (this.me.medT <= 0) { if (has('med')) this.bits |= BTN.med; else if (has('cell')) this.bits |= BTN.cell; } }
  private follow(): P2 {
    const p = this.me.f.pos; while (this.path.length && Math.hypot(this.path[0].x - p.x, this.path[0].z - p.z) < 0.55) this.path.shift();
    const t = this.path[0]; if (!t) return { x: 0, z: 0 }; const l = Math.hypot(t.x - p.x, t.z - p.z); return { x: (t.x - p.x) / l, z: (t.z - p.z) / l };
  }
}
