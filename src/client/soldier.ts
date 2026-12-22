import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { AGENTS, type AgentId } from '../sim/config';
import { ITEMS, type WeaponId } from '../sim/items';
import type { Assets } from './assets';
import { applyGI, type Probe } from './gi';
import { Kit, hardSurface, mesh } from './kit';
import { gunOf } from './guns';
import type { Body, Motion } from './models';

let src: Assets['models']['soldier'] | null = null;
export const setSoldier = (a: Assets) => { src = a.models.soldier; };
const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), clamp = THREE.MathUtils.clamp, DISC = new THREE.CircleGeometry(0.42, 24).rotateX(-Math.PI / 2);
/** 左手托枪的位置（枪的局部坐标） */
const FORE: Record<WeaponId, [number, number, number]> = { rifle: [0, 0.012, -0.24], shotgun: [0, -0.006, -0.31], smg: [0, -0.002, -0.145], cannon: [-0.012, -0.045, -0.005], rail: [0, -0.008, -0.25] };
const v1 = V(), v2 = V(), v3 = V(), v4 = V(), q1 = Q(), q2 = Q(), q3 = Q(), m1 = new THREE.Matrix4();

type Bones = Record<string, THREE.Bone>;
/** 在世界坐标系里转动一根骨骼 */
function turn(b: THREE.Bone, q: THREE.Quaternion) { b.parent!.getWorldQuaternion(q1); q2.copy(q1).invert().multiply(q).multiply(q1); b.quaternion.premultiply(q2); }
/** 两段骨骼的反向动力学；pole 是肘部大致朝向 */
function reach(bones: Bones, side: 'Left' | 'Right', target: THREE.Vector3, pole: THREE.Vector3, hand: THREE.Quaternion) {
  const A = bones[`${side}Arm`], B = bones[`${side}ForeArm`], C = bones[`${side}Hand`], a = A.getWorldPosition(V()), b = B.getWorldPosition(V()), c = C.getWorldPosition(V()), l1 = a.distanceTo(b), l2 = b.distanceTo(c), d = target.clone().sub(a), l = clamp(d.length(), 0.08, (l1 + l2) * 0.995); d.normalize();
  const cos = clamp((l1 * l1 + l * l - l2 * l2) / (2 * l1 * l), -1, 1), side_ = pole.clone().addScaledVector(d, -pole.dot(d)).normalize(), elbow = a.clone().addScaledVector(d, l1 * cos).addScaledVector(side_, l1 * Math.sqrt(1 - cos * cos)), end = a.clone().addScaledVector(d, l);
  q3.setFromUnitVectors(v1.copy(b).sub(a).normalize(), v2.copy(elbow).sub(a).normalize()); turn(A, q3); A.updateWorldMatrix(false, true); B.getWorldPosition(b); C.getWorldPosition(c);
  q3.setFromUnitVectors(v1.copy(c).sub(b).normalize(), v2.copy(end).sub(b).normalize()); turn(B, q3); B.updateWorldMatrix(false, true); C.parent!.getWorldQuaternion(q1); C.quaternion.copy(q1.invert().multiply(hand)); C.updateWorldMatrix(false, true);
}
/** 双手握住一把枪：右手在握把，左手在 fore 指定的枪身位置 */
function holdGun(bones: Bones, gun: THREE.Object3D, fore: THREE.Vector3, R: THREE.Vector3, U: THREE.Vector3) {
  const grip = gun.getWorldPosition(V()), gq = gun.getWorldQuaternion(Q()), gx = V().set(1, 0, 0).applyQuaternion(gq), gy = V().set(0, 1, 0).applyQuaternion(gq), gz = V().set(0, 0, -1).applyQuaternion(gq);
  const right = grip.clone().addScaledVector(gy, -0.1).addScaledVector(gz, -0.085).addScaledVector(gx, 0.022), rh = Q().setFromRotationMatrix(m1.makeBasis(gx, v1.copy(gz).multiplyScalar(0.92).addScaledVector(gy, -0.39).normalize(), v2.crossVectors(gx, v1).normalize())); reach(bones, 'Right', right, v4.copy(U).multiplyScalar(-0.8).addScaledVector(R, 0.75), rh);
  const hold = gun.localToWorld(fore.clone()), ly = V().copy(gx).multiplyScalar(0.8).addScaledVector(gz, 0.6).normalize(), lx = V().copy(gy).negate(), left = hold.clone().addScaledVector(ly, -0.085).addScaledVector(gy, -0.028), lh = Q().setFromRotationMatrix(m1.makeBasis(lx, ly, v2.crossVectors(lx, ly).normalize())); reach(bones, 'Left', left, v4.copy(U).multiplyScalar(-1).addScaledVector(R, -0.35), lh);
}
function curl(bones: Bones) { for (const s of ['Left', 'Right']) for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) for (const i of [1, 2, 3]) bones[`${s}Hand${f}${i}`]?.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), f === 'Index' && s === 'Right' ? 0.45 : i === 1 ? 0.85 : 1.05); }
/** 作战服颜色（线性空间）：沙漠褐、海军蓝灰、近黑紫、林地绿 */
const CLOTH: Record<AgentId, [number, number, number]> = { gale: [0.62, 0.47, 0.3], aegis: [0.26, 0.33, 0.43], shade: [0.15, 0.13, 0.19], spring: [0.27, 0.36, 0.25] };
const cloth = (a: AgentId) => new THREE.Color(...CLOTH[a]);
/** 原贴图偏棕，先去色再按特工染色 */
function dye(s: THREE.WebGLProgramParametersWithUniforms) { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'vec4 cl=texture2D(map,vMapUv); float cy=dot(cl.rgb,vec3(.3,.59,.11)); diffuseColor.rgb*=mix(vec3(cy),cl.rgb,.18)*1.9;'); }

/** 第一人称手臂：从士兵模型里截取双臂，与枪一起渲染 */
export class Arms {
  readonly root = new THREE.Group(); private bones: Bones = {}; private mats: THREE.MeshStandardMaterial[] = [];
  constructor(private probe: Probe) {
    const model = SkeletonUtils.clone(src!.scene); model.rotation.y = 0; this.root.add(model); model.position.set(0.05, -1.655, -0.03); const drop: THREE.Object3D[] = [];
    model.traverse(o => { if (o instanceof THREE.Bone) this.bones[o.name.replace('mixamorig', '')] = o; if (!(o instanceof THREE.SkinnedMesh)) return; if (/visor/i.test(o.name)) { drop.push(o); return; }
      const keep = new Set<number>(); o.skeleton.bones.forEach((b, i) => { if (/(Left|Right)(Arm|ForeArm|Hand)/.test(b.name)) keep.add(i); }); const g = o.geometry.clone(), I = g.index!, sk = g.attributes.skinIndex, sw = g.attributes.skinWeight, on = (v: number) => { let w = 0; for (let k = 0; k < 4; k++) if (keep.has(sk.getComponent(v, k))) w += sw.getComponent(v, k); return w > 0.6; }, out: number[] = []; for (let i = 0; i < I.count; i += 3) { const t = [I.getX(i), I.getX(i + 1), I.getX(i + 2)]; if (t.every(on)) out.push(...t); }
      g.setIndex(out); o.geometry = g; const m = (o.material as THREE.MeshStandardMaterial).clone(); m.roughness = 0.8; m.metalness = 0.05; m.transparent = false; m.side = THREE.FrontSide; m.onBeforeCompile = s => { applyGI(s, this.probe); dye(s); }; m.customProgramCacheKey = () => 'arms'; o.material = m; o.frustumCulled = false; this.mats.push(m); });
    drop.forEach(o => o.removeFromParent()); curl(this.bones);
  }
  setAgent(id: AgentId) { this.mats.forEach(m => m.color.copy(cloth(id))); }
  hold(gun: THREE.Object3D, fore: THREE.Vector3) { this.root.updateWorldMatrix(true, true); gun.updateWorldMatrix(true, true); holdGun(this.bones, gun, fore, V().set(1, 0, 0), UP); }
}
export { FORE };

/** 真人比例的骨骼角色：腿部按实际位移播放走跑动画，躯干朝向瞄准方向，双手用反向动力学握枪 */
export class Soldier implements Body {
  readonly root = new THREE.Group(); readonly scale = 1; readonly muzzle = new THREE.Object3D();
  private model: THREE.Object3D; private bones: Record<string, THREE.Bone> = {}; private mix: THREE.AnimationMixer; private act: Record<'Idle' | 'Walk' | 'Run', THREE.AnimationAction>; private mats: THREE.Material[] = []; private ghosts: THREE.SkinnedMesh[] = []; private xray = new THREE.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.35, depthTest: false, depthWrite: false });
  private gun = new THREE.Group(); private gunId = ''; private type: WeaponId = 'rifle'; private leg = 0; private speed = 0; private recoil = 0; private flash = 0; private low = 0; private air = 0; private dead = -1; private fall = V(); private skin: THREE.MeshStandardMaterial[] = []; private shadow: THREE.Mesh; private solid = hardSurface(3.2, undefined, 0.42, 0.5); private glow = new THREE.MeshBasicMaterial({ vertexColors: true });

  constructor(agent: AgentId) {
    const g = src!; this.model = SkeletonUtils.clone(g.scene); this.model.rotation.y = Math.PI; this.root.add(this.model); const skins: THREE.SkinnedMesh[] = [];
    this.model.traverse(o => { if (o instanceof THREE.Bone) this.bones[o.name.replace('mixamorig', '')] = o; if (o instanceof THREE.SkinnedMesh) skins.push(o); });
    const c = new THREE.Color(AGENTS[agent].color), wear = cloth(agent);
    for (const s of skins) { const m = (s.material as THREE.MeshStandardMaterial).clone(), visor = /visor/i.test(s.name); if (visor) { m.color.setHex(0x0a0d10); m.roughness = 0.12; m.metalness = 0.6; m.emissive.copy(c).multiplyScalar(0.25); } else { m.color.copy(wear); m.onBeforeCompile = s => { applyGI(s); dye(s); }; m.customProgramCacheKey = () => 'cloth'; m.roughness = 0.82; m.metalness = 0.05; } m.transparent = false; m.alphaTest = 0; m.side = THREE.FrontSide; s.material = m; s.receiveShadow = true; s.frustumCulled = false; this.mats.push(m); this.skin.push(m); const x = s.clone(); x.material = this.xray; x.visible = false; x.renderOrder = 5; x.bind(s.skeleton, s.bindMatrix); s.parent!.add(x); this.ghosts.push(x); }
    this.mats.push(this.solid, this.glow); this.wear(agent); this.mix = new THREE.AnimationMixer(this.model); const clip = (n: string) => this.mix.clipAction(g.animations.find(a => a.name === n)!); this.act = { Idle: clip('Idle'), Walk: clip('Walk'), Run: clip('Run') }; for (const a of Object.values(this.act)) { a.play(); a.time = Math.random() * 0.6; a.setEffectiveWeight(0); }
    this.gun.add(this.muzzle); this.root.add(this.gun); this.shadow = new THREE.Mesh(DISC, new THREE.MeshBasicMaterial({ color: 0x0d0a08, transparent: true, opacity: 0.4, depthWrite: false })); this.shadow.position.y = 0.04; this.root.add(this.shadow);
    curl(this.bones);
  }
  /** 各特工的外挂装备，绑在骨骼上 */
  private wear(id: AgentId) {
    const c = AGENTS[id].color, body = new Kit(), head = new Kit(), D = 0x23282d, M = 0x4a5057, on = (bone: string, k: Kit) => { const g = mesh(k.geo(), this.solid, this.glow); g.scale.setScalar(100); this.bones[bone].add(g); };
    body.box(D, 0.3, 0.3, 0.09, { y: -0.02, z: 0.13, r: 0.03 }); for (const x of [-0.09, 0, 0.09]) body.box(M, 0.075, 0.12, 0.05, { x, y: -0.11, z: 0.18, r: 0.012 }); for (const s of [-1, 1]) body.box(c, 0.022, 0.05, 0.012, { x: s * 0.1, y: 0.07, z: 0.18, glow: true });
    const pad = (w: number, h: number, d: number, col: number) => { for (const s of [-1, 1]) { const k = new Kit(); k.box(col, h, w, d, { x: 0.05, y: 0.06, r: 0.035 }); k.box(D, h * 0.5, w * 1.04, d * 1.04, { x: 0.01, y: 0.06, r: 0.02 }); on(s < 0 ? 'LeftArm' : 'RightArm', k); } };
    if (id === 'gale') { pad(0.16, 0.05, 0.15, c); for (const s of [-1, 1]) { body.cyl(M, 0.055, 0.07, 0.3, { x: s * 0.09, y: 0.0, z: -0.17 }, 20); body.cyl(D, 0.06, 0.05, 0.05, { x: s * 0.09, y: 0.17, z: -0.17 }, 20); body.cyl(c, 0.05, 0.05, 0.015, { x: s * 0.09, y: -0.155, z: -0.17, glow: true }, 20); } body.box(D, 0.24, 0.2, 0.07, { z: -0.12, r: 0.02 }); }
    if (id === 'aegis') { pad(0.24, 0.09, 0.22, c); body.box(M, 0.36, 0.34, 0.05, { y: 0, z: 0.17, r: 0.04 }); body.box(c, 0.2, 0.14, 0.03, { y: 0.03, z: 0.2, r: 0.02 }); body.box(M, 0.42, 0.5, 0.05, { y: -0.04, z: -0.19, r: 0.03 }); body.box(c, 0.05, 0.36, 0.02, { y: -0.04, z: -0.22, glow: true }); head.box(M, 0.2, 0.07, 0.23, { y: 0.2, z: 0.02, r: 0.03 }); }
    if (id === 'shade') { body.box(0x2a2140, 0.4, 0.09, 0.3, { y: 0.17, z: 0.01, r: 0.045 }); for (let i = -1; i <= 1; i++) body.box(0x2a2140, 0.13, 0.62, 0.018, { x: i * 0.12, y: -0.18, z: -0.17 - Math.abs(i) * -0.012, rx: 0.08, r: 0.006 }); for (const s of [-1, 1]) head.box(c, 0.035, 0.01, 0.01, { x: s * 0.035, y: 0.075, z: 0.135, rz: s * 0.3, glow: true }); }
    if (id === 'spring') { pad(0.15, 0.05, 0.14, 0xb9bfc2); for (const s of [-1, 1]) { body.cyl(0xb9bfc2, 0.055, 0.055, 0.3, { x: s * 0.075, y: -0.02, z: -0.175 }, 20); body.cyl(c, 0.057, 0.057, 0.12, { x: s * 0.075, y: -0.02, z: -0.175, glow: true }, 20); } body.box(D, 0.22, 0.24, 0.06, { y: -0.02, z: -0.12, r: 0.02 }); body.box(0xd8dcdd, 0.09, 0.028, 0.012, { x: 0.09, y: 0.02, z: 0.182 }); body.box(0xd8dcdd, 0.028, 0.09, 0.012, { x: 0.09, y: 0.02, z: 0.182 }); }
    on('Spine2', body); if (id === 'aegis' || id === 'shade') on('Head', head);
  }
  setGun(id: string) { if (id === this.gunId) return; this.gunId = id; this.type = ITEMS[id].weapon!; for (const o of [...this.gun.children]) if (o !== this.muzzle) this.gun.remove(o); const p = gunOf(id), g = p.build(this.solid, this.glow); this.gun.add(g.body, g.mag); this.muzzle.position.set(0, 0.015, p.muzzle); }
  fire() { this.recoil = 1; this.low = 0; }
  hit() { this.flash = 0.08; }
  setXray(v: boolean, color = 0xff4a3a) { this.xray.color.setHex(color); for (const g of this.ghosts) g.visible = v; }
  setCloak(k: number) { this.gun.visible = k < 0.5; const t = k > 0.01; for (const m of this.mats) { if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; } m.opacity = 1 - k * 0.94; } (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.4 * (1 - k); }

  update(dt: number, m: Motion) {
    if (this.dead >= 0) return; const k = (r: number) => 1 - Math.exp(-r * dt), s = Math.sin(m.yaw), c = Math.cos(m.yaw), fwd = m.vx * s + m.vz * c, side = m.vx * c - m.vz * s, sp = Math.min(Math.hypot(fwd, side), 10); this.speed += (sp - this.speed) * k(12); this.recoil *= Math.exp(-13 * dt); this.flash -= dt; this.air += (+m.air - this.air) * k(10); this.low += (+(sp > 7.6 && this.recoil < 0.05) - this.low) * k(7);
    let ang = sp > 0.5 ? Math.atan2(side, fwd) : 0, dir = 1; if (Math.abs(ang) > 1.75) { ang -= Math.sign(ang) * Math.PI; dir = -1; } this.leg += (clamp(ang, -1.2, 1.2) - this.leg) * k(9);
    const v = this.speed, w = { Walk: clamp(v / 1.6, 0, 1) * clamp((4.2 - v) / 2, 0, 1), Run: clamp((v - 2.2) / 2, 0, 1), Idle: clamp(1 - v / 1.4, 0, 1) }, slow = 1 - this.air * 0.75; for (const n of ['Idle', 'Walk', 'Run'] as const) this.act[n].setEffectiveWeight(Math.max(0.0001, w[n])); this.act.Walk.setEffectiveTimeScale((dir * v * slow) / 1.55); this.act.Run.setEffectiveTimeScale((dir * Math.max(v, 3) * slow) / 5.1); this.mix.update(dt);
    this.root.rotation.y = m.yaw + this.leg; this.model.position.y = -this.air * 0.02; this.root.updateWorldMatrix(true, true);
    const F = v3.set(s * Math.cos(m.pitch), Math.sin(m.pitch), c * Math.cos(m.pitch)).clone(), R = V().set(-c, 0, s), U = V().crossVectors(R, F).normalize(); // 角色朝向、右手边、上方
    q3.setFromAxisAngle(UP, (-this.leg - 0.28) / 3); const yawQ = q3.clone(), pitchQ = Q().setFromAxisAngle(R, (m.pitch * 0.75) / 3); for (const n of ['Spine', 'Spine1', 'Spine2']) { const b = this.bones[n]; turn(b, yawQ); turn(b, pitchQ); b.updateWorldMatrix(false, true); } turn(this.bones.Head, Q().setFromAxisAngle(UP, 0.28)); this.bones.Head.updateWorldMatrix(false, true);
    // 枪托抵肩；疾跑时枪口下压
    const sh = this.bones.RightArm.getWorldPosition(V()), pistol = this.type === 'cannon', grip = sh.clone().addScaledVector(F, (pistol ? 0.43 : 0.27) - this.recoil * 0.045 - this.low * 0.08).addScaledVector(U, (pistol ? 0.04 : -0.035) - this.low * 0.2).addScaledVector(R, -0.1 - this.low * 0.05), gq = Q().setFromRotationMatrix(m1.makeBasis(R, U, v1.copy(F).negate())); gq.multiply(Q().setFromEuler(new THREE.Euler(this.recoil * 0.05 - this.low * 0.5, this.low * 0.75, 0)));
    const rq = this.root.getWorldQuaternion(q1).invert().clone(); this.gun.position.copy(this.root.worldToLocal(grip.clone())); this.gun.quaternion.copy(rq).multiply(gq); this.gun.updateWorldMatrix(false, true);
    const f = FORE[this.type]; holdGun(this.bones, this.gun, V().set(f[0], f[1], f[2]), R, U);
    for (const m of this.skin) { m.emissiveIntensity = 1; if (m.metalness < 0.3) m.emissive.setHex(this.flash > 0 ? 0x5a1a10 : 0); }
  }
  /** 中弹倒地：整个人向后倒下，几秒后移除。返回 false 表示可以清理了 */
  die(push: THREE.Vector3) { this.dead = 0; this.setXray(false); this.setCloak(0); this.fall.copy(push).setY(0).normalize(); for (const a of Object.values(this.act)) a.paused = true; this.shadow.visible = false; }
  corpse(dt: number) {
    this.dead += dt; const t = Math.min(1, this.dead / 0.62), e = t * t * (2.2 - 1.2 * t), axis = v1.crossVectors(UP, this.fall).normalize(); this.root.quaternion.setFromAxisAngle(axis, Math.min(1, e) * 1.5).multiply(q1.setFromAxisAngle(UP, this.root.userData.yaw ??= this.root.rotation.y)); this.root.position.addScaledVector(this.fall, dt * 1.6 * (1 - t)); this.model.position.y = Math.min(1, e) * 0.1;
    for (const [n, a] of [['LeftUpLeg', -0.5], ['RightLeg', 0.7], ['LeftArm', 0.6], ['Neck', 0.4]] as const) if (t < 1) this.bones[n].rotateX(a * dt * 1.5); if (this.dead > 7) this.root.position.y -= dt * 0.25; return this.dead < 9;
  }
  dispose() { this.mats.forEach(m => m.dispose()); this.xray.dispose(); (this.shadow.material as THREE.Material).dispose(); this.mix.stopAllAction(); }
}
