/** 地图掩体统计：npm run cover。量室外视线长度、离最近掩体的距离，改地图后用来核对 */
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { World } from '../src/sim/world';
await RAPIER.init(); const w = new World(), V = THREE.Vector3, up = new V(0, 1, 0), med = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
const zones: [string, (x: number, z: number) => boolean][] = [['全部室外', () => true], ['街道', (x, z) => w.offRoad(x, z) < 0 && z < 78], ['码头大街', (_, z) => z > 78 && z < 94], ['栈桥', (_, z) => z >= 94], ['广场', (x, z) => Math.hypot(x + 20, z - 20) < 17], ['公园', (x, z) => Math.hypot(x + 100, z + 20) < 17], ['墓园', (x, z) => Math.hypot(x + 100, z + 100) < 17]];
for (const [name, inside] of zones) {
  const see: number[] = [], near: number[] = [], crouch: number[] = []; let n = 0, bare = 0;
  for (let x = -115; x < 116; x += 2.5) for (let z = -115; z < 117; z += 2.5) {
    if (!w.nav.isFree(x, z) || !inside(x, z) || w.ray(new V(x, 1, z), up, 40)) continue; n++; let best = 40, low = 40, sum = 0; const dirs = 24;
    for (let i = 0; i < dirs; i++) { const a = (i / dirs) * 6.2832, d = new V(Math.cos(a), 0, Math.sin(a)), h = w.ray(new V(x, 1.6, z), d, 90)?.t ?? 90, l = w.ray(new V(x, 0.95, z), d, 40)?.t ?? 40; sum += h; best = Math.min(best, h); low = Math.min(low, l); } see.push(Math.max(...Array.from({ length: dirs }, (_, i) => { const a = (i / dirs) * 6.2832; return w.ray(new V(x, 1.6, z), new V(Math.cos(a), 0, Math.sin(a)), 90)?.t ?? 90; }))); near.push(low); crouch.push(sum / dirs); if (low > 4) bare++;
  }
  console.log(name.padEnd(6, '　'), `点 ${n}`, `平均视野 ${med(crouch).toFixed(1)}m`, `最远视线 ${med(see).toFixed(0)}m`, `最近掩体 ${med(near).toFixed(1)}m`, `4米内无掩体 ${Math.round((bare / Math.max(1, n)) * 100)}%`);
}
console.log('构件', w.parts.length, '道具', w.props.length);
