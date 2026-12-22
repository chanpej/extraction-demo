import * as THREE from 'three';
import { applyGI } from './gi';

const time = { value: 0 };
/** 锥形触手：沿 +y 生长，长度 1，内侧带两排吸盘 */
function shape(rad = 12, seg = 34) {
  const P: number[] = [], C: number[] = [], I: number[] = []; for (let j = 0; j <= seg; j++) { const h = j / seg, r = (1 - h) ** 0.85 * 0.98 + 0.02; for (let i = 0; i <= rad; i++) { const a = (i / rad) * Math.PI * 2, sx = Math.sin(a), cz = Math.cos(a), under = Math.max(0, cz) ** 2, cup = under * Math.max(0, Math.sin(h * 90)) * Math.abs(Math.sin(a * 2 + 0.6)) * 0.22; P.push(sx * r * (1 + cup), h, cz * r * (1 + cup) * 0.9); const k = under * 0.8; C.push(0.05 + k * 0.32 + cup * 0.6, 0.085 + k * 0.2, 0.09 + k * 0.2); } }
  for (let j = 0; j < seg; j++) for (let i = 0; i < rad; i++) { const a = j * (rad + 1) + i, b = a + rad + 1; I.push(a, b, a + 1, b, b + 1, a + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
}
const GEO = shape();
export const tickTentacles = (t: number) => { time.value = t; };
export interface Limb { x: number; y: number; z: number; ry: number; len: number; r: number; phase: number; lean: number }
/** 一丛触手：实例化绘制；grow 0–1 控制钻出地面的程度 */
export class Tentacles {
  readonly mesh: THREE.InstancedMesh; private grow = { value: 0 }; private curl = { value: 1 };
  constructor(limbs: Limb[], tint = 0xffffff, speed = 1, glow = 0) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, color: tint, roughness: 0.22, metalness: 0 }), g = GEO.clone(), n = limbs.length, A = new Float32Array(n * 4); limbs.forEach((l, i) => A.set([l.phase, l.len, l.r, l.lean], i * 4)); g.setAttribute('tA', new THREE.InstancedBufferAttribute(A, 4)); m.customProgramCacheKey = () => `tent-${speed}-${glow}`;
    m.onBeforeCompile = s => { applyGI(s); Object.assign(s.uniforms, { tT: time, tG: this.grow, tC: this.curl }); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 tA; uniform float tT,tG,tC; vec3 tc(float h){ float t=tT*${speed.toFixed(2)}+tA.x, k=h*h; return vec3(sin(h*3.4+t*1.1)*k*.42+sin(h*7.-t*1.7)*k*.1, h*(1.-.16*tC*k), (cos(h*2.8+t*.8)*.28+tA.w*tC)*k)*tA.y*tG; }`).replace('#include <beginnormal_vertex>', `float tH=position.y; vec3 tP=tc(tH), tD=normalize(tc(min(1.,tH+.03))-tc(max(0.,tH-.03))+vec3(0.,1e-4,0.)), tX=normalize(cross(tD,vec3(0.,0.,1.))), tZ=cross(tX,tD); vec3 objectNormal=normalize(tX*normal.x+tZ*normal.z+tD*normal.y*.2);`).replace('#include <begin_vertex>', 'vec3 transformed=tP+(tX*position.x+tZ*position.z)*tA.z*mix(.4,1.,tG);');
      if (glow) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(.35,.12,.8)*${glow.toFixed(2)}*pow(1.-abs(dot(normal,normalize(vViewPosition))),2.5);`); };
    this.mesh = new THREE.InstancedMesh(g, m, n); this.mesh.frustumCulled = false; const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1); limbs.forEach((l, i) => this.mesh.setMatrixAt(i, M.compose(new THREE.Vector3(l.x, l.y, l.z), Q.setFromAxisAngle(U, l.ry), ONE)));
  }
  set(grow: number, curl = 1) { this.grow.value = Math.max(0.001, grow); this.curl.value = curl; }
  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); }
}
/** 环形排列的一丛触手 */
export function ring(n: number, radius: number, len: number, r: number, inward = 0.4): Limb[] { return Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2 + Math.random() * 0.5, d = radius * (0.25 + Math.random() * 0.75); return { x: Math.sin(a) * d, y: -0.15, z: Math.cos(a) * d, ry: a + Math.PI, len: len * (0.6 + Math.random() * 0.5), r: r * (0.7 + Math.random() * 0.5), phase: Math.random() * 20, lean: inward }; }); }
