/** 下载 Poly Haven（CC0）素材到 assets-src，逐个校验 MD5。用法：node scripts/fetch-assets.mjs */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
const ROOT = resolve('assets-src/polyhaven'), UA = { 'User-Agent': 'asset-fetch/1.0' };
const MODELS = [
  'ornate_war_hammer', 'antique_estoc',
  'treasure_chest', 'Lantern_01', 'lantern_chandelier_01', 'Chandelier_01', 'GothicCabinet_01', 'GothicCommode_01', 'GothicBed_01', 'vintage_grandfather_clock_01', 'marble_bust_01', 'horse_statue_01', 'brass_candleholders', 'brass_goblets', 'wine_barrel_01', 'fancy_picture_frame_01', 'ornate_mirror_01', 'ArmChair_01',
  'Barrel_01', 'wooden_crate_02', 'old_military_crate', 'street_lamp_01', 'modular_industrial_pipes_01', 'grass_medium_01',
];
const TEX = ['castle_brick_07', 'medieval_red_brick', 'stone_brick_wall_001', 'cobblestone_floor_04', 'roof_slates_03', 'wood_floor_worn', 'weathered_brown_planks', 'stone_tiles_02', 'white_plaster_02', 'rusty_metal_02', 'metal_plate', 'sand_01'], HDRI = 'dikhololo_night';
const info = id => fetch(`https://api.polyhaven.com/files/${id}`, { headers: UA }).then(r => r.json());
const jobs = [], add = (path, f) => { const p = resolve(ROOT, path); if (!p.startsWith(ROOT + sep)) throw new Error('非法路径 ' + path); if (new URL(f.url).hostname !== 'dl.polyhaven.org') throw new Error('非预期域名 ' + f.url); jobs.push({ p, ...f }); };
await Promise.all([
  ...MODELS.map(async m => { const g = (await info(m)).gltf['1k'].gltf; add(`models/${m}/${m}.gltf`, g); for (const [k, f] of Object.entries(g.include ?? {})) add(`models/${m}/${k}`, f); }),
  ...TEX.map(async t => { const f = await info(t); for (const k of ['Diffuse', 'nor_gl', 'arm']) if (f[k]?.['2k']?.jpg) add(`textures/${t}/${k}.jpg`, f[k]['2k'].jpg); else console.log('缺少', t, k); }),
  info(HDRI).then(f => add(`hdri/${HDRI}.hdr`, f.hdri['2k'].hdr)),
]);
let bytes = 0, bad = 0; const md5 = b => createHash('md5').update(b).digest('hex');
const work = async () => { for (let j; (j = jobs.pop()); ) { if (existsSync(j.p) && md5(readFileSync(j.p)) === j.md5) { bytes += j.size; continue; } const b = Buffer.from(await (await fetch(j.url, { headers: UA })).arrayBuffer()); if (md5(b) !== j.md5) { bad++; console.log('校验失败', j.url); continue; } mkdirSync(dirname(j.p), { recursive: true }); writeFileSync(j.p, b); bytes += b.length; } };
const n = jobs.length; await Promise.all(Array.from({ length: 6 }, work)); console.log(`${n} 个文件，${(bytes / 1e6).toFixed(1)} MB，校验失败 ${bad}`);
