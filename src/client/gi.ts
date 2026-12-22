import * as THREE from 'three';
import { GI } from './palette';

/** 全局光照：所有标准材质都从烘焙好的三维光照体取环境光，动态角色走进屋里也会自然变暗 */
type Shader = THREE.WebGLProgramParametersWithUniforms;
const vol = { value: null as THREE.Data3DTexture | null }; let cpu: Uint8Array | null = null;
export interface Probe { value: THREE.Vector4 }
export const FREE: Probe = { value: new THREE.Vector4(0, 0, 0, 0) };

export function setupGI(data: Uint8Array) {
  cpu = data; const t = new THREE.Data3DTexture(data as Uint8Array<ArrayBuffer>, GI.w, GI.h, GI.w); t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; vol.value = t;
  THREE.MeshStandardMaterial.prototype.onBeforeCompile = function (s: Shader) { applyGI(s); };
}
/** probe.w 为 1 时整个物体使用同一个采样点（第一人称武器） */
export function applyGI(s: Shader, probe: Probe = FREE) {
  s.uniforms.giTex = vol; s.uniforms.giFix = probe;
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform highp sampler3D giTex; uniform vec4 giFix;').replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
    { vec3 gP = giFix.w > .5 ? giFix.xyz : cameraPosition - transpose(mat3(viewMatrix)) * vViewPosition; vec3 gN = transpose(mat3(viewMatrix)) * nonPerturbedNormal, gM = transpose(mat3(viewMatrix)) * normal;
      vec4 g = texture(giTex, (gP + gN * .62 + vec3(${GI.half}., 0., ${GI.half}.)) / vec3(${(GI.w * GI.cell).toFixed(1)}, ${(GI.h * GI.cell).toFixed(1)}, ${(GI.w * GI.cell).toFixed(1)})); vec3 gE = g.rgb * g.rgb * ${(GI.max * 1.45).toFixed(2)};
      irradiance = gE * (.8 + .3 * dot(gM, normalize(gN + vec3(0., .8, 0.))));
      #if defined( USE_ENVMAP ) && defined( STANDARD )
        float gV = smoothstep(.02, .55, g.a); radiance = radiance * gV + gE * .3 * (1. - gV * .7);
      #endif
    }`);
}
/** 在处理器端取某点的环境亮度，用于自动曝光 */
export function ambientAt(p: THREE.Vector3) {
  if (!cpu) return { e: 1, sky: 1 }; const c = (v: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor(v / GI.cell))), i = ((c(p.z + GI.half, GI.w) * GI.h + c(p.y, GI.h)) * GI.w + c(p.x + GI.half, GI.w)) * 4, f = (k: number) => (cpu![i + k] / 255) ** 2 * GI.max; return { e: f(0) * 0.25 + f(1) * 0.65 + f(2) * 0.1, sky: cpu[i + 3] / 255 };
}
