/** 人体骨架与走跑动画来自 Mixamo，授权不允许随仓库分发原始文件。缺少时从 three.js 官方仓库取得、校验并压缩。用法：node scripts/fetch-soldier.mjs [--force] */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const RAW = 'assets-src/characters/Soldier.glb', OUT = 'public/assets/models/soldier.glb', SHA = 'dfb230fc1f942f259dd00281a1186953ad602fc5d69067ce63e24b2aa439736b';
/** 环境变量 SOLDIER_URL 可以指定镜像；无论从哪里下载都要通过校验 */
const URLS = [process.env.SOLDIER_URL, 'https://raw.githubusercontent.com/mrdoob/three.js/r188/examples/models/gltf/Soldier.glb', 'https://threejs.org/examples/models/gltf/Soldier.glb'].filter(Boolean);
const good = b => createHash('sha256').update(b).digest('hex') === SHA;

if (existsSync(OUT) && !process.argv.includes('--force')) process.exit(0);
if (!existsSync(RAW) || !good(readFileSync(RAW))) {
  console.log('First run: downloading character animations (2.2 MB)...'); let data = null;
  for (const url of URLS) try { const r = await fetch(url, { signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); const b = Buffer.from(await r.arrayBuffer()); if (!good(b)) throw new Error('checksum mismatch'); data = b; break; } catch (e) { console.log(`  ${new URL(url).hostname} failed: ${e.cause?.code ?? e.message}`); }
  if (!data) { console.error(`\nCould not download the character animations. Open the link below in a browser, save the file as ${RAW}, then try again:\n${URLS.at(-1)}\n`); process.exit(1); }
  mkdirSync(dirname(RAW), { recursive: true }); writeFileSync(RAW, data);
}
const [{ NodeIO }, { ALL_EXTENSIONS }, { dedup, meshopt, prune, textureCompress }, { MeshoptEncoder }, { default: sharp }] = await Promise.all(['@gltf-transform/core', '@gltf-transform/extensions', '@gltf-transform/functions', 'meshoptimizer', 'sharp'].map(m => import(m)));
await MeshoptEncoder.ready; const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }), doc = await io.read(RAW);
await doc.transform(dedup(), prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 88 }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
mkdirSync(dirname(OUT), { recursive: true }); await io.write(OUT, doc); console.log('Character animations ready.');
