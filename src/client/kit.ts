import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Assets } from './assets';
import { FREE, applyGI, type Probe } from './gi';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const flat = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
interface At { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; glow?: boolean; r?: number }
const E = new THREE.Euler(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1);

export function paint(g: THREE.BufferGeometry, color: number, k = 1) {
  const c = new THREE.Color(color).multiplyScalar(k), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
/** 倒角方块；太薄的面退化成普通方块 */
export function chamfer(w: number, h: number, d: number, r = 0.04, seg = 1): THREE.BufferGeometry {
  const m = Math.min(w, h, d); if (m < 0.05) return flat(new THREE.BoxGeometry(w, h, d)); return flat(new RoundedBoxGeometry(w, h, d, seg, Math.min(r, m * 0.35)));
}

/** 用少量基本形状拼模型，最后合并成“实体 + 发光”两个网格 */
export class Kit {
  /** raw 为真时使用原始颜色，不做统一调色 */
  constructor(private raw = false, private seg = 2) {}
  private solid: THREE.BufferGeometry[] = []; private lit: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: number, o: At = {}) {
    let geo = flat(g); geo.deleteAttribute('uv'); geo = paint(geo, o.glow || this.raw ? color : tone(color).getHex(), o.glow ? 2.6 : 1);
    geo.applyMatrix4(M.compose(new THREE.Vector3(o.x ?? 0, o.y ?? 0, o.z ?? 0), Q.setFromEuler(E.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)), ONE)); (o.glow ? this.lit : this.solid).push(geo); return this;
  }
  box(color: number, w: number, h: number, d: number, o: At = {}) { return this.add(chamfer(w, h, d, o.r ?? 0.03, this.seg), color, o); }
  cyl(color: number, r0: number, r1: number, h: number, o: At = {}, n = 14) { return this.add(new THREE.CylinderGeometry(r0, r1, h, Math.max(n, 20)), color, o); }
  ball(color: number, r: number, o: At = {}, sx = 1, sy = 1, sz = 1) { return this.add(new THREE.SphereGeometry(r, 14, 10).scale(sx, sy, sz), color, o); }
  cap(color: number, r: number, l: number, o: At = {}) { return this.add(new THREE.CapsuleGeometry(r, l, 4, 10), color, o); }
  geo() { return { solid: this.solid.length ? mergeGeometries(this.solid) : null, glow: this.lit.length ? mergeGeometries(this.lit) : null }; }
}
export type Built = ReturnType<Kit['geo']>;

const detail = { c: { value: null as THREE.Texture | null }, n: { value: null as THREE.Texture | null }, d: { value: null as THREE.Texture | null } };
export function setDetail(a: Assets) { detail.c.value = a.tex.sheet.c; detail.n.value = a.tex.plaster.n; detail.d.value = a.tex.sand.c; }
/** 硬表面材质：按物体自身坐标做三向投影，带漆面掉漆、划痕和油污。density 是每米的贴图重复数 */
export function hardSurface(density: number, probe: Probe = FREE, rough = 0.5, metal = 0.35) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal }); m.customProgramCacheKey = () => `hard-${density}-${probe === FREE}`;
  m.onBeforeCompile = s => { applyGI(s, probe); Object.assign(s.uniforms, { hN: detail.n, hD: detail.d }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO,vON;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO=position; vON=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vO,vON; uniform sampler2D hN,hD; float hR,hM; vec3 hT;').replace('#include <color_fragment>', `#include <color_fragment>
      vec3 b=pow(abs(normalize(vON)),vec3(5.)); b/=b.x+b.y+b.z; vec3 o=vO*${density.toFixed(2)}; float a=(texture2D(hD,o.zy).g*b.x+texture2D(hD,o.xz).g*b.y+texture2D(hD,o.xy).g*b.z)*2.2, g=(texture2D(hD,o.zy*.27+.3).g*b.x+texture2D(hD,o.xz*.27+.3).g*b.y+texture2D(hD,o.xy*.27+.3).g*b.z)*2.2, sc=(texture2D(hD,o.zy*vec2(.35,4.5)).g*b.x+texture2D(hD,o.xz*vec2(4.5,.35)).g*b.y+texture2D(hD,o.xy*vec2(.35,4.5)).g*b.z)*2.2;
      float chip=smoothstep(1.22,1.34,a*.55+g*.6), line=smoothstep(1.28,1.42,sc)*.6; diffuseColor.rgb*=mix(.62,1.08,clamp(g*.6,0.,1.)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.33,.32,.31),chip*.8); diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*1.35+.02,line); hR=(a-1.)*.16-(g-1.)*.1+chip*-.08; hM=chip*.6;
      vec3 n1=texture2D(hN,o.zy).xyz*2.-1.,n2=texture2D(hN,o.xz).xyz*2.-1.,n3=texture2D(hN,o.xy).xyz*2.-1.; hT=vec3(0.,n1.y,n1.x)*b.x+vec3(n2.x,0.,n2.y)*b.y+vec3(n3.xy,0.)*b.z;`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+hR,.16,1.);').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=clamp(metalnessFactor+hM,0.,1.);').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=normalize(normal+hT.x*.3*dFdx(vViewPosition)/max(length(dFdx(vViewPosition)),1e-5)+hT.y*.3*dFdy(vViewPosition)/max(length(dFdy(vViewPosition)),1e-5));'); };
  return m;
}
/** 玩具感来自过亮过艳的纯色，统一压到真实涂料的范围 */
export function tone(hex: number) { const c = new THREE.Color(hex), h = { h: 0, s: 0, l: 0 }; c.getHSL(h, THREE.SRGBColorSpace); return c.setHSL(h.h, h.s * 0.62, 0.1 + h.l * 0.56, THREE.SRGBColorSpace); }
export const SOLID = hardSurface(1.6);
export const GLOW = new THREE.MeshBasicMaterial({ vertexColors: true });
export function mesh(b: Built, solid: THREE.Material = SOLID, glow: THREE.Material = GLOW) { const g = new THREE.Group(); if (b.solid) g.add(new THREE.Mesh(b.solid, solid)); if (b.glow) g.add(new THREE.Mesh(b.glow, glow)); return g; }
