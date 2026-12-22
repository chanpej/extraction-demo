import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PLAYER } from './config';
import type { World } from './world';

const HALF_H = 0.5, RADIUS = 0.4, CENTER = HALF_H + RADIUS;
export const EYE = 1.62;

/** 联机校正所需的移动状态 */
export interface MoveState { p: number[]; v: number[]; g: boolean; t: number; n: number; c: number; d: number[]; e: number }

export class Player {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0; pitch = 0; grounded = false;
  hp = 0; shield = 0; armor = 0; sinceHit = 99;
  dashes = 0; dashCd = 0; dashT = 0; grenadeCd = 0; ult = 0; ultT = 0; medT = 0;
  maxHp = 0; maxShield = 0; shieldDelay = 0; speedMul = 1; dashMax = 0;
  private dashDir = new THREE.Vector3();
  private body: RAPIER.RigidBody;
  private col: RAPIER.Collider;
  private kcc: RAPIER.KinematicCharacterController;

  constructor(private world: World) {
    const w = world.physics;
    this.body = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.col = w.createCollider(RAPIER.ColliderDesc.capsule(HALF_H, RADIUS), this.body);
    this.kcc = w.createCharacterController(0.02);
    this.kcc.setMaxSlopeClimbAngle(Math.PI / 4);
    this.kcc.enableAutostep(0.4, 0.2, false);
    this.kcc.enableSnapToGround(0.3);
  }

  reset(x: number, z: number, armor: number) {
    this.vel.set(0, 0, 0); this.pitch = 0; this.yaw = Math.atan2(x, z);
    this.maxHp = PLAYER.hp; this.maxShield = PLAYER.shield; this.shieldDelay = PLAYER.shieldDelay; this.speedMul = 1; this.dashMax = PLAYER.dashMax;
    this.hp = this.maxHp; this.shield = this.maxShield; this.armor = armor; this.sinceHit = 99;
    this.dashes = this.dashMax; this.dashCd = this.dashT = this.grenadeCd = this.ult = this.ultT = this.medT = 0;
    this.teleport(x, 0.05, z);
  }
  teleport(x: number, y: number, z: number) {
    this.pos.set(x, y, z);
    this.body.setTranslation({ x, y: y + CENTER, z }, true);
    this.world.physics.step();
  }
  snap(): MoveState { return { p: this.pos.toArray(), v: this.vel.toArray(), g: this.grounded, t: this.dashT, n: this.dashes, c: this.dashCd, d: this.dashDir.toArray(), e: this.grenadeCd }; }
  restore(s: MoveState) {
    this.vel.fromArray(s.v); this.grounded = s.g; this.dashT = s.t; this.dashes = s.n; this.dashCd = s.c; this.dashDir.fromArray(s.d); this.grenadeCd = s.e;
    this.teleport(s.p[0], s.p[1], s.p[2]);
  }
  dispose() { this.world.physics.removeCharacterController(this.kcc); this.world.physics.removeRigidBody(this.body); }
  eye(out = new THREE.Vector3()) { return out.copy(this.pos).setY(this.pos.y + EYE); }
  forward(out = new THREE.Vector3()) {
    const c = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * c, Math.sin(this.pitch), -Math.cos(this.yaw) * c);
  }
  /** 把本地的前后/左右输入转换成世界方向 */
  private wish(mx: number, mz: number) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), v = new THREE.Vector3(mx * c - mz * s, 0, -mx * s - mz * c);
    return v.lengthSq() > 1 ? v.normalize() : v;
  }
  jump() { if (this.grounded) { this.vel.y = PLAYER.jump; this.grounded = false; } }
  dash(mx: number, mz: number) {
    if (this.dashes <= 0 || this.dashT > 0) return false;
    this.dashDir = mx || mz ? this.wish(mx, mz).normalize() : this.wish(0, 1).normalize();
    this.dashes--; this.dashT = PLAYER.dashTime;
    if (this.dashCd <= 0) this.dashCd = PLAYER.dashCd;
    return true;
  }
  /** 依次扣护盾、护甲、生命，返回是否死亡 */
  damage(n: number) {
    this.sinceHit = 0;
    for (const k of ['shield', 'armor', 'hp'] as const) { const d = Math.min(this[k], n); this[k] -= d; n -= d; }
    return this.hp <= 0;
  }
  update(dt: number, mx: number, mz: number, slow: number) {
    this.sinceHit += dt;
    if (this.sinceHit > this.shieldDelay) this.shield = Math.min(this.maxShield, this.shield + PLAYER.shieldRegen * dt);
    this.grenadeCd = Math.max(0, this.grenadeCd - dt);
    this.ultT = Math.max(0, this.ultT - dt);
    if (this.dashes < this.dashMax && (this.dashCd -= dt) <= 0) { this.dashes++; this.dashCd = this.dashes < this.dashMax ? PLAYER.dashCd : 0; }

    if (this.dashT > 0) {
      this.dashT -= dt;
      this.vel.copy(this.dashDir).multiplyScalar(PLAYER.dashSpeed);
      if (this.dashT <= 0) this.vel.multiplyScalar(0.3);
    } else {
      const w = this.wish(mx, mz).multiplyScalar(PLAYER.speed * this.speedMul * slow), k = 1 - Math.exp(-(this.grounded ? 14 : 4) * dt);
      this.vel.x += (w.x - this.vel.x) * k; this.vel.z += (w.z - this.vel.z) * k;
      this.vel.y -= PLAYER.gravity * dt;
    }
    const want = { x: this.vel.x * dt, y: this.vel.y * dt, z: this.vel.z * dt };
    this.kcc.computeColliderMovement(this.col, want, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC);
    const m = this.kcc.computedMovement();
    this.grounded = this.kcc.computedGrounded() && this.vel.y <= 0.01;
    if (this.grounded) this.vel.y = -1;
    else if (this.vel.y > 0 && m.y < want.y * 0.3) this.vel.y = 0;
    this.pos.x += m.x; this.pos.y += m.y; this.pos.z += m.z;
    this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y + CENTER, z: this.pos.z });
    this.world.physics.step();
  }
}
