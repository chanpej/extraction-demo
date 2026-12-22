/** 把程序雕刻的角色造型提前算好存盘：npm run bodies。改动 looks.ts / sculpt.ts / lod.ts 后要重新运行 */
import { readFileSync, writeFileSync } from 'node:fs';
import { lodReady } from '../src/client/lod';
import { fingerprint, packBodies } from '../src/client/pack';
import { boneNames, carve } from '../src/client/people';
await lodReady(); const t = performance.now(), bones = boneNames(), shapes = carve(bones), hash = fingerprint(['looks', 'sculpt', 'lod'].map(f => readFileSync(`src/client/${f}.ts`, 'utf8'))), out = packBodies(hash, bones, shapes); writeFileSync('public/assets/bodies.bin', out);
console.log(`角色造型 ${(out.length / 1e6).toFixed(1)} MB，用时 ${((performance.now() - t) / 1000).toFixed(1)} 秒`); for (const [id, l] of Object.entries(shapes)) console.log(id, l.map(g => `${Math.round(g.index!.count / 3)} 面`).join(' / '));
