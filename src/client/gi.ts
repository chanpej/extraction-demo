import * as THREE from 'three';
import { GI, MOON_DIR } from './palette';

/** 全局光照：所有标准材质都从烘焙好的三维光照体取环境光，动态角色走进屋里也会自然变暗 */
type Shader = THREE.WebGLProgramParametersWithUniforms;
const vol = { value: null as THREE.Data3DTexture | null }; let cpu: Uint8Array | null = null;
/** 夜空的反射用三个颜色近似：地平线、天顶、月晕。比逐像素查立方图便宜得多 */
export const SKY = { skA: { value: new THREE.Color(0.02, 0.026, 0.034) }, skB: { value: new THREE.Color(0.02, 0.026, 0.034) }, skG: { value: new THREE.Color(0, 0, 0) }, skD: { value: MOON_DIR } };
export interface Probe { value: THREE.Vector4 }
export const FREE: Probe = { value: new THREE.Vector4(0, 0, 0, 0) };

export function setupGI(data: Uint8Array) {
  cpu = data; const t = new THREE.Data3DTexture(data as Uint8Array<ArrayBuffer>, GI.w, GI.h, GI.w); t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; vol.value = t;
  THREE.MeshStandardMaterial.prototype.onBeforeCompile = function (s: Shader) { applyGI(s); };
}
/** 着色器里取光照体的函数：p 是世界坐标 */
export const GI_FN = `uniform highp sampler3D giTex; vec4 giAt(vec3 p){ vec4 g=texture(giTex,(p+vec3(${GI.half}.,0.,${GI.half}.))/vec3(${(GI.w * GI.cell).toFixed(1)},${(GI.h * GI.cell).toFixed(1)},${(GI.w * GI.cell).toFixed(1)})); return vec4(g.rgb*g.rgb*${GI.max.toFixed(2)},g.a); }`;
export const giUniform = vol;
/** probe.w 为 1 时整个物体使用同一个采样点（第一人称武器） */
export function applyGI(s: Shader, probe: Probe = FREE) {
  s.uniforms.giTex = vol; s.uniforms.giFix = probe; Object.assign(s.uniforms, SKY);
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${GI_FN}\nuniform vec4 giFix; uniform vec3 skA,skB,skG,skD;\n#ifndef SKY_K\n#define SKY_K 1.\n#endif`).replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
    { vec3 gP = giFix.w > .5 ? giFix.xyz : cameraPosition - transpose(mat3(viewMatrix)) * vViewPosition; vec3 gN = transpose(mat3(viewMatrix)) * nonPerturbedNormal, gM = transpose(mat3(viewMatrix)) * normal;
      vec4 g = giAt(gP + gN * .62); vec3 gE = g.rgb * 1.7; irradiance = gE * (.78 + .34 * dot(gM, normalize(gN + vec3(0., .6, 0.))));
      #if defined( STANDARD )
        // 沿反射方向在光照体里取样，让湿滑表面映出附近的灯火
        vec3 gR = reflect(-transpose(mat3(viewMatrix)) * geometryViewDir, gM); vec4 g1 = giAt(gP + gN * .4 + gR * 1.6), g2 = giAt(gP + gN * .4 + gR * 4.2); float gV = smoothstep(.02, .55, g.a);
        #ifndef USE_ENVMAP
          radiance = (mix(skA, skB, smoothstep(-.15, .75, gR.y)) + skG * pow(max(dot(gR, skD), 0.), mix(28., 2., material.roughness))) * SKY_K;
        #endif
        radiance = radiance * gV * .55 + mix(g1.rgb * .5 + g2.rgb * .5, gE * .45, clamp(material.roughness * 1.08, 0., 1.));
      #endif
    }`);
}
/** 在处理器端取某点的环境亮度，用于自动曝光 */
export function ambientAt(p: THREE.Vector3) {
  if (!cpu) return { e: 0.3, sky: 1 }; const c = (v: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor(v / GI.cell))), i = ((c(p.z + GI.half, GI.w) * GI.h + c(p.y, GI.h)) * GI.w + c(p.x + GI.half, GI.w)) * 4, f = (k: number) => (cpu![i + k] / 255) ** 2 * GI.max; return { e: f(0) * 0.25 + f(1) * 0.65 + f(2) * 0.1, sky: cpu[i + 3] / 255 };
}
