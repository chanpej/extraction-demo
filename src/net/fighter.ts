import * as THREE from 'three';
import { PLAYER, WEAPONS } from '../config';
import { Player, type MoveState } from '../player';
import type { World } from '../world';

export const STEP = 1 / 60;
export const BTN = { fire: 1, click: 2, aim: 4, jump: 8, dash: 16, reload: 32, nade: 64, med: 128 };

/** 一个固定步长的输入。q 序号，x/z 移动，a/p 视角，b 按键位，w 武器，r 开枪时画面对应的服务器时间 */
export interface Cmd { q: number; x: number; z: number; a: number; p: number; b: number; w: number; r: number }
export interface FighterState { m: MoveState; am: number[]; w: number; rl: number; fc: number; bl: number; ad: number }
export interface StepResult { shot: { origin: THREE.Vector3; dirs: THREE.Vector3[] } | null; nade: boolean; dashed: boolean; reloading: boolean }

function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** 移动加武器的确定性模拟：客户端用它预测，服务器用它裁定，两边必须跑同一份代码 */
export class Fighter {
  readonly player: Player;
  ammo = WEAPONS.map(d => ({ mag: d.mag, reserve: d.reserve }));
  wi = 0; reloadT = 0; fireCd = 0; bloom = 0; ads = 0;
  constructor(world: World, player?: Player) { this.player = player ?? new Player(world); }

  reset(x: number, z: number) {
    this.player.reset(x, z, 0); this.ammo = WEAPONS.map(d => ({ mag: d.mag, reserve: d.reserve }));
    this.wi = this.reloadT = this.fireCd = this.bloom = this.ads = 0;
  }
  spread() { const d = WEAPONS[this.wi]; return THREE.MathUtils.lerp(d.spread, d.adsSpread, this.ads) + this.bloom + (this.player.grounded ? 0 : 0.012); }

  step(c: Cmd): StepResult {
    const p = this.player, on = (b: number) => (c.b & b) !== 0, out: StepResult = { shot: null, nade: false, dashed: false, reloading: false };
    p.yaw = c.a; p.pitch = c.p;
    if (c.w !== this.wi) { this.wi = c.w; this.reloadT = 0; this.fireCd = 0.25; }
    const d = WEAPONS[this.wi], a = this.ammo[this.wi];
    if (on(BTN.jump)) p.jump();
    if (on(BTN.dash)) out.dashed = p.dash(c.x, c.z);
    const aim = on(BTN.aim) && this.reloadT <= 0;
    this.ads += (+aim - this.ads) * (1 - Math.exp(-16 * STEP));
    p.update(STEP, c.x, c.z, aim ? PLAYER.adsSpeed : 1);
    this.fireCd = Math.max(0, this.fireCd - STEP); this.bloom *= Math.exp(-5 * STEP);
    if (this.reloadT > 0 && (this.reloadT -= STEP) <= 0) { this.reloadT = 0; const n = Math.min(d.mag - a.mag, a.reserve); a.mag += n; a.reserve -= n; }

    const wants = on(BTN.click) || (d.auto && on(BTN.fire));
    if (wants && this.fireCd <= 0 && a.mag > 0) {
      a.mag--; this.reloadT = 0; this.fireCd = 60 / d.rpm;
      const f = p.forward(), right = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize(), up = new THREE.Vector3().crossVectors(right, f), spread = this.spread(), rand = rng(c.q * 7919);
      const dirs = Array.from({ length: d.pellets }, () => {
        const r = Math.sqrt(rand()) * spread, th = rand() * Math.PI * 2;
        return f.clone().addScaledVector(right, Math.cos(th) * r).addScaledVector(up, Math.sin(th) * r).normalize();
      });
      out.shot = { origin: p.eye(), dirs };
      this.bloom = Math.min(0.03, this.bloom + (this.wi === 0 ? 0.0025 : 0));
    } else if ((on(BTN.reload) || (wants && a.mag <= 0)) && this.reloadT <= 0 && a.mag < d.mag && a.reserve > 0) { this.reloadT = d.reload; out.reloading = true; }
    if (on(BTN.nade) && p.grenadeCd <= 0) { p.grenadeCd = PLAYER.grenadeCd; out.nade = true; }
    return out;
  }
  snap(): FighterState { return { m: this.player.snap(), am: this.ammo.flatMap(a => [a.mag, a.reserve]), w: this.wi, rl: this.reloadT, fc: this.fireCd, bl: this.bloom, ad: this.ads }; }
  restore(s: FighterState) {
    this.player.restore(s.m); this.ammo = this.ammo.map((_, i) => ({ mag: s.am[i * 2], reserve: s.am[i * 2 + 1] }));
    this.wi = s.w; this.reloadT = s.rl; this.fireCd = s.fc; this.bloom = s.bl; this.ads = s.ad;
  }
}

export function differs(a: FighterState, b: FighterState) {
  const far = (u: number[], v: number[], e: number) => u.some((x, i) => Math.abs(x - v[i]) > e);
  return far(a.m.p, b.m.p, 0.01) || far(a.m.v, b.m.v, 0.05) || far(a.am, b.am, 0) || a.w !== b.w || a.m.n !== b.m.n
    || Math.abs(a.rl - b.rl) > 0.03 || Math.abs(a.fc - b.fc) > 0.03 || Math.abs(a.m.e - b.m.e) > 0.03;
}
export const hitDamage = (wi: number, t: number, head: boolean) => {
  const d = WEAPONS[wi];
  return d.damage * (t <= d.falloff ? 1 : Math.max(0.35, 1 - (t - d.falloff) / d.falloff)) * (head ? d.headMul : 1);
};
