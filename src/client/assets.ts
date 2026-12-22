import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

const BASE = `${import.meta.env.BASE_URL}assets/`;
export const SURFACES = ['concrete', 'plaster', 'container', 'metal', 'sheet', 'tread', 'floor', 'asphalt', 'apron', 'sand'] as const;
export type SurfaceId = (typeof SURFACES)[number];
export interface Pbr { c: THREE.Texture; n: THREE.Texture; r: THREE.Texture }
const MODELS = ['concrete_road_barrier_02', 'Barrel_01', 'barrel_03', 'wooden_crate_02', 'old_military_crate', 'ammo_box', 'exterior_aircon_unit', 'steel_frame_shelves_01', 'street_lamp_01', 'utility_box_02', 'power_box_01', 'metal_tool_chest', 'security_camera_01', 'service_pistol', 'grass_medium_01', 'modular_industrial_pipes_01', 'modular_airduct_rectangular_01', 'soldier'] as const;
export type ModelId = (typeof MODELS)[number];
/** 有远景简化版的模型 */
const FAR: ModelId[] = ['concrete_road_barrier_02', 'Barrel_01', 'barrel_03', 'wooden_crate_02', 'ammo_box', 'exterior_aircon_unit', 'steel_frame_shelves_01', 'street_lamp_01', 'utility_box_02'];
export interface Assets { tex: Record<SurfaceId, Pbr>; models: Record<ModelId, GLTF>; far: Partial<Record<ModelId, GLTF>>; sky: THREE.DataTexture; gi: Uint8Array }

/** 一次载入全部素材；progress 收到 0–1 */
export async function loadAssets(progress: (k: number) => void, aniso: number): Promise<Assets> {
  let done = 0; const total = SURFACES.length * 3 + MODELS.length + FAR.length + 2, tick = <T>(v: T) => { progress(++done / total); return v; }, tl = new THREE.TextureLoader(), gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const t = (n: string, srgb = false) => tl.loadAsync(`${BASE}tex/${n}.webp`).then(x => { x.wrapS = x.wrapT = THREE.RepeatWrapping; x.anisotropy = aniso; if (srgb) x.colorSpace = THREE.SRGBColorSpace; return tick(x); });
  const model = (m: string) => gl.loadAsync(`${BASE}models/${m}.glb`).then(g => { g.scene.updateMatrixWorld(true); return tick(g); }), [tex, models, far, sky, gi] = await Promise.all([
    Promise.all(SURFACES.map(async s => { const [c, n, r] = await Promise.all([t(`${s}_c`, true), t(`${s}_n`), t(`${s}_r`)]); return [s, { c, n, r }] as const; })),
    Promise.all(MODELS.map(async m => [m, await model(m)] as const)), Promise.all(FAR.map(async m => [m, await model(`${m}_far`)] as const)),
    new HDRLoader().setDataType(THREE.HalfFloatType).loadAsync(`${BASE}sky/sky.hdr`).then(tick), fetch(`${BASE}sky/gi.bin`).then(async r => { if (!r.ok) throw new Error('缺少光照数据'); return tick(new Uint8Array(await r.arrayBuffer())); }),
  ]);
  return { tex: Object.fromEntries(tex) as Assets['tex'], models: Object.fromEntries(models) as Assets['models'], far: Object.fromEntries(far), sky, gi };
}

/** 把模型里的网格烘到同一坐标系，返回可实例化的几何与材质；filter 按节点名筛选 */
export function flatten(g: GLTF, filter?: RegExp) {
  const out: { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial; name: string }[] = [], box = new THREE.Box3();
  g.scene.traverse(o => { if (!(o instanceof THREE.Mesh)) return; let n: THREE.Object3D | null = o, name = ''; while (n) { name += `/${n.name}`; n = n.parent; } if (filter && !filter.test(name)) return; const geo = plain(o.geometry).applyMatrix4(o.matrixWorld); geo.computeBoundingBox(); box.union(geo.boundingBox!); out.push({ geo, mat: o.material as THREE.MeshStandardMaterial, name }); });
  return { parts: out, box, size: box.getSize(new THREE.Vector3()), center: box.getCenter(new THREE.Vector3()) };
}
/** 压缩过的顶点属性是整数格式，变换前要还原成浮点 */
function plain(src: THREE.BufferGeometry) {
  const g = new THREE.BufferGeometry(); if (src.index) g.setIndex(src.index.clone()); for (const k of ['position', 'normal', 'uv']) { const a = src.attributes[k]; if (!a) continue; const s = a.itemSize, f = new Float32Array(a.count * s); for (let i = 0; i < a.count; i++) for (let j = 0; j < s; j++) f[i * s + j] = a.getComponent(i, j); g.setAttribute(k, new THREE.BufferAttribute(f, s)); } if (!g.attributes.normal) g.computeVertexNormals(); return g;
}
