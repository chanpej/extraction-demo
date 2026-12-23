import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { TEMPO, MONSTERS, type HeroId, type MonsterId } from '../sim/config';
import { flatten, type Assets, type ModelId } from './assets';
import { FREE as NOPROBE, applyGI, type Probe } from './gi';
import { BEASTS, FOREARMS, LOOKS, ripple } from './looks';
import { FREE, beastPose, gripFrame, pose, type ActKind, type Hand, type Hold, type Pose } from './moves';
import { compact, simplify } from './lod';
import { cap, egg, sculpt, type Prim } from './sculpt';
import { Tentacles, type Limb } from './tentacle';

let A: Assets | null = null; const coats = new Map<string, THREE.BufferGeometry[]>();
export const setPeople = (a: Assets) => { A = a; };
const BODIES = [...Object.keys(LOOKS), 'deep', 'brute', 'cult', 'lure'], sleeves = new Map<HeroId, THREE.BufferGeometry>();
/** 第一人称的袖子 */
function sleeve(id: HeroId) { let g = sleeves.get(id); if (!g) sleeves.set(id, (g = compact(simplify(sculpt(FOREARMS[id], 0.0065, boneList, (x, y, z, m) => (m < 0.3 ? Math.sin(x * 62 + Math.sin(z * 45 + y * 30) * 1.9) * 0.0034 + Math.sin(y * 70 + x * 33) * 0.0018 : 0)), 0.5, 0.004)))); return g; }
/** 烘焙脚本用：给定骨骼名单，雕出全部造型 */
export function carve(bones: string[]) { boneList = bones; const out: Record<string, THREE.BufferGeometry[]> = {}; for (const id of BODIES) out[id] = coat(id); out.shog = blobs(); for (const id of Object.keys(LOOKS) as HeroId[]) out[`sleeve-${id}`] = [sleeve(id)]; return out; }
/** 造型用到的全部骨骼名 */
export const boneNames = () => [...new Set([...Object.values(LOOKS), ...Object.values(BEASTS), ...Object.values(FOREARMS)].flat().flatMap(p => [p.bone, p.to ?? p.bone]))];
/** 读入烘焙好的造型；文件里记着烘焙时的骨骼顺序，这里换算成模型实际的顺序 */
export function setBodies(bones: string[], shapes: Record<string, THREE.BufferGeometry[]>) {
  if (!boneList.length) rig(); const at = bones.map(b => Math.max(0, boneList.indexOf(b))); for (const list of Object.values(shapes)) for (const g of list) { const s = g.attributes.skinIndex as THREE.BufferAttribute | undefined; if (s) for (let i = 0; i < s.array.length; i++) s.array[i] = at[s.array[i]]; g.computeBoundingSphere(); }
  for (const id of BODIES) coats.set(id, shapes[id]); lumps = shapes.shog; for (const id of Object.keys(LOOKS) as HeroId[]) sleeves.set(id, shapes[`sleeve-${id}`][0]);
}
/** 三级精度：贴身、中距离、远处。雕刻出来的网格非常均匀，合并平坦处的三角形几乎看不出差别 */
const levels = (g: THREE.BufferGeometry) => [compact(simplify(g, 0.36, 0.004)), compact(simplify(g, 0.11, 0.02)), compact(simplify(g, 0.035, 0.06))], tier = (d: number) => (d < 4.5 ? 0 : d < 13 ? 1 : 2);
const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), clamp = THREE.MathUtils.clamp, DISC = new THREE.CircleGeometry(0.42, 24).rotateX(-Math.PI / 2);
const v1 = V(), v2 = V(), v4 = V(), q1 = Q(), q2 = Q(), q3 = Q();
type Bones = Record<string, THREE.Bone>;
export interface Motion { vx: number; vz: number; yaw: number; pitch: number; air: boolean; hold: Hold }
export interface Body { readonly root: THREE.Group; readonly scale: number; update(dt: number, m: Motion): void; act(k: ActKind, n?: number): void; /** at 是命中点，dir 是受力方向 */ hit(at?: THREE.Vector3, dir?: THREE.Vector3, heavy?: boolean): void; setXray(v: boolean, c?: number): void; /** 描边：敌人红色，队友蓝色 */ setRim(v: boolean, ally?: boolean): void; setCloak(k: number): void; hand(out: THREE.Vector3): THREE.Vector3; blade(): { a: THREE.Vector3; b: THREE.Vector3 } | null; /** 按距离切换精度 */ lod(d: number): void; /** 不在视野里时只推进时间 */ skip(dt: number): void; die(push: THREE.Vector3): void; corpse(dt: number): boolean; dispose(): void }

// ---------- 骨骼与反向动力学 ----------
function turn(b: THREE.Bone, q: THREE.Quaternion) { b.parent!.getWorldQuaternion(q1); q2.copy(q1).invert().multiply(q).multiply(q1); b.quaternion.premultiply(q2); }
/** 两段骨骼的反向动力学；pole 是肘部大致朝向 */
function reach(bones: Bones, side: 'Left' | 'Right', target: THREE.Vector3, pole: THREE.Vector3, hand: THREE.Quaternion) {
  const P = bones[`${side}Arm`], E = bones[`${side}ForeArm`], C = bones[`${side}Hand`], a = P.getWorldPosition(V()), b = E.getWorldPosition(V()), c = C.getWorldPosition(V()), l1 = a.distanceTo(b), l2 = b.distanceTo(c), d = target.clone().sub(a), l = clamp(d.length(), 0.08, (l1 + l2) * 0.995); d.normalize();
  const cos = clamp((l1 * l1 + l * l - l2 * l2) / (2 * l1 * l), -1, 1), s = pole.clone().addScaledVector(d, -pole.dot(d)).normalize(), elbow = a.clone().addScaledVector(d, l1 * cos).addScaledVector(s, l1 * Math.sqrt(1 - cos * cos)), end = a.clone().addScaledVector(d, l);
  q3.setFromUnitVectors(v1.copy(b).sub(a).normalize(), v2.copy(elbow).sub(a).normalize()); turn(P, q3); P.updateWorldMatrix(false, true); E.getWorldPosition(b); C.getWorldPosition(c);
  q3.setFromUnitVectors(v1.copy(c).sub(b).normalize(), v2.copy(end).sub(b).normalize()); turn(E, q3); E.updateWorldMatrix(false, true); C.parent!.getWorldQuaternion(q1); C.quaternion.copy(q1.invert().multiply(hand)); C.updateWorldMatrix(false, true);
}
function curl(bones: Bones, side: 'Left' | 'Right', open: number) { for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) for (const i of [1, 2, 3]) bones[`${side}Hand${f}${i}`]?.quaternion.setFromAxisAngle(v1.set(0, 0, 1), (i === 1 ? 0.95 : 1.15) * (1 - open) + 0.12 * open * i); }
/** 双手摆到 pose 指定的位置；origin 是双眼位置 */
function applyHands(bones: Bones, p: Pose, o: THREE.Vector3, R: THREE.Vector3, U: THREE.Vector3, F: THREE.Vector3, s: number, flare = 0.75) {
  const at = (h: Hand) => o.clone().addScaledVector(R, h[0] * s).addScaledVector(U, h[1] * s).addScaledVector(F, h[2] * s), r = gripFrame(p.r, false, R, U, F), l = gripFrame(p.l, true, R, U, F), gr = at(p.r), gl = at(p.l);
  reach(bones, 'Right', gr.clone().addScaledVector(r.k, -0.085 * s).addScaledVector(r.back, 0.022 * s), v4.copy(U).multiplyScalar(-0.8).addScaledVector(R, flare), r.palm); reach(bones, 'Left', gl.clone().addScaledVector(l.k, -0.085 * s).addScaledVector(l.back, 0.022 * s), V().copy(U).multiplyScalar(-0.8).addScaledVector(R, -flare), l.palm); return { r: gr, l: gl, rq: r.blade, lq: l.blade };
}
const smooth = (a: Pose, b: Pose, k: number) => { for (let i = 0; i < 9; i++) { a.r[i] += (b.r[i] - a.r[i]) * k; a.l[i] += (b.l[i] - a.l[i]) * k; } a.open[0] += (b.open[0] - a.open[0]) * k; a.open[1] += (b.open[1] - a.open[1]) * k; a.lunge += (b.lunge - a.lunge) * k; a.twist += (b.twist - a.twist) * k; };

// ---------- 材质 ----------
/** 布、皮革、金属、湿皮共用一个材质：顶点色的 alpha 记录质地，超过 1 的颜色自发光 */
function skin(kind: 'cloth' | 'fish', probe: Probe = NOPROBE) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }), hit = { value: 0 }, life = { value: 1 }, wounds = { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, -9, 0, 0)) }, n = kind === 'fish' ? A!.tex.cobble.n : A!.tex.sand.n, d = kind === 'fish' ? A!.tex.cobble.c : A!.tex.sand.c, f = kind === 'fish' ? 5.5 : 4.2; m.userData.hit = hit; m.userData.wounds = wounds; m.userData.life = life; m.customProgramCacheKey = () => `skin-${kind}-${probe === NOPROBE}`;
  m.onBeforeCompile = s => { applyGI(s, probe); Object.assign(s.uniforms, { sN: { value: n }, sD: { value: d }, sH: hit, sW: wounds, sL: life }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO,vON;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO=position; vON=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vO,vON; uniform sampler2D sN,sD; uniform float sH,sL; uniform vec4 sW[4]; vec3 sT; float sM,sG,sB;').replace('#include <color_fragment>', `
      vec3 b=pow(abs(normalize(vON)),vec3(4.)); b/=b.x+b.y+b.z; vec3 o=vO*${f.toFixed(1)}; float g=(texture2D(sD,o.zy).g*b.x+texture2D(sD,o.xz).g*b.y+texture2D(sD,o.xy).g*b.z)*2.2, big=(texture2D(sD,o.zy*.23).g*b.x+texture2D(sD,o.xz*.23).g*b.y+texture2D(sD,o.xy*.23).g*b.z)*2.2; sM=vColor.a; float mx=max(vColor.r,max(vColor.g,vColor.b)); sG=smoothstep(1.02,1.3,mx); float met=smoothstep(.72,.95,sM);
      diffuseColor.rgb=vColor.rgb*mix(mix(${kind === 'fish' ? '.25,1.5' : '.6,1.25'},clamp(g*${kind === 'fish' ? '.62' : '.5'},0.,1.)),1.,sG)*mix(.6,1.25,clamp(big*.5,0.,1.)); diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.5,.62,.55),met*smoothstep(1.1,1.5,big)*.8);
      sB=0.; for(int i=0;i<4;i++){ float wd=distance(vO,sW[i].xyz)+(g-1.)*.035+(big-1.)*.03; sB=max(sB,(1.-smoothstep(sW[i].w*.35,sW[i].w,wd))*step(.001,sW[i].w)); } diffuseColor.rgb=mix(diffuseColor.rgb,${kind === 'fish' ? 'vec3(.06,.10,.02)*(.6+g*.6)' : 'vec3(.12,.006,.008)*(.6+g*.6)'},sB*.92);
      vec3 n1=texture2D(sN,o.zy).xyz*2.-1.,n2=texture2D(sN,o.xz).xyz*2.-1.,n3=texture2D(sN,o.xy).xyz*2.-1.; sT=vec3(0.,n1.y,n1.x)*b.x+vec3(n2.x,0.,n2.y)*b.y+vec3(n3.xy,0.)*b.z;`)
      .replace('#include <roughnessmap_fragment>', `float met2=smoothstep(.72,.95,sM); float roughnessFactor=clamp(mix(mix(.96,${kind === 'fish' ? '.36' : '.5'},smoothstep(.05,.45,sM)),.34,met2)+(g-1.)*.14-sB*.45,.12,1.);`).replace('#include <metalnessmap_fragment>', 'float metalnessFactor=met2*.92;')
      .replace('#include <normal_fragment_maps>', `vec3 dx=dFdx(vViewPosition),dy=dFdy(vViewPosition); normal=normalize(normal+(sT.x*dx/max(length(dx),1e-5)+sT.y*dy/max(length(dy),1e-5))*${kind === 'fish' ? '1.15' : '.4'}*(1.-met2*.6)*(1.-sG));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\nfloat rim=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.); diffuseColor.rgb*=sL; totalEmissiveRadiance+=vColor.rgb*sG*1.3*sL+${kind === 'fish' ? 'vec3(.22,.5,.12)' : 'vec3(.6,.06,.04)'}*sH*(sB*.9+rim*.12)${kind === 'fish' ? '+vec3(.02,.05,.045)*rim*sL' : ''};`); };
  return m;
}
/** 原贴图偏棕，先去色再染色；军靴和手套保留细节 */
const CLOTH: Record<HeroId, [number, number, number]> = { warden: [0.16, 0.14, 0.14], rivet: [0.34, 0.24, 0.16], binder: [0.16, 0.14, 0.2], lantern: [0.34, 0.28, 0.19] };
function dye(s: THREE.WebGLProgramParametersWithUniforms) { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'vec4 cl=texture2D(map,vMapUv); float cy=dot(cl.rgb,vec3(.3,.59,.11)); diffuseColor.rgb*=mix(vec3(cy),cl.rgb,.12)*1.15;'); }
/** 只保留由指定骨骼控制的三角形 */
function keep(o: THREE.SkinnedMesh, test: (n: string) => boolean) { const ok = new Set<number>(); o.skeleton.bones.forEach((b, i) => { if (test(b.name.replace(/mixamorig:?/, ''))) ok.add(i); }); const g = o.geometry.clone(), I = g.index!, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, on = (v: number) => { let w = 0; for (let k = 0; k < 4; k++) if (ok.has(si.getComponent(v, k))) w += sw.getComponent(v, k); return w > 0.55; }, out: number[] = []; for (let i = 0; i < I.count; i += 3) { const t = [I.getX(i), I.getX(i + 1), I.getX(i + 2)]; if (t.every(on)) out.push(...t); } g.setIndex(out); return g; }
const under = new Map<string, THREE.BufferGeometry[]>();
let boneList: string[] = [];
function rig() { const model = SkeletonUtils.clone(A!.models.soldier.scene), bones: Bones = {}, skins: THREE.SkinnedMesh[] = []; model.traverse(o => { if (o instanceof THREE.Bone) bones[o.name.replace(/mixamorig:?/, '')] = o; if (o instanceof THREE.SkinnedMesh) skins.push(o); }); if (!boneList.length) boneList = Object.keys(bones); return { model, bones, skins }; }
function coat(name: string) { const id = name === 'fry' ? 'deep' : name; let g = coats.get(id); if (!g) { if (!boneList.length) rig(); const p: Prim[] = id in LOOKS ? LOOKS[id as HeroId] : BEASTS[id as 'deep']; g = levels(sculpt(p, id in LOOKS || id === 'cult' ? 0.0135 : 0.0105, boneList, ripple)); coats.set(id, g); } return g; }

// ---------- 武器 ----------
const HELD: Partial<Record<HeroId, { id: ModelId; s: number; y: number; tip: number; ry: number }>> = { warden: { id: 'antique_estoc', s: 0.86, y: 0, tip: 1.08, ry: 0 }, rivet: { id: 'ornate_war_hammer', s: 1.95, y: 0.02, tip: 1.02, ry: 0 } };
const held = new Map<string, ReturnType<typeof flatten>['parts']>(); // 别人手里的武器用简化模型，自己手里的保持原样
function prop(id: ModelId, probe: Probe, mats: THREE.Material[]) { const g = new THREE.Group(); const key = `${id}|${probe === NOPROBE}`; let parts = held.get(key); if (!parts) { parts = flatten(A!.models[id]).parts; if (probe === NOPROBE) for (const p of parts) p.geo = compact(simplify(p.geo, 0.22, 0.03)); held.set(key, parts); } for (const p of parts) { const m = p.mat.clone(); m.onBeforeCompile = s => applyGI(s, probe); m.customProgramCacheKey = () => `prop-${probe === NOPROBE}`; if (/glass/i.test(m.name)) { m.transparent = true; m.opacity = 0.25; m.depthWrite = false; } mats.push(m); g.add(new THREE.Mesh(p.geo, m)); } return g; }
const GLOWS = new Map<number, THREE.MeshBasicMaterial>(), glow = (c: number, k: number) => { const key = c * 10 + k; let m = GLOWS.get(key); if (!m) GLOWS.set(key, (m = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) }))); return m; };
let tome: THREE.BufferGeometry | null = null;
/** 摊开的魔典：书页微微发光 */
function book(probe: Probe, mats: THREE.Material[]) { const g = new THREE.Group(), cover = skin('cloth', probe); mats.push(cover); const c = (tome ??= sculpt([egg('x', [-0.075, 0.006, 0], [0.078, 0.009, 0.112], 0x3a1820, { m: 0.5, k: 0.006, tilt: 0 }), egg('x', [0.075, 0.006, 0], [0.078, 0.009, 0.112], 0x3a1820, { m: 0.5, k: 0.006 }), cap('x', [0, 0.004, -0.1], [0, 0.004, 0.1], 0.012, 0.012, 0xa87a3a, { m: 1, k: 0.004 })], 0.008, null)); g.add(new THREE.Mesh(c, cover)); const pg = new THREE.PlaneGeometry(0.13, 0.19, 8, 1).rotateX(-Math.PI / 2), P = pg.attributes.position; for (let i = 0; i < P.count; i++) P.setY(i, 0.02 + 0.016 * Math.sin(((P.getX(i) + 0.065) / 0.13) * Math.PI)); pg.computeVertexNormals(); const pm = new THREE.MeshStandardMaterial({ map: runes(), emissiveMap: runes(), emissive: 0x9a5aff, emissiveIntensity: 1.5, color: 0x9a8a70, roughness: 0.9, side: THREE.DoubleSide }); pm.onBeforeCompile = s => applyGI(s, probe); mats.push(pm); for (const s of [-1, 1]) { const m = new THREE.Mesh(pg, pm); m.position.x = s * 0.07; g.add(m); } return g; }
let runeTex: THREE.CanvasTexture | null = null;
function runes() { if (runeTex) return runeTex; const c = document.createElement('canvas'); c.width = 128; c.height = 192; const g = c.getContext('2d')!; g.fillStyle = '#2a2018'; g.fillRect(0, 0, 128, 192); g.strokeStyle = '#d8b8ff'; g.lineWidth = 2; for (let y = 16; y < 180; y += 15) for (let x = 12; x < 112; x += 11) { if (y > 60 && y < 122) continue; g.beginPath(); g.moveTo(x + Math.random() * 7, y); g.lineTo(x + Math.random() * 7, y + 8); g.lineTo(x + Math.random() * 7, y + 3); g.stroke(); } g.beginPath(); g.arc(64, 90, 26, 0, 7); g.stroke(); for (let i = 0; i < 5; i++) { const a = i * 2.513 - 1.57; g.lineTo(64 + Math.cos(a) * 26, 90 + Math.sin(a) * 26); } g.closePath(); g.stroke(); runeTex = new THREE.CanvasTexture(c); runeTex.colorSpace = THREE.SRGBColorSpace; return runeTex; }

/** 手上拿的东西：剑、战锤、魔典与咒火、提灯与灯焰 */
class Gear {
  readonly mats: THREE.Material[] = []; readonly right = new THREE.Group(); readonly left = new THREE.Group(); readonly orb: THREE.Mesh | null = null; private tip: number; private lamp: THREE.Group | null = null; private sway = new THREE.Vector2(); private prev = V();
  constructor(private hero: HeroId, probe: Probe) {
    const h = HELD[hero]; this.tip = h?.tip ?? 0; if (h) { const g = prop(h.id, probe, this.mats); g.scale.setScalar(h.s); g.position.y = h.y; g.rotation.y = h.ry; this.right.add(g); }
    if (hero === 'binder') { const b = book(probe, this.mats); b.position.set(0, 0, 0); this.left.add(b); } if (hero === 'lantern') { this.lamp = prop('Lantern_01', probe, this.mats); this.lamp.scale.setScalar(1.15); this.lamp.children.forEach(c => (c.position.y = -0.31)); const f = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8).scale(1, 1.5, 1), glow(0xffa040, 7)); f.position.y = -0.2; this.lamp.add(f); this.left.add(this.lamp); }
    if (hero === 'binder' || hero === 'lantern') { this.orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.035, 2), glow(hero === 'binder' ? 0x9a5aff : 0xffa040, 4)); this.right.add(this.orb); }
  }
  place(h: ReturnType<typeof applyHands>, R: THREE.Vector3, U: THREE.Vector3, F: THREE.Vector3, dt: number, t: number, s: number) {
    this.right.position.copy(h.r); this.right.quaternion.copy(h.rq); this.left.position.copy(h.l); this.left.quaternion.copy(h.lq); this.right.scale.setScalar(s); this.left.scale.setScalar(s);
    if (this.hero === 'binder') { this.left.position.addScaledVector(U, 0.035 * s).addScaledVector(F, 0.03 * s); this.left.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(R, U, F.clone().negate())); this.left.rotateX(0.5); this.left.rotateY(-0.25); }
    if (this.lamp) { const v = h.l.clone().sub(this.prev); this.prev.copy(h.l); if (dt && v.length() < 1) { this.sway.x += (clamp(v.dot(R) * 6, -0.5, 0.5) - this.sway.x) * Math.min(1, dt * 9); this.sway.y += (clamp(v.dot(F) * 6, -0.5, 0.5) - this.sway.y) * Math.min(1, dt * 9); } this.left.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(R, UP, V().crossVectors(R, UP).normalize())); this.lamp.rotation.set(this.sway.y + Math.sin(t * 2.1) * 0.04, 0, this.sway.x + Math.cos(t * 1.7) * 0.04); }
    if (this.orb) { this.orb.position.set(0, 0, 0); this.right.quaternion.identity(); this.right.position.addScaledVector(F, 0.05 * s).addScaledVector(U, 0.05 * s); this.orb.scale.setScalar(1 + Math.sin(t * 9) * 0.12); this.orb.rotation.set(t * 2, t * 3, 0); }
  }
  ends() { if (!this.tip) return null; this.right.updateWorldMatrix(true, false); return { a: V().set(0, this.tip * 0.28, 0).applyMatrix4(this.right.matrixWorld), b: V().set(0, this.tip, 0).applyMatrix4(this.right.matrixWorld) }; }
}

/** 第一人称双手与武器 */
export class Hands {
  readonly root = new THREE.Group(); private bones: Bones; private gear: Gear | null = null; private cur: Pose | null = null; private hero: HeroId = 'warden'; private base: THREE.MeshStandardMaterial[] = []; private sleeve: THREE.SkinnedMesh | null = null; private skel: THREE.Skeleton; private rest = new Map<THREE.Bone, THREE.Quaternion>();
  constructor(private probe: Probe) {
    const r = rig(); this.bones = r.bones; this.root.add(r.model); r.model.position.set(0, -1.655, 0.02); r.model.updateWorldMatrix(true, true); const list = boneList.map(n => r.bones[n]); this.skel = new THREE.Skeleton(list, list.map(b => new THREE.Matrix4().copy(b.matrixWorld).multiply(new THREE.Matrix4()).invert().multiply(new THREE.Matrix4().makeTranslation(0, -1.655, 0.02)))); list.forEach(b => this.rest.set(b, b.quaternion.clone()));
    for (const s of r.skins) { if (/visor/i.test(s.name)) { s.visible = false; continue; } s.geometry = keep(s, n => /(Left|Right)(Hand)/.test(n)); const m = (s.material as THREE.MeshStandardMaterial).clone(); m.roughness = 0.75; m.metalness = 0; m.transparent = false; m.side = THREE.FrontSide; m.onBeforeCompile = x => { applyGI(x, probe); dye(x); }; m.customProgramCacheKey = () => 'hands'; s.material = m; s.frustumCulled = false; this.base.push(m); }
  }
  setHero(id: HeroId) {
    if (this.gear && this.hero === id) return; this.hero = id; if (this.gear) this.root.remove(this.gear.right, this.gear.left); this.gear = new Gear(id, this.probe); this.root.add(this.gear.right, this.gear.left); this.cur = null; this.base.forEach(m => m.color.setRGB(...CLOTH[id]));
    if (this.sleeve) this.sleeve.removeFromParent(); const g = sleeve(id);
    const m = skin('cloth', this.probe); m.side = THREE.DoubleSide; this.sleeve = new THREE.SkinnedMesh(g, m); this.sleeve.bind(this.skel, new THREE.Matrix4()); this.sleeve.frustumCulled = false; this.root.add(this.sleeve);
  }
  /** origin 通常是原点（相机处），可加上晃动偏移 */
  update(dt: number, t: number, target: Pose, off: THREE.Vector3, tilt: THREE.Euler, snap: number) {
    if (!this.gear) return; if (!this.cur) this.cur = structuredClone(target); else smooth(this.cur, target, 1 - Math.exp(-snap * dt)); for (const [b, q] of this.rest) b.quaternion.copy(q); this.root.updateWorldMatrix(true, true);
    const q = Q().setFromEuler(tilt), R = V().set(1, 0, 0).applyQuaternion(q), U = V().set(0, 1, 0).applyQuaternion(q), F = V().set(0, 0, -1).applyQuaternion(q), o = off.clone().addScaledVector(F, this.cur.lunge * 0.25); this.root.position.copy(off).multiplyScalar(0.6); this.root.updateWorldMatrix(true, true); curl(this.bones, 'Right', this.cur.open[0]); curl(this.bones, 'Left', this.cur.open[1]);
    const h = applyHands(this.bones, this.cur, o, R, U, F, 1, 0.12); const inv = this.root.position; h.r.sub(inv); h.l.sub(inv); this.gear.place(h, R, U, F, dt, t, 1);
  }
  get orb() { return this.gear?.orb ?? null; }
  ends() { return this.gear?.ends() ?? null; }
}

/** 红色描边：把模型沿法线撑大一圈，只画背面。线宽按屏幕算，远近一样醒目；深度略往后推，不会画到自己身上；远处加亮，抵消雾气 */
/** RIM_K 抵消自动曝光；RIM_S 是设置里的描边强度 0–1 */
export const RIM_K = { value: 1 }, RIM_S = { value: 0.4 };
function rimMat(skinned: boolean, rgb: string, more?: (s: THREE.WebGLProgramParametersWithUniforms) => void) {
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide, fog: false }); m.customProgramCacheKey = () => `rim-${skinned}-${!!more}-${rgb}`;
  m.onBeforeCompile = s => { s.uniforms.rK = RIM_K; s.uniforms.rS = RIM_S; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float rD; uniform float rS;').replace('#include <project_vertex>', `#include <project_vertex>
    vec3 rN=normalize(normalMatrix*${skinned ? 'objectNormal' : 'normal'}); vec2 rO=rN.xy/max(length(rN.xy),.35); rD=-mvPosition.z; vec4 rB=projectionMatrix*(mvPosition-vec4(0.,0.,min(.3,rD*.08),0.)); gl_Position.z=rB.z/rB.w*gl_Position.w; gl_Position.xy+=rO*vec2(projectionMatrix[0][0]/projectionMatrix[1][1],1.)*mix(.0024,.0074,rS)*gl_Position.w;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float rD; uniform float rK,rS;').replace('#include <opaque_fragment>', `outgoingLight=vec3(${rgb})*rK*mix(.3,1.,rS)*min(exp(rD*.03),4.);\n#include <opaque_fragment>`); more?.(s); };
  return m;
}
const RED = '.85,.0,.022', RIM = rimMat(true, RED), RIM_ALLY = rimMat(true, '.05,.30,.48');
/** 把命中点换算到绑定姿势，记成一处伤口 */
function wound(m: THREE.Material, root: THREE.Object3D, at: THREE.Vector3, scale: number, i: number, heavy: boolean) { const p = at.clone().sub(root.position).applyAxisAngle(UP, -root.rotation.y).divideScalar(scale), w = (m.userData.wounds as { value: THREE.Vector4[] }).value[i % 4]; w.set(-clamp(p.x, -0.13, 0.13), clamp(p.y * 1.12, 0.95, 1.66), -clamp(p.z, -0.1, 0.13), heavy ? 0.2 : 0.13); }
/** 有骨骼的角色：调查员、深潜者、祭司、邪教徒。腿部按实际位移播放走跑动画，双手由姿势表驱动 */
export class Actor implements Body {
  readonly root = new THREE.Group(); readonly scale: number; private model: THREE.Object3D; private bones: Bones; private mix: THREE.AnimationMixer; private anim: Record<'Idle' | 'Walk' | 'Run', THREE.AnimationAction>; private mats: THREE.Material[] = []; private skinMat: THREE.MeshStandardMaterial; private gear: Gear | null = null; private ghosts: THREE.SkinnedMesh[] = []; private rims: THREE.SkinnedMesh[] = []; private tiers: { m: THREE.Mesh[]; g: THREE.BufferGeometry[] }[] = []; private level = 0; private xray = new THREE.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.2, depthTest: false, depthWrite: false }); private shadow: THREE.Mesh;
  private leg = 0; private speed = 0; private air = 0; private flash = 0; private crouch = 0; private flinch = 0; private flinchA = 0; private wi = 0; private dead = -1; private fall = V(); private cur: Pose; private kind: ActKind = 'none'; private n = 0; private at = 9; private t = Math.random() * 9; private beast: MonsterId | null; private hero: HeroId | null;
  constructor(id: HeroId | Exclude<MonsterId, 'shog'>) {
    this.hero = id in LOOKS ? (id as HeroId) : null; this.beast = this.hero ? null : (id as MonsterId); this.scale = this.beast ? MONSTERS[this.beast].scale : 1; const r = rig(); this.model = r.model; this.bones = r.bones; r.model.updateWorldMatrix(true, true); const list = boneList.map(n => r.bones[n]), skel = new THREE.Skeleton(list);
    this.skinMat = skin(this.beast && this.beast !== 'cult' ? 'fish' : 'cloth'); this.mats.push(this.skinMat); const shapes = coat(id), body = new THREE.SkinnedMesh(shapes[0], this.skinMat); this.tiers.push({ m: [body], g: shapes }); this.root.add(body); body.bind(skel, new THREE.Matrix4()); const meshes: THREE.SkinnedMesh[] = [body];
    for (const s of r.skins) { if (!this.hero || /visor/i.test(s.name)) { s.visible = false; continue; } let g = under.get('hero'); if (!g) { const k = keep(s, n => /^(Left|Right)(Leg|Foot|Toe|Hand)/.test(n)); under.set('hero', (g = [compact(k), compact(simplify(k, 0.3, 0.02)), compact(simplify(k, 0.1, 0.06))])); } s.geometry = g[0]; this.tiers.push({ m: [s], g }); const m = (s.material as THREE.MeshStandardMaterial).clone(); m.color.setRGB(...CLOTH[this.hero]); m.roughness = 0.85; m.metalness = 0; m.transparent = false; m.side = THREE.FrontSide; m.onBeforeCompile = x => { applyGI(x); dye(x); }; m.customProgramCacheKey = () => 'under'; s.material = m; this.mats.push(m); meshes.push(s); }
    for (const s of meshes) { s.frustumCulled = false; s.receiveShadow = true; const x = s.clone(); x.material = this.xray; x.visible = false; x.renderOrder = 5; x.bind(s.skeleton, s.bindMatrix); s.parent!.add(x); this.ghosts.push(x); const o = s.clone(); o.material = RIM; o.visible = o.receiveShadow = false; o.bind(s.skeleton, s.bindMatrix); s.parent!.add(o); this.rims.push(o); this.tiers.find(t => t.m[0] === s)?.m.push(x, o); }
    this.model.rotation.y = Math.PI; this.root.add(this.model); this.root.scale.setScalar(this.scale); const src = A!.models.soldier; this.mix = new THREE.AnimationMixer(this.model); const clip = (n: string) => this.mix.clipAction(src.animations.find(a => a.name === n)!); this.anim = { Idle: clip('Idle'), Walk: clip('Walk'), Run: clip('Run') }; for (const a of Object.values(this.anim)) { a.play(); a.time = Math.random() * 0.6; a.setEffectiveWeight(0); }
    if (this.hero) { this.gear = new Gear(this.hero, NOPROBE); this.mats.push(...this.gear.mats); this.root.add(this.gear.right, this.gear.left); } this.shadow = new THREE.Mesh(DISC, new THREE.MeshBasicMaterial({ color: 0x020203, transparent: true, opacity: 0.5, depthWrite: false })); this.shadow.position.y = 0.04; this.root.add(this.shadow);
    this.cur = this.hero ? pose(this.hero, 'none', 0, 9, FREE) : beastPose(this.beast!, 'none', 9, FREE, 0);
  }
  act(k: ActKind, n = 0) { this.kind = k; this.n = n; this.at = 0; }
  hit(at?: THREE.Vector3, dir?: THREE.Vector3, heavy = false) { this.flash = 1; if (at) wound(this.skinMat, this.root, at, this.scale, this.wi++, heavy); if (dir) { this.flinch = Math.min(1.4, this.flinch + (heavy ? 1.1 : 0.65)); this.flinchA = Math.atan2(dir.x, dir.z); } }
  setXray(v: boolean, color = 0xff4a3a) { this.xray.color.setHex(color).multiplyScalar(RIM_K.value); /* 暗处自动曝光会把它照成一片白 */ for (const g of this.ghosts) g.visible = v; }
  setRim(v: boolean, ally = false) { for (const r of this.rims) { r.visible = v; r.material = ally ? RIM_ALLY : RIM; } }
  setCloak(k: number) { if (this.gear) this.gear.right.visible = this.gear.left.visible = k < 0.5; const t = k > 0.01; for (const m of this.mats) { if (m.userData.fixed ?? (m.userData.fixed = m.transparent && !t && m.opacity < 1)) continue; if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; } m.opacity = 1 - k * 0.94; } (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - k); }
  hand(out: THREE.Vector3) { return this.bones.RightHand.getWorldPosition(out); }
  blade() { return this.gear?.ends() ?? null; }
  lod(d: number) { const k = tier(d); if (k === this.level) return; this.level = k; for (const t of this.tiers) for (const m of t.m) m.geometry = t.g[k]; }
  skip(dt: number) { this.t += dt; this.at += dt; this.flash = 0; }
  update(dt: number, m: Motion) {
    if (this.dead >= 0) return; this.t += dt; this.at += this.kind === 'swing' || this.kind === 'claw' ? dt / TEMPO : dt; const k = (r: number) => 1 - Math.exp(-r * dt), S = this.scale, s = Math.sin(m.yaw), c = Math.cos(m.yaw), fwd = (m.vx * s + m.vz * c) / S, side = (m.vx * c - m.vz * s) / S, sp = Math.min(Math.hypot(fwd, side), 10); this.speed += (sp - this.speed) * k(12); this.flash = Math.max(0, this.flash - dt * 6); this.air += (+m.air - this.air) * k(10);
    let ang = sp > 0.5 ? Math.atan2(side, fwd) : 0, dir = 1; if (Math.abs(ang) > 1.75) { ang -= Math.sign(ang) * Math.PI; dir = -1; } this.leg += (clamp(ang, -1.2, 1.2) - this.leg) * k(9);
    const v = this.speed, w = { Walk: clamp(v / 1.6, 0, 1) * clamp((4.2 - v) / 2, 0, 1), Run: clamp((v - 2.2) / 2, 0, 1), Idle: clamp(1 - v / 1.4, 0, 1) }, slow = 1 - this.air * 0.75; for (const n of ['Idle', 'Walk', 'Run'] as const) this.anim[n].setEffectiveWeight(Math.max(0.0001, w[n])); this.anim.Walk.setEffectiveTimeScale((dir * v * slow) / 1.55); this.anim.Run.setEffectiveTimeScale((dir * Math.max(v, 3) * slow) / 5.1); this.mix.update(dt); this.flinch *= Math.exp(-7 * dt);
    const want = this.hero ? pose(this.hero, this.kind, this.n, this.at, m.hold) : beastPose(this.beast!, this.kind, this.at, m.hold, this.t); smooth(this.cur, want, k(this.at < 0.5 ? 38 : 14)); this.root.rotation.y = m.yaw + this.leg; this.root.updateWorldMatrix(true, true);
    const pit = this.beast ? 0 : m.pitch, F = V().set(s * Math.cos(pit), Math.sin(pit), c * Math.cos(pit)), R = V().set(-c, 0, s), U = V().crossVectors(R, F).normalize(), fishy = !!this.beast && this.beast !== 'cult', low = this.hero ? (m.hold.low ? 0.95 : 0) : !fishy ? 0 : m.hold.coil ? 1.15 : m.hold.leap ? 0.25 : m.hold.stalk ? 0.95 : m.hold.tired ? 0.8 : m.hold.still ? 0 : this.beast === 'brute' ? 0.35 : 0.55; this.crouch += (low - this.crouch) * k(m.hold.coil || m.hold.leap ? 14 : 6); const cr = this.crouch, hunch = fishy ? (m.hold.still ? 0.12 : 0.62 + cr * 0.42) : this.beast ? 0.22 : 0.06 + cr * 0.4;
    if (fishy || cr > 0.01) { for (const sd of ['Left', 'Right']) { turn(this.bones[`${sd}UpLeg`], Q().setFromAxisAngle(R, cr * 0.95)); this.bones[`${sd}UpLeg`].updateWorldMatrix(false, true); turn(this.bones[`${sd}Leg`], Q().setFromAxisAngle(R, -cr * 1.5)); this.bones[`${sd}Leg`].updateWorldMatrix(false, true); turn(this.bones[`${sd}Foot`], Q().setFromAxisAngle(R, cr * 0.55)); } this.model.position.y = -0.43 * (1 - Math.cos(cr * 0.95)) - 0.45 * (1 - Math.cos(cr * 0.55)); this.root.updateWorldMatrix(true, true); }
    const yawQ = Q().setFromAxisAngle(UP, (-this.leg - this.cur.twist * 0.8) / 3), pitchQ = Q().setFromAxisAngle(R, (pit * 0.75 - hunch - this.cur.lunge * 1.2) / 3).multiply(Q().setFromAxisAngle(v4.set(Math.cos(this.flinchA), 0, -Math.sin(this.flinchA)), this.flinch * 0.3)); for (const n of ['Spine', 'Spine1', 'Spine2']) { const b = this.bones[n]; turn(b, yawQ); turn(b, pitchQ); b.updateWorldMatrix(false, true); } turn(this.bones.Head, Q().setFromAxisAngle(R, hunch * (fishy ? 0.7 : 0.9) + (fishy ? Math.sin(this.t * 2.3) * 0.06 : 0)).multiply(Q().setFromAxisAngle(UP, this.cur.twist * 0.8))); this.bones.Head.updateWorldMatrix(false, true);
    const eye = this.bones.LeftArm.getWorldPosition(V()).add(this.bones.RightArm.getWorldPosition(V())).multiplyScalar(0.5).addScaledVector(U, 0.17 * S); curl(this.bones, 'Right', this.cur.open[0]); curl(this.bones, 'Left', this.cur.open[1]); const h = applyHands(this.bones, this.cur, eye, R, U, F, S);
    if (this.gear) { const inv = this.root.getWorldQuaternion(Q()).invert(), L = (x: THREE.Vector3) => this.root.worldToLocal(x); L(h.r); L(h.l); h.rq.premultiply(inv); h.lq.premultiply(inv); this.gear.place(h, R.clone().applyQuaternion(inv), U.clone().applyQuaternion(inv), F.clone().applyQuaternion(inv), dt, this.t, 1); } (this.skinMat.userData.hit as { value: number }).value = this.flash; const lf = this.skinMat.userData.life as { value: number }; lf.value += ((m.hold.still ? 0.1 : 1) - lf.value) * k(9);
  }
  die(push: THREE.Vector3) { this.dead = 0; this.setXray(false); this.setRim(false); this.setCloak(0); this.fall.copy(push).setY(0).normalize(); for (const a of Object.values(this.anim)) a.paused = true; this.shadow.visible = false; (this.skinMat.userData.hit as { value: number }).value = 0; }
  corpse(dt: number) {
    this.dead += dt; const t = Math.min(1, this.dead / 0.62), e = t * t * (2.2 - 1.2 * t), axis = v1.crossVectors(UP, this.fall).normalize(); this.root.quaternion.setFromAxisAngle(axis, Math.min(1, e) * 1.5).multiply(q1.setFromAxisAngle(UP, (this.root.userData.yaw ??= this.root.rotation.y) as number)); this.root.position.addScaledVector(this.fall, dt * 1.6 * (1 - t)); this.model.position.y = Math.min(1, e) * 0.1;
    for (const [n, a] of [['LeftUpLeg', -0.5], ['RightLeg', 0.7], ['LeftArm', 0.6], ['Neck', 0.4]] as const) if (t < 1) this.bones[n].rotateX(a * dt * 1.5); if (this.dead > 7) this.root.position.y -= dt * 0.25; return this.dead < 9;
  }
  dispose() { this.mats.forEach(m => m.dispose()); this.xray.dispose(); (this.shadow.material as THREE.Material).dispose(); this.mix.stopAllAction(); }
}

// ---------- 修格斯 ----------
let lump: THREE.BufferGeometry | null = null, lumps: THREE.BufferGeometry[] | null = null; const blobs = () => (lumps ??= levels(blob()));
function blob() {
  if (lump) return lump; const p: Prim[] = [], rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(77), C = [0x16201c, 0x1c2820, 0x201a24, 0x122020]; p.push(egg('x', [0, 0.75, 0], [1.0, 0.9, 1.0], C[0], { m: 0.5 }), egg('x', [0, 1.45, 0.1], [0.72, 0.7, 0.7], C[1], { m: 0.5, k: 0.25 }), egg('x', [0, 0.02, 0], [1.42, 0.13, 1.36], C[3], { m: 0.6, k: 0.3 }), egg('x', [0.5, 0.01, 0.9], [0.6, 0.08, 0.5], C[3], { m: 0.6, k: 0.2 }), egg('x', [-0.7, 0.01, 0.7], [0.55, 0.08, 0.6], C[3], { m: 0.6, k: 0.2 }));
  for (let i = 0; i < 20; i++) { const a = rnd() * 6.283, h = 0.15 + rnd() * 1.5, r = (1.02 - h * 0.34) * (0.85 + rnd() * 0.25), s = 0.18 + rnd() * 0.24; p.push(egg('x', [Math.cos(a) * r, h, Math.sin(a) * r], [s, s * (0.7 + rnd() * 0.5), s], C[i % 4], { m: 0.5, k: 0.14 })); }
  for (let i = 0; i < 17; i++) { const a = i < 9 ? 1.57 + (rnd() - 0.5) * 2.2 : rnd() * 6.283, h = 0.55 + rnd() * 1.45, r = (1.06 - Math.max(0, h - 0.8) * 0.5) * 1.0, s = 0.05 + rnd() * 0.1, x = Math.cos(a) * r, z = Math.sin(a) * r; p.push(egg('x', [x, h, z], [s * 1.35, s * 1.25, s * 1.35], 0x2a1a1c, { m: 0.6, k: 0.05 }), egg('x', [x * 1.07, h, z * 1.07], [s, s, s], 0xd8c050, { m: 0.6, k: 0.01, glow: 1.3 }), egg('x', [x * 1.07 + Math.cos(a) * s * 0.82, h, z * 1.07 + Math.sin(a) * s * 0.82], [s * 0.42, s * 0.8, s * 0.42], 0x060404, { m: 0.6, k: 0.004 })); }
  for (const [y, z, w] of [[1.12, 0.98, 0.34], [0.5, 1.06, 0.26]]) { p.push(egg('x', [0, y, z], [w, 0.12, 0.2], 0x3a0c10, { cut: true, k: 0.05 })); for (let i = -4; i <= 4; i++) for (const s of [-1, 1]) p.push(cap('x', [(i * w) / 5, y + s * 0.115, z - 0.05], [(i * w) / 5.2, y + s * 0.03, z + 0.02], 0.02, 0.003, 0xb8b090, { m: 0.5, k: 0.008 })); }
  lump = sculpt(p, 0.03, null, (x, y, z) => Math.sin(x * 23 + y * 9) * Math.sin(z * 21) * 0.012 + Math.sin(x * 47) * Math.sin(y * 41 + z * 44) * 0.005); return lump;
}
export class Shoggoth implements Body {
  readonly root = new THREE.Group(); readonly scale = MONSTERS.shog.scale; private mat = skin('fish'); private body: THREE.Mesh; private ghost: THREE.Mesh; private rim: THREE.Mesh; private xray = new THREE.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.3, depthTest: false, depthWrite: false }); private limbs: Tentacles; private big: Tentacles; private flash = 0; private dead = -1; private t = 0; private slam = 9; private wind = 0;
  constructor() {
    const sway = 'float bA=sin(bT*1.6+position.y*4.+position.x*3.)*.045+sin(bT*2.7+position.z*6.-position.y*3.)*.03; transformed+=normal*bA; transformed.xz*=1.+sin(bT*1.1+position.y*2.)*.035-bW*.12; transformed.y*=1.+sin(bT*1.3)*.04+bW*.2;', base = this.mat.onBeforeCompile, tm = { value: 0 }, w = { value: 0 }; this.mat.userData.t = tm; this.mat.userData.w = w; this.mat.customProgramCacheKey = () => 'shog'; this.mat.onBeforeCompile = (s, r) => { base.call(this.mat, s, r); Object.assign(s.uniforms, { bT: tm, bW: w }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float bT,bW;').replace('vO=position; vON=normal;', 'vO=position; vON=normal; ' + sway); };
    const rimM = rimMat(false, RED, s => { Object.assign(s.uniforms, { bT: tm, bW: w }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float bT,bW;').replace('#include <begin_vertex>', '#include <begin_vertex>\n' + sway); });
    this.body = new THREE.Mesh(blobs()[0], this.mat); this.body.receiveShadow = true; this.ghost = new THREE.Mesh(blobs()[0], this.xray); this.ghost.visible = false; this.rim = new THREE.Mesh(blobs()[0], rimM); this.rim.visible = false; this.root.add(this.body, this.ghost, this.rim); this.root.scale.setScalar(this.scale);
    const L: Limb[] = Array.from({ length: 9 }, (_, i) => { const a = (i / 9) * 6.283 + 0.3; return { x: Math.sin(a) * 0.95, y: -0.06, z: Math.cos(a) * 0.95, ry: a, len: 1.1 + (i % 3) * 0.25, r: 0.13, phase: i * 2.1, lean: 0.75 }; }); this.limbs = new Tentacles(L, 0xd8ffe8, 1.3); this.limbs.set(1); this.big = new Tentacles([-0.6, 0.62].map((x, i) => ({ x, y: 1.1, z: 0.35, ry: x * 0.5, len: 2.1, r: 0.17, phase: i * 3, lean: 0.35 })), 0xd8ffe8, 1); this.big.set(1); this.root.add(this.limbs.mesh, this.big.mesh);
  }
  update(dt: number, m: Motion) { if (this.dead >= 0) return; this.t += dt; this.slam += dt; this.flash = Math.max(0, this.flash - dt * 6); this.wind += (+m.hold.wind - this.wind) * (1 - Math.exp(-7 * dt)); this.root.rotation.y = m.yaw; this.mat.userData.t.value = this.t * (1 + this.wind); this.mat.userData.w.value = this.wind; (this.mat.userData.hit as { value: number }).value = this.flash; this.big.set(1, this.slam < 0.35 ? 4.5 * (1 - this.slam / 0.6) : 1 - this.wind * 2.6); }
  act(k: ActKind) { if (k === 'claw' || k === 'cast') this.slam = 0; }
  private wi = 0;
  hit(at?: THREE.Vector3) { this.flash = 1; if (at) { const p = this.body.worldToLocal(at.clone()), w = (this.mat.userData.wounds as { value: THREE.Vector4[] }).value[this.wi++ % 4]; w.set(p.x, p.y, p.z, 0.32); } }
  setXray(v: boolean) { this.ghost.visible = v; }
  setRim(v: boolean) { this.rim.visible = v; }
  setCloak() { /* 不会隐身 */ }
  lod(d: number) { this.body.geometry = this.ghost.geometry = this.rim.geometry = blobs()[tier(d - 3)]; }
  skip(dt: number) { this.t += dt; this.slam += dt; }
  hand(out: THREE.Vector3) { return out.copy(this.root.position).setY(3); }
  blade() { return null; }
  die() { this.dead = 0; this.ghost.visible = this.rim.visible = false; }
  corpse(dt: number) { this.dead += dt; const k = Math.max(0.02, 1 - this.dead / 3.2); this.mat.userData.t.value += dt * 6; this.root.scale.set(this.scale * (1.3 - k * 0.3), this.scale * k, this.scale * (1.3 - k * 0.3)); this.limbs.set(k); this.big.set(k); return this.dead < 3.2; }
  dispose() { this.mat.dispose(); this.xray.dispose(); (this.rim.material as THREE.Material).dispose(); this.limbs.dispose(); this.big.dispose(); }
}
export const makeBody = (id: HeroId | MonsterId): Body => (id === 'shog' ? new Shoggoth() : new Actor(id));
