import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

const BASE = `${import.meta.env.BASE_URL}assets/`;
export const SURFACES = ['castle', 'brick', 'stone', 'cobble', 'slate', 'wood', 'plank', 'tile', 'plaster', 'metal', 'tread', 'sand'] as const;
export type SurfaceId = (typeof SURFACES)[number];
export interface Pbr { c: THREE.Texture; n: THREE.Texture; r: THREE.Texture }
const MODELS = ['antique_estoc', 'ornate_war_hammer', 'treasure_chest', 'Lantern_01', 'lantern_chandelier_01', 'Chandelier_01', 'GothicCabinet_01', 'GothicCommode_01', 'GothicBed_01', 'vintage_grandfather_clock_01', 'marble_bust_01', 'horse_statue_01', 'brass_candleholders', 'brass_goblets', 'wine_barrel_01', 'fancy_picture_frame_01', 'ornate_mirror_01', 'ArmChair_01', 'Barrel_01', 'wooden_crate_02', 'old_military_crate', 'street_lamp_01', 'modular_industrial_pipes_01', 'grass_medium_01', 'soldier'] as const;
export type ModelId = (typeof MODELS)[number];
/** 有远景简化版的模型 */
const FAR: ModelId[] = ['street_lamp_01', 'wooden_crate_02', 'wine_barrel_01', 'Barrel_01'];
export interface Assets { tex: Record<SurfaceId, Pbr>; models: Record<ModelId, GLTF>; far: Partial<Record<ModelId, GLTF>>; sky: THREE.DataTexture; gi: Uint8Array; bodies: ArrayBuffer }

/** 一次载入全部素材；progress 收到 0–1 */
export async function loadAssets(progress: (k: number) => void, aniso: number): Promise<Assets> {
  let done = 0; const total = SURFACES.length * 3 + MODELS.length + FAR.length + 3, tick = <T>(v: T) => { progress(++done / total); return v; }, tl = new THREE.TextureLoader(), gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const t = (n: string, srgb = false) => tl.loadAsync(`${BASE}tex/${n}.webp`).then(x => { x.wrapS = x.wrapT = THREE.RepeatWrapping; x.anisotropy = aniso; if (srgb) x.colorSpace = THREE.SRGBColorSpace; return tick(x); });
  const model = (m: string) => gl.loadAsync(`${BASE}models/${m}.glb`).then(g => { g.scene.updateMatrixWorld(true); g.scene.traverse(o => { if (o instanceof THREE.Mesh && !(o instanceof THREE.SkinnedMesh)) o.material = plainGlass(o.material as THREE.Material); }); return tick(g); }), [tex, models, far, sky, gi, bodies] = await Promise.all([
    Promise.all(SURFACES.map(async s => { const [c, n, r] = await Promise.all([t(`${s}_c`, true), t(`${s}_n`), t(`${s}_r`)]); return [s, { c, n, r }] as const; })),
    Promise.all(MODELS.map(async m => [m, await model(m)] as const)), Promise.all(FAR.map(async m => [m, await model(`${m}_far`)] as const)),
    new HDRLoader().setDataType(THREE.HalfFloatType).loadAsync(`${BASE}sky/sky.hdr`).then(tick), fetch(`${BASE}sky/gi.bin`).then(async r => { if (!r.ok) throw new Error('缺少光照数据'); return tick(new Uint8Array(await r.arrayBuffer())); }), fetch(`${BASE}bodies.bin`).then(async r => { if (!r.ok) throw new Error('缺少角色造型'); return tick(await r.arrayBuffer()); }),
  ]);
  return { tex: Object.fromEntries(tex) as Assets['tex'], models: Object.fromEntries(models) as Assets['models'], far: Object.fromEntries(far), sky, gi, bodies };
}

/** 透射玻璃会让引擎把整个场景重画一遍，换成普通半透明材质 */
function plainGlass(m: THREE.Material) { if (!(m instanceof THREE.MeshPhysicalMaterial)) return m; const n = new THREE.MeshStandardMaterial({ name: m.name, color: m.color, map: m.map, normalMap: m.normalMap, roughnessMap: m.roughnessMap, metalnessMap: m.metalnessMap, emissive: m.emissive, emissiveMap: m.emissiveMap, roughness: m.roughness, metalness: m.metalness, side: m.side, transparent: m.transparent || m.transmission > 0, opacity: m.transmission > 0 ? 0.35 : m.opacity }); if (n.transparent) n.depthWrite = false; return n; }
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
