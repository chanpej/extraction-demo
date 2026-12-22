import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Assets } from './assets';
import { FREE, applyGI, type Probe } from './gi';

export const flat = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
export function paint(g: THREE.BufferGeometry, color: number, k = 1) {
  const c = new THREE.Color(color).multiplyScalar(k), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
/** 倒角方块；太薄的面退化成普通方块 */
export function chamfer(w: number, h: number, d: number, r = 0.04, seg = 1): THREE.BufferGeometry {
  const m = Math.min(w, h, d); if (m < 0.05) return flat(new THREE.BoxGeometry(w, h, d)); return flat(new RoundedBoxGeometry(w, h, d, seg, Math.min(r, m * 0.35)));
}

const detail = { n: { value: null as THREE.Texture | null }, d: { value: null as THREE.Texture | null } };
export function setDetail(a: Assets) { detail.n.value = a.tex.plaster.n; detail.d.value = a.tex.sand.c; }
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
export const GLOW = new THREE.MeshBasicMaterial({ vertexColors: true });
