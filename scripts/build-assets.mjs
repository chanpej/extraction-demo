/** 把 assets-src 里的原始素材压缩成游戏用的 public/assets。用法：node scripts/build-assets.mjs */
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, join, meshopt, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { copyFileSync, mkdirSync, rmSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const SRC = 'assets-src/polyhaven', OUT = 'public/assets'; for (const d of ['tex', 'models']) rmSync(`${OUT}/${d}`, { recursive: true, force: true }); for (const d of ['tex', 'models', 'sky']) mkdirSync(`${OUT}/${d}`, { recursive: true });
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** 反照率归一化到平均亮度 0.45，alpha 通道标记“可上色的漆面”，锈迹和污渍保留原色 */
async function texture(name, src, size, paint) {
  const { data, info } = await sharp(`${SRC}/textures/${src}/Diffuse.jpg`).resize(size, size).raw().toBuffer({ resolveWithObject: true }), n = info.width * info.height, out = Buffer.alloc(n * 4), mask = new Float32Array(n); let sum = 0, w = 0;
  for (let i = 0; i < n; i++) { const [r, g, b] = [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]].map(v => v / 255); mask[i] = paint(r, g, b); sum += (r * 0.3 + g * 0.6 + b * 0.1) * mask[i]; w += mask[i]; }
  const k = 0.45 / (sum / Math.max(w, 1));
  for (let i = 0; i < n; i++) { const c = [0, 1, 2].map(j => data[i * 3 + j] / 255), l = c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1, m = mask[i]; for (let j = 0; j < 3; j++) out[i * 4 + j] = Math.min(255, Math.max(0, ((l * 0.75 + c[j] * 0.25) * k * m + c[j] * (1 - m)) * 255)); out[i * 4 + 3] = Math.max(2, m * 255); }
  await Promise.all([sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).webp({ quality: 84, alphaQuality: 80, exact: true }).toFile(`${OUT}/tex/${name}_c.webp`), sharp(`${SRC}/textures/${src}/nor_gl.jpg`).resize(size, size).webp({ quality: 88 }).toFile(`${OUT}/tex/${name}_n.webp`), sharp(`${SRC}/textures/${src}/arm.jpg`).resize(size / 2, size / 2).webp({ quality: 82 }).toFile(`${OUT}/tex/${name}_r.webp`)]);
}
const all = () => 1, rust = (r, g, b) => 1 - smooth(0.05, 0.22, r - b - 0.03) * 0.92;
await Promise.all([
  texture('castle', 'castle_brick_07', 2048, all), texture('brick', 'medieval_red_brick', 2048, all), texture('stone', 'stone_brick_wall_001', 1024, all), texture('cobble', 'cobblestone_floor_04', 2048, all), texture('slate', 'roof_slates_03', 1024, all),
  texture('wood', 'wood_floor_worn', 1024, all), texture('plank', 'weathered_brown_planks', 1024, all), texture('tile', 'stone_tiles_02', 1024, all), texture('plaster', 'white_plaster_02', 1024, all), texture('metal', 'rusty_metal_02', 1024, rust), texture('tread', 'metal_plate', 1024, all), texture('sand', 'sand_01', 1024, all),
]);

await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
/** [最大面数, 贴图边长, 只保留匹配的节点] */
const RULES = {
  ornate_war_hammer: [5200, 1024], antique_estoc: [8000, 1024],
  treasure_chest: [3200, 1024], Lantern_01: [5000, 1024], lantern_chandelier_01: [2000, 512], Chandelier_01: [4000, 512], GothicCabinet_01: [2600, 1024], GothicCommode_01: [1600, 1024], GothicBed_01: [3000, 1024], vintage_grandfather_clock_01: [2600, 1024], marble_bust_01: [2400, 512], horse_statue_01: [1800, 512], brass_candleholders: [3000, 512], brass_goblets: [1200, 512], wine_barrel_01: [1800, 1024], fancy_picture_frame_01: [900, 512], ornate_mirror_01: [1800, 512], ArmChair_01: [2200, 1024],
  Barrel_01: [1300, 1024], wooden_crate_02: [1500, 1024], old_military_crate: [2500, 1024, /_a$/], street_lamp_01: [2200, 1024], modular_industrial_pipes_01: [3500, 1024], grass_medium_01: [25000, 1024],
};
const report = [];
for (const [m, [faces, tex, keep]] of Object.entries(RULES)) {
  const doc = await io.read(`${SRC}/models/${m}/${m}.gltf`), root = doc.getRoot(); if (keep) for (const n of root.listNodes()) if (n.getMesh() && !keep.test(n.getName())) n.setMesh(null);
  let tri = 0; for (const x of root.listMeshes()) for (const p of x.listPrimitives()) if (x.listParents().some(q => q.propertyType === 'Node')) tri += (p.getIndices() ?? p.getAttribute('POSITION')).getCount() / 3;
  const parts = /grass|Lantern_01/.test(m); await doc.transform(prune(), dedup(), ...(parts ? [] : [flatten(), join({ keepNamed: false })]), weld(), ...(tri > faces ? [simplify({ simplifier: MeshoptSimplifier, ratio: faces / tri, error: 0.02 })] : []), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [tex, tex], quality: 84 }), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(`${OUT}/models/${m}.glb`, doc);
  if (!parts && /street_lamp|crate_02|wine_barrel|Barrel_01|barrels_01/.test(m)) { // 远景用的极简模型：不带贴图，运行时沿用近景材质
    const far = await io.read(`${SRC}/models/${m}/${m}.gltf`), fr = far.getRoot(); if (keep) for (const n of fr.listNodes()) if (n.getMesh() && !keep.test(n.getName())) n.setMesh(null); const thin = m === 'street_lamp_01', goal = thin ? 1000 : Math.min(260, faces / 4); await far.transform(prune(), dedup(), flatten(), join({ keepNamed: false }), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: goal / tri, error: thin ? 0.004 : 0.12 })); for (const t of fr.listTextures()) t.dispose(); await far.transform(prune({ keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium' })); await io.write(`${OUT}/models/${m}_far.glb`, far);
  } const b = getBounds(root.listScenes()[0]); report.push([m, (statSync(`${OUT}/models/${m}.glb`).size / 1e3).toFixed(0) + 'KB', b.min.map(v => v.toFixed(2)).join(','), b.max.map(v => v.toFixed(2)).join(',')].join(' '));
}
{ const doc = await io.read('assets-src/characters/Soldier.glb'); await doc.transform(dedup(), prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 88 }), meshopt({ encoder: MeshoptEncoder, level: 'medium' })); await io.write(`${OUT}/models/soldier.glb`, doc); }
copyFileSync(`${SRC}/hdri/dikhololo_night.hdr`, `${OUT}/sky/sky.hdr`);
for (const m of Object.keys(RULES)) for (const s of ['', '_far']) try { const d = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(`${OUT}/models/${m}${s}.glb`); report.push(`${m}${s} ${d.getRoot().listMeshes().reduce((a, x) => a + x.listPrimitives().reduce((b, p) => b + p.getIndices().getCount() / 3, 0), 0)} 面`); } catch { /* 没有远景版本 */ }
console.log(report.filter(r => r.endsWith('面')).join('\n')); let total = 0; for (const d of ['tex', 'models', 'sky']) { const s = readdirSync(`${OUT}/${d}`).reduce((a, f) => a + statSync(`${OUT}/${d}/${f}`).size, 0); total += s; console.log(d, (s / 1e6).toFixed(1) + 'MB'); } console.log('合计', (total / 1e6).toFixed(1) + 'MB'); void writeFileSync;
