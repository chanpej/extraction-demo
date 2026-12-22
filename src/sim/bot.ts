import * as THREE from 'three';
import { HEROES, MATCH, TRUCE } from './config';
import { BTN, type Cmd } from './fighter';
import { ITEMS, valueOf } from './items';
import type { P2 } from './nav';
import type { Agent, Box, Room } from './room';

/** 三档难度：反应时间、瞄准误差（弧度）、转身速度、索敌距离 */
const SKILL = [{ react: 0.65, err: 0.1, turn: 3.8, range: 20, guard: 0.15 }, { react: 0.42, err: 0.065, turn: 5.2, range: 25, guard: 0.4 }, { react: 0.26, err: 0.04, turn: 7, range: 30, guard: 0.7 }];
interface Foe { id: number; pos: THREE.Vector3; aim: THREE.Vector3; dist: number; agent: boolean }

/** AI 调查员：和真人用同一套输入与规则行动——搜刮、交战、治疗、撤离 */
export class Brain {
  private q = 0; private yaw = 0; private pitch = 0; private foe: Foe | null = null; private seen = 0; private lost = 99; private senseT = Math.random() * 0.2; private planT = 0; private path: P2[] = []; private goal: P2 | null = null; private box: Box | null = null; private boxT = 0; private done = new Set<number>(); private lootT = 0;
  private strafe = 1; private strafeT = 0; private err = new THREE.Vector2(); private errT = 0; private hideT = 0; private hide: P2[] = []; private bits = 0; private stuckT = 0; private stuckP = new THREE.Vector3(); private side = 0; private leaving = false; private altHold = 0; private altWait = 1; private readonly greed: number; private readonly patience: number; private readonly chase: number;
  constructor(private room: Room, private me: Agent, private diff: number) { this.greed = 2000 + Math.random() * 6500; this.patience = Math.random() * 200; this.chase = 2 + Math.random() * 4; this.yaw = me.f.yaw; }
  /** 搭档的主人；活着时一切以跟随他为先 */
  private get boss() { const l = this.me.leader; return l?.alive ? l : null; }
  private sense() {
    const boss = this.boss, calm = !!boss && boss.quiet && boss.exposed <= 0 && boss.sinceHit > 4, me = this.me, eye = me.f.eye(), S = SKILL[this.diff]; let best: Foe | null = null, score = Infinity;
    const consider = (id: number, pos: THREE.Vector3, aim: THREE.Vector3, w: number, hidden: boolean, k: number, agent: boolean) => {
      const dx = pos.x - me.f.pos.x, dz = pos.z - me.f.pos.z, dist = Math.hypot(dx, dz), known = me.lastFoe === id && me.sinceHit < 4; if (boss && !known && (calm || Math.hypot(pos.x - boss.f.pos.x, pos.z - boss.f.pos.z) > 17)) return; if (dist > (known ? 48 : this.foe?.id === id ? S.range * 1.35 : S.range) * k || (hidden && dist > 3.5)) return;
      const front = (-dx * Math.sin(this.yaw) - dz * Math.cos(this.yaw)) / Math.max(dist, 0.1); if (front < 0.15 && dist > 6 && !known) return; const s = dist * w * (this.foe?.id === id ? 0.6 : 1) * (known ? 0.6 : 1); if (s < score && this.room.world.sees(eye, aim)) { score = s; best = { id, pos, aim, dist, agent }; }
    };
    for (const a of this.room.agents) if (a !== me && a.alive && a.team !== me.team) consider(a.id, a.f.pos, a.f.chest(), 0.85, a.f.cloakT > 0, a.member && MATCH.time - this.room.left < TRUCE[this.room.opts.diff] && !me.member ? 0.26 : a.brain ? (this.room.extractOpen ? 0.65 : 0.45) : 1, true); // AI 之间不主动远距离开战，把对手留给真人
    for (const m of this.room.monsters) consider(m.id, m.pos, m.chest, m.boss ? 3 : 1, false, m.boss ? 0.5 : 1, false); const b = best as Foe | null; if (b) { if (this.foe?.id !== b.id) this.seen = 0; this.foe = b; this.lost = 0; } return b;
  }
  private go(p: P2) { this.goal = p; this.path = this.room.world.nav.path(this.me.f.pos, p); }
  private plan() {
    const boss = this.boss; if (boss) { const p = this.me.f.pos, b = boss.f.pos, d = Math.hypot(p.x - b.x, p.z - b.z); this.box = null; this.leaving = false; if (d > 4.5) { const n = this.room.world.nav.randomNear(b.x, b.z, 1.6, 3.4) ?? b; this.go(n); } else if (d > 2) this.path = []; return; }
    const me = this.me, room = this.room, f = me.f, value = valueOf(me.bag.map(i => i[1])), full = room.used(me) >= me.cap - 1; if (!this.leaving && room.extractOpen && room.left < MATCH.time - MATCH.extractOpen - this.patience && (value > this.greed || full || room.left < 230 || me.san < 12)) { this.leaving = true; this.box = null; }
    if (me.san < 34 && !me.bag.some(i => ITEMS[i[1]].kind === 'tonic') && !room.world.lit(f.pos.x, f.pos.z) && !this.leaving) { const l = room.world.lamps.map(p => ({ p, d: Math.hypot(p.x - f.pos.x, p.z - f.pos.z) })).sort((a, b) => a.d - b.d)[0]; this.box = null; this.go(l.p); return; } if (me.san < 60 && me.dread < 0.3 && room.world.lit(f.pos.x, f.pos.z) && !this.leaving && me.san > 0 && !this.path.length) return;
    if (this.leaving) { const e = room.extracts.map(p => ({ p, d: Math.hypot(p.x - f.pos.x, p.z - f.pos.z) })).sort((a, b) => a.d - b.d)[0]; if (e.d > 1.5) this.go(e.p); else this.path = []; return; }
    if (this.box && !this.done.has(this.box.info.id) && this.path.length) return; if (full) { const p = this.path.length ? null : room.world.nav.randomNear(f.pos.x, f.pos.z, 8, 26); if (p) this.go(p); return; }
    const shy = !me.member && MATCH.time - room.left < TRUCE[room.opts.diff] ? room.living.filter(a => a.member) : []; let best: Box | null = null, bs = Infinity; if (me.rumor && !this.done.has(me.rumor.info.id)) best = me.rumor; else for (const b of room.boxes) { if (!me.member && room.left > MATCH.time - 150 && b.items.some(i => ITEMS[i[1]].kind === 'relic')) continue; if (b.info.empty || this.done.has(b.info.id) || b.info.p[1] > 0.8) continue; const d = Math.hypot(b.center.x - f.pos.x, b.center.z - f.pos.z), lair = room.world.inLair(b.center.x, b.center.z) && this.diff < 2 ? 60 : 0, s = d - b.info.tier * 9 + (shy.some(a => Math.hypot(b.center.x - a.f.pos.x, b.center.z - a.f.pos.z) < 38) ? 60 : 0) + lair + Math.random() * 6; if (s < bs) { bs = s; best = b; } }
    this.box = best; this.boxT = 0; if (best) { const p = room.world.approach({ x: best.center.x, y: best.info.p[1], z: best.center.z }); if (p) this.go(p); else { this.done.add(best.info.id); this.box = null; this.planT = 0; } } else if (!this.path.length) { const p = room.world.nav.randomNear(f.pos.x, f.pos.z, 15, 60); if (p) this.go(p); }
  }
  private loot(dt: number): boolean {
    const b = this.box, me = this.me; if (!b) return false; if (b.info.empty && !b.items.length) { this.done.add(b.info.id); this.box = null; return false; } if (Math.hypot(b.center.x - me.f.pos.x, b.center.z - me.f.pos.z) > 2.4) return false; if (me.open !== b) this.room.open(me, b.info.id); this.boxT += dt;
    if ((this.lootT -= dt) <= 0) { this.lootT = 0.35; const it = b.items.slice(0, b.revealed).filter(i => this.room.used(me) + ITEMS[i[1]].size <= me.cap).sort((x, y) => ITEMS[y[1]].value / ITEMS[y[1]].size - ITEMS[x[1]].value / ITEMS[x[1]].size)[0]; if (it) { this.room.take(me, it[0]); const d = ITEMS[it[1]]; if (d.kind === 'charm' && me.gear.c.some(c => !c)) this.room.use(me, it[0]); } else if (b.revealed >= b.items.length || this.boxT > 7) { this.done.add(b.info.id); me.open = null; this.box = null; this.planT = 0.5 + Math.random() * 3; } } return true;
  }
  think(dt: number): Cmd {
    const me = this.me, f = me.f, S = SKILL[this.diff], hero = f.hero, melee = HEROES[hero].melee; this.bits = 0; let wx = 0, wz = 0, look: THREE.Vector3 | null = null; if ((this.senseT -= dt) <= 0) { this.senseT = 0.13; if (!this.sense()) this.lost += 0.13; }
    if (this.boss && this.foe && Math.hypot(this.boss.f.pos.x - f.pos.x, this.boss.f.pos.z - f.pos.z) > 19) { this.foe = null; this.lost = 99; this.planT = 0; } // 不恋战，先跟上
    const foe = this.foe, visible = !!foe && this.lost < 0.2, hpK = me.hp / f.mods.hp, weak = hpK < 0.35 && f.ult < 1 && !f.hunting, has = (k: 'med' | 'tonic') => me.bag.some(i => ITEMS[i[1]].kind === k); this.altWait -= dt;
    if (foe && this.lost > this.chase) this.foe = null;
    if (foe && this.lost < this.chase) {
      this.seen = visible ? this.seen + dt : 0; look = foe.aim; const d = foe.dist, ideal = melee ? 1.7 : 13, ready = visible && this.seen > S.react;
      if ((this.strafeT -= dt) <= 0) { this.strafeT = 0.7 + Math.random(); this.strafe = Math.random() < 0.15 ? 0 : -Math.sign(this.strafe || 1); if (visible && Math.random() < 0.12) this.bits |= BTN.jump; }
      const dx = foe.pos.x - f.pos.x, dz = foe.pos.z - f.pos.z, l = Math.max(d, 0.1), fx = dx / l, fz = dz / l, push = weak ? -1 : !visible ? 0 : d > ideal * 1.25 ? 1 : d < ideal * (melee ? 0.4 : 0.55) ? -0.8 : 0, sw = melee ? (d > 4 ? 0.3 : 0.45) : 1; wx = fx * push - fz * this.strafe * sw; wz = fz * push + fx * this.strafe * sw;
      // 重伤或正在凝聚法力：找一处对手看不见的地方躲
      if (visible && (weak || (f.reloadT > 0.4 && d > 7))) { if ((this.hideT -= dt) <= 0) { this.hideT = 1; this.hide = []; const at = new THREE.Vector3(), nav = this.room.world.nav; for (let i = 0; i < 10; i++) { const p = nav.randomNear(f.pos.x, f.pos.z, 2.5, 10); if (p && Math.hypot(p.x - foe.pos.x, p.z - foe.pos.z) > d * 0.7 && !this.room.world.sees(foe.aim, at.set(p.x, 1.2, p.z))) { this.hide = nav.path(f.pos, p); break; } } } while (this.hide.length && Math.hypot(this.hide[0].x - f.pos.x, this.hide[0].z - f.pos.z) < 0.6) this.hide.shift(); const h = this.hide[0]; if (h) { const k = Math.hypot(h.x - f.pos.x, h.z - f.pos.z); wx = (h.x - f.pos.x) / k; wz = (h.z - f.pos.z) / k; } }
      if (visible && d > (melee ? 6 : 20) && !weak) this.bits |= BTN.run;
      if (!visible) { this.bits |= BTN.run; if (weak && this.lost > 1) this.heal(has); else { if (!this.path.length || (this.planT -= dt) <= 0) { this.planT = 1; this.go(foe.pos); } const s = this.follow(); wx = s.x; wz = s.z; } }
      if ((this.errT -= dt) <= 0) { this.errT = 0.25 + Math.random() * 0.3; const e = S.err * (0.4 + Math.random()) * (1 + Math.max(0, 1 - this.seen) * 0.8), a = Math.random() * 6.28; this.err.set(Math.cos(a) * e, Math.sin(a) * e * 0.6); }
      if (ready) {
        if (melee ? d < 3.1 : d < 34) this.bits |= BTN.fire;
        if (hero === 'warden') { if (d > 6 && d < 26 && f.shift > 0 && Math.random() < dt * 3) { this.bits |= BTN.shift; look = foe.pos.clone().add(new THREE.Vector3(0, 0.1, 0)); } if (f.skill > 0 && d < 5 && hpK > 0.55) this.bits |= BTN.skill; if (this.altHold > 0) { this.altHold -= dt; this.bits |= BTN.alt; this.bits &= ~BTN.fire; } else if (me.sinceHit < 0.3 && this.altWait <= 0) { this.altWait = 1.8; if (Math.random() < S.guard) this.altHold = 0.3 + Math.random() * 0.5; } }
        if (hero === 'rivet') { if (this.altHold > 0) { this.altHold -= dt; if (this.altHold > 0.05) this.bits |= BTN.alt; } else if (d > 3 && d < 11 && f.altCd <= 0 && this.altWait <= 0) { this.altWait = 3; this.altHold = 0.75; } if (d > 7 && f.shift > 0 && Math.random() < dt * 2.5) this.bits |= BTN.shift; if (f.skill > 0 && me.sinceHit < 0.4 && d > 6) this.bits |= BTN.skill; }
        if (hero === 'binder') { if (this.altHold > 0) { this.altHold -= dt; this.bits |= BTN.alt; } else if (f.altCd <= 0 && this.altWait <= 0 && me.san > 25) { this.altWait = 2.4; this.altHold = 0.5; } if (f.skill > 0 && d < 22) this.bits |= BTN.skill; if (d < 5 && f.shift > 0 && Math.random() < dt * 4) this.bits |= BTN.shift; }
        if (hero === 'lantern') { if (d < 17 && f.mag < 3) this.bits |= BTN.alt; if (f.skill > 0 && (hpK < 0.7 || me.san < 35)) this.bits |= BTN.skill; if (d < 4 && f.shift > 0) this.bits |= BTN.shift; }
        if (f.ult >= 1 && ((hero === 'warden' && d < 12) || (hero === 'rivet' && d < 7) || (hero === 'binder' && d < 20 && d > 4) || (hero === 'lantern' && hpK < 0.4))) this.bits |= BTN.ult;
      }
    } else {
      if (this.foe) { this.foe = null; this.path = []; this.planT = 0; } const boss = this.boss, busy = boss ? false : this.loot(dt); if ((this.planT -= dt) <= 0 && !busy) { this.planT = boss ? 0.45 : 2.5; this.plan(); } if (boss?.quiet) this.bits |= BTN.sneak; else if (this.path.length && (!boss || boss.f.running || Math.hypot(boss.f.pos.x - f.pos.x, boss.f.pos.z - f.pos.z) > 7)) this.bits |= BTN.run; if (hpK < 0.75 && has('med')) this.heal(has); else if (me.san < 40 && has('tonic')) this.bits |= BTN.tonic; if (hero === 'lantern' && f.skill > 0 && (hpK < 0.6 || me.san < 30)) this.bits |= BTN.skill;
      if (busy && this.box) look = this.box.center; else { const s = this.follow(); wx = s.x; wz = s.z; if (!this.path.length) { if (this.boss) { const y = this.boss.f.yaw; this.yaw += Math.atan2(Math.sin(y - this.yaw), Math.cos(y - this.yaw)) * dt * 2; } else this.yaw += dt * 0.9; } } if (f.mods.mag > 0 && f.mag < f.mods.mag * 0.5) this.bits |= BTN.reload;
    }
    // 转头：受转速限制，并带有随时间变化的误差
    const want = look ? { a: Math.atan2(-(look.x - f.pos.x), -(look.z - f.pos.z)) + this.err.x, p: Math.atan2(look.y - f.pos.y - 1.62, Math.hypot(look.x - f.pos.x, look.z - f.pos.z)) + this.err.y } : wx || wz ? { a: Math.atan2(-wx, -wz), p: 0 } : { a: this.yaw, p: 0 };
    const da = Math.atan2(Math.sin(want.a - this.yaw), Math.cos(want.a - this.yaw)), dp = want.p - this.pitch, max = S.turn * dt; this.yaw += THREE.MathUtils.clamp(da * 0.3, -max, max); this.pitch += THREE.MathUtils.clamp(dp * 0.3, -max, max); if (this.bits & BTN.fire && Math.abs(da) > (melee ? 0.7 : 0.16)) this.bits &= ~BTN.fire;
    if (wx || wz) { if ((this.stuckT += dt) > 0.9) { this.stuckT = 0; if (this.stuckP.distanceTo(f.pos) < 0.6 && f.rootT <= 0) { this.bits |= BTN.jump; this.side = this.side ? 0 : Math.random() < 0.5 ? 1 : -1; if (this.goal) this.path = this.room.world.nav.path(f.pos, this.goal); } else this.side = 0; this.stuckP.copy(f.pos); } }
    if (this.side) { const t = wx; wx = wx * 0.5 - wz * this.side; wz = wz * 0.5 + t * this.side; } const s = Math.sin(this.yaw), c = Math.cos(this.yaw); // 世界方向换算成相对视角的前后左右
    return { q: ++this.q, x: THREE.MathUtils.clamp(wx * c - wz * s, -1, 1), z: THREE.MathUtils.clamp(-wx * s - wz * c, -1, 1), a: this.yaw, p: this.pitch, b: this.bits, r: this.room.time };
  }
  private heal(has: (k: 'med' | 'tonic') => boolean) { if (this.me.medT <= 0 && has('med')) this.bits |= BTN.med; }
  private follow(): P2 { const p = this.me.f.pos; while (this.path.length && Math.hypot(this.path[0].x - p.x, this.path[0].z - p.z) < 0.55) this.path.shift(); const t = this.path[0]; if (!t) return { x: 0, z: 0 }; const l = Math.hypot(t.x - p.x, t.z - p.z); return { x: (t.x - p.x) / l, z: (t.z - p.z) / l }; }
}
