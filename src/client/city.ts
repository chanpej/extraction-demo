import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF, type Part, type World } from '../sim/world';
import type { Assets, SurfaceId } from './assets';
import { applyGI } from './gi';
import { GLOW, flat, paint } from './kit';
import { halfAttr } from './lod';
import { realTint } from './palette';

type Kind = SurfaceId | 'glow' | 'pane' | 'rose' | 'clock' | 'lancet';
const PICT: Partial<Record<Kind, true>> = { rose: true, clock: true, lancet: true };
/** 贴图阵列的层序；scale 是一张贴图覆盖的米数，wet 是淋湿程度，metal 大于 0 按金属处理 */
const LAYERS: { id: SurfaceId; scale: number; wet: number; metal: number }[] = [{ id: 'castle', scale: 3.2, wet: 1, metal: 0 }, { id: 'brick', scale: 2.5, wet: 1, metal: 0 }, { id: 'stone', scale: 2.6, wet: 1, metal: 0 }, { id: 'plaster', scale: 3, wet: 1, metal: 0 }, { id: 'slate', scale: 2.4, wet: 0.3, metal: 0 }, { id: 'wood', scale: 2.2, wet: 0.35, metal: 0 }, { id: 'plank', scale: 2, wet: 1, metal: 0 }, { id: 'tile', scale: 2.6, wet: 0.35, metal: 0 }, { id: 'metal', scale: 2.4, wet: 1, metal: 0.75 }, { id: 'tread', scale: 1.6, wet: 1, metal: 0.7 }];
const LAYER = new Map<Kind, number>(LAYERS.map((l, i) => [l.id, i]));

/** 近处用带倒角的模型，远处换成最简单的方块，更远只留下撑得起轮廓的大件 */
const CELL = 30, NEAR = 13, MID = 62;
export interface Block { x0: number; z0: number; x1: number; z1: number; near: THREE.Mesh | null; mid: THREE.Mesh | null; far: THREE.Mesh | null }

/** 把 11 种表面材质合进两张贴图阵列，整座城共用一个材质，一块街区只需绘制一次 */
function textures(a: Assets, size: number, aniso: number) {
  const n = LAYERS.length, col = new Uint8Array(size * size * 4 * n), nrm = new Uint8Array(size * size * 4 * n), c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d', { willReadFrequently: true })!, read = (t: THREE.Texture) => { g.drawImage(t.image as CanvasImageSource, 0, 0, size, size); return g.getImageData(0, 0, size, size).data; };
  // 贴图按网页图片的方向上传（上下翻转），阵列要自己翻
  LAYERS.forEach((l, i) => { const t = a.tex[l.id], C = read(t.c), N = read(t.n), R = read(t.r), off = size * size * 4 * i, row = size * 4; for (let y = 0; y < size; y++) { const s = (size - 1 - y) * row, d = off + y * row; for (let x = 0; x < row; x += 4) { col[d + x] = C[s + x]; col[d + x + 1] = C[s + x + 1]; col[d + x + 2] = C[s + x + 2]; col[d + x + 3] = 255; nrm[d + x] = N[s + x]; nrm[d + x + 1] = N[s + x + 1]; nrm[d + x + 2] = R[s + x + 1]; nrm[d + x + 3] = R[s + x + 2]; } } });
  return [col, nrm].map((d, i) => { const t = new THREE.DataArrayTexture(d, size, size, n); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.colorSpace = i ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true; t.onUpdate = () => { t.image.data = null as never; }; return t; }); // 上传后就不再占内存
}
/** 扫描材质：上色、棱角磨损、墙根积灰、雨水流痕，朝上的面潮湿 */
function surface(a: Assets, size: number, aniso: number) {
  const [col, nrm] = textures(a, size, aniso), m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1 }); m.customProgramCacheKey = () => 'city'; const K = LAYERS.map(l => new THREE.Vector2(l.wet, l.metal));
  m.onBeforeCompile = s => {
    applyGI(s); Object.assign(s.uniforms, { dirt: { value: a.tex.sand.c }, tC: { value: col }, tN: { value: nrm }, kM: { value: K } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aC; attribute vec4 aL,aH; varying vec3 vL,vH,vW,vC; varying vec2 vT; flat varying int vK;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL=aL.xyz; vH=aH.xyz; vW=position; vC=aC.rgb*aC.rgb; vK=int(aC.a*255.+.5); vT=uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nprecision highp sampler2DArray; varying vec3 vL,vH,vW,vC; varying vec2 vT; flat varying int vK; uniform sampler2D dirt; uniform sampler2DArray tC,tN; uniform vec2 kM[10]; vec4 gN;')
      .replace('#include <map_fragment>', `
      vec3 uvw=vec3(vT,float(vK)); vec3 tx=texture(tC,uvw).rgb; gN=texture(tN,uvw); vec2 kk=kM[vK]; float steel=step(.1,kk.y); float big=texture2D(dirt,vW.xz*.05+vW.y*.031).g*2.2, fine=texture2D(dirt,vT*1.7).g*2.2; vec3 q=max(min(vL,vH),0.); float e=q.x+q.y+q.z-min(q.x,min(q.y,q.z))-max(q.x,max(q.y,q.z));
      vec3 c=tx*vC*2.0; float wear=1.-smoothstep(.004,.05,e-fine*.018); c=mix(c,mix(c*1.3+.02,c*1.6+.03,steel),wear*.7);
      c*=mix(.66,1.12,clamp(big*.55,0.,1.)); float up=abs(normalize(cross(dFdx(vW),dFdy(vW))).y), leak=smoothstep(.75,1.25,texture2D(dirt,vec2((vW.x+vW.z)*.55,vW.y*.018)).g*2.2)*(1.-up); c*=1.-leak*.42; float foot=smoothstep(1.1,.0,vW.y-fine*.3)*(1.-up); c=mix(c,vec3(.035,.045,.03)*(.6+fine*.5),foot*.6); float wet=clamp(up*.7+leak*.6+foot*.4,0.,1.)*kk.x; c*=1.-wet*.35; diffuseColor.rgb=c;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(gN.z*(1.-wet*.5)+(big-1.)*.12-steel*wear*.15,.16,1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=gN.w*kk.y;')
      .replace('#include <normal_fragment_maps>', `{ vec3 q0=dFdx(-vViewPosition),q1=dFdy(-vViewPosition); vec2 s0=dFdx(vT),s1=dFdy(vT); vec3 a1=cross(q1,normal),a0=cross(normal,q0),tT=a1*s0.x+a0*s1.x,tB=a1*s0.y+a0*s1.y; float dt=max(dot(tT,tT),dot(tB,tB)),sc=dt==0.?0.:inversesqrt(dt)*faceDirection; vec2 nn=gN.xy*2.-1.; float nz=sqrt(max(0.,1.-dot(nn,nn))); nn*=1.2; normal=normalize(tT*sc*nn.x+tB*sc*nn.y+normal*nz); }`);
  };
  return m;
}

const q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), mx = new THREE.Matrix4();
interface Piece { g: THREE.BufferGeometry; c: THREE.Color; layer: number }
/** 斜角方块：每面 4 个顶点、法线朝正外，棱和角只用三角形相连，靠法线插值显得圆润。24 个顶点、最多 44 个三角形 */
function bevel(w: number, h: number, d: number, r: number, grounded: boolean): THREE.BufferGeometry {
  const H = [w / 2, h / 2, d / 2], P: number[] = [], N: number[] = [], I: number[] = [], id = (axis: number, sign: number, u: number, v: number) => (axis * 2 + (sign > 0 ? 1 : 0)) * 4 + (u > 0 ? 1 : 0) + (v > 0 ? 2 : 0), at = (i: number) => new THREE.Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) for (const v of [-1, 1]) for (const u of [-1, 1]) { const p = [0, 0, 0], n = [0, 0, 0]; p[a] = s * H[a]; n[a] = s; p[(a + 1) % 3] = u * (H[(a + 1) % 3] - r); p[(a + 2) % 3] = v * (H[(a + 2) % 3] - r); P.push(...p); N.push(...n); }
  const tri = (a: number, b: number, c: number) => { const A = at(a), n = at(b).sub(A).cross(at(c).sub(A)), m = A.add(at(b)).add(at(c)); if (n.dot(m) < 0) I.push(a, c, b); else I.push(a, b, c); }, quad = (a: number, b: number, c: number, e: number) => { tri(a, b, c); tri(a, c, e); };
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) if (!(grounded && a === 1 && s < 0)) quad(id(a, s, -1, -1), id(a, s, 1, -1), id(a, s, 1, 1), id(a, s, -1, 1));
  for (let a = 0; a < 3; a++) { const b = (a + 1) % 3; for (const s of [-1, 1]) for (const t of [-1, 1]) if (!(grounded && ((a === 1 && s < 0) || (b === 1 && t < 0)))) quad(id(a, s, t, -1), id(a, s, t, 1), id(b, t, 1, s), id(b, t, -1, s)); } // a 面的 u 是 b 轴，b 面的 v 是 a 轴
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) if (!(grounded && y < 0)) tri(id(0, x, y, z), id(1, y, z, x), id(2, z, x, y));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(I); return g;
}
/** 一个构件的几何。fine 为真时带倒角和细分 */
function shape(p: Part, fine: boolean): THREE.BufferGeometry {
  const [w, h, d] = p.d; if (p.s === 'cyl') { if (!fine) return new THREE.CylinderGeometry(w, w, h, w > 2 ? 24 : w < 0.3 ? 6 : 12, 1); const b = Math.min(0.08, w * 0.2, h * 0.3), g = flat(new THREE.LatheGeometry([new THREE.Vector2(0, -h / 2), new THREE.Vector2(w, -h / 2), new THREE.Vector2(w, h / 2 - b), new THREE.Vector2(w - b, h / 2), new THREE.Vector2(0, h / 2)], w > 2 ? 48 : w < 0.3 ? 10 : 20)); g.computeVertexNormals(); if (w > 0.3) smoothCyl(g, h / 2 - b); return g; }
  if (p.s === 'hull') return hullShape(w, h, d); if (p.s === 'gable' || p.s === 'spire') return roofShape(p.s === 'gable', w, h, d); const plain = !fine || p.m === 'glow' || p.m === 'pane' || PICT[p.m as Kind] || Math.min(w, h, d) < 0.3; if (!plain) return bevel(w, h, d, Math.min(0.035, Math.min(w, h, d) * 0.35), p.p[1] - h / 2 < 0.04 && !p.q[0] && !p.q[2]);
  const g = new THREE.BoxGeometry(w, h, d); if (p.p[1] - h / 2 < 0.04 && !p.q[0] && !p.q[2]) { const I = Array.from(g.index!.array); I.splice(18, 6); g.setIndex(I); } return g; // 贴地的底面永远看不见
}
/** 压缩顶点：法线 4 字节、颜色 4 字节、到棱边的距离用半精度 */
function pack(list: Piece[]): THREE.BufferGeometry {
  let n = 0, t = 0; for (const { g } of list) { n += g.attributes.position.count; t += g.index ? g.index.count : g.attributes.position.count; }
  const P = new Float32Array(n * 3), N = new Int8Array(n * 4), T = new Float32Array(n * 2), C = new Uint8Array(n * 4), L = new Uint16Array(n * 4), H = new Uint16Array(n * 4), I = n < 65536 ? new Uint16Array(t) : new Uint32Array(t), half = THREE.DataUtils.toHalfFloat; let v = 0, k = 0;
  for (const { g, c, layer } of list) { const p = g.attributes.position, no = g.attributes.normal, u = g.attributes.uv, lo = g.attributes.lo, hi = g.attributes.hi, m = p.count; for (let i = 0; i < m; i++) { const j = v + i; P[j * 3] = p.getX(i); P[j * 3 + 1] = p.getY(i); P[j * 3 + 2] = p.getZ(i); N[j * 4] = Math.round(no.getX(i) * 127); N[j * 4 + 1] = Math.round(no.getY(i) * 127); N[j * 4 + 2] = Math.round(no.getZ(i) * 127); T[j * 2] = u.getX(i); T[j * 2 + 1] = u.getY(i); C[j * 4] = Math.round(Math.sqrt(Math.min(1, c.r)) * 255); C[j * 4 + 1] = Math.round(Math.sqrt(Math.min(1, c.g)) * 255); C[j * 4 + 2] = Math.round(Math.sqrt(Math.min(1, c.b)) * 255); C[j * 4 + 3] = layer; for (let a = 0; a < 3; a++) { L[j * 4 + a] = half(lo.getComponent(i, a)); H[j * 4 + a] = half(hi.getComponent(i, a)); } }
    if (g.index) for (let i = 0; i < g.index.count; i++) I[k++] = v + g.index.getX(i); else for (let i = 0; i < m; i++) I[k++] = v + i; v += m; }
  const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.BufferAttribute(P, 3)); r.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); r.setAttribute('uv', new THREE.BufferAttribute(T, 2)); r.setAttribute('aC', new THREE.BufferAttribute(C, 4, true)); r.setAttribute('aL', halfAttr(L, 4)); r.setAttribute('aH', halfAttr(H, 4)); r.setIndex(new THREE.BufferAttribute(I, 1)); r.computeBoundingSphere(); return r;
}
/** 贴图坐标、棱边距离，再搬到世界坐标 */
function dress(p: Part, g: THREE.BufferGeometry): Piece {
  const [w, h, d] = p.d, kind: Kind = p.m, layer = LAYER.get(kind)!, tilt = p.s === 'gable' || p.s === 'spire', P = g.attributes.position, No = g.attributes.normal, n = P.count, uv = new Float32Array(n * 2), lo = new Float32Array(n * 3), hi = new Float32Array(n * 3), s = 1 / LAYERS[layer].scale, off = (p.p[0] * 0.37 + p.p[2] * 0.21) % 1, near = !tilt && p.s === 'box';
  for (let i = 0; i < n; i++) {
    const nx = Math.abs(No.getX(i)), ny = Math.abs(No.getY(i)), nz = Math.abs(No.getZ(i)), x = P.getX(i), y = P.getY(i), z = P.getZ(i); let u = x, v = y; if (p.s === 'cyl' && ny < 0.7) { u = Math.atan2(z, x) * w; if (g.type === 'CylinderGeometry') u = g.attributes.uv.getX(i) * Math.PI * 2 * w; } else if (tilt) { if (nx > nz) { u = z; v = y / Math.max(0.3, Math.sqrt(1 - ny * ny)); } else { u = x; v = y / Math.max(0.3, Math.sqrt(1 - ny * ny)); } } else if (ny > nx && ny > nz) { u = x; v = z; } else if (nx > nz) u = z;
    if ((kind === 'plank' || kind === 'wood') && near && h > Math.max(w, d) * 1.5) [u, v] = [v, u]; uv[i * 2] = u * s + off; uv[i * 2 + 1] = v * s + off * 0.7; const H = near ? [w / 2, h / 2, d / 2] : [99, h / 2, 99], L = [x, y, z]; for (let a = 0; a < 3; a++) { lo[i * 3 + a] = H[a] - L[a]; hi[i * 3 + a] = H[a] + L[a]; }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('lo', new THREE.BufferAttribute(lo, 3)); g.setAttribute('hi', new THREE.BufferAttribute(hi, 3)); g.applyMatrix4(mx.compose(pos.set(...p.p), q.set(...p.q), one)); return { g, c: realTint(p.c, p.m), layer };
}

/** 整座城的静态建筑。size 是贴图阵列的边长 */
export function buildCity(world: World, assets: Assets, scene: THREE.Scene, size: number, aniso: number): Block[] {
  const mat = surface(assets, size, aniso), cells = new Map<string, Part[]>(), extra = new Map<string, THREE.BufferGeometry[]>(), big: Part[] = [];
  for (const p of world.parts) {
    const kind: Kind = p.m, [w, h, d] = p.d; if (LAYER.has(kind)) { if (Math.max(w, d) > 45) { big.push(p); continue; } const k = `${Math.floor((p.p[0] + HALF) / CELL)},${Math.floor((p.p[2] + HALF) / CELL)}`, l = cells.get(k); if (l) l.push(p); else cells.set(k, [p]); continue; }
    const g = flat(shape(p, false)), P = g.attributes.position, No = g.attributes.normal, n = P.count, uv = g.attributes.uv as THREE.BufferAttribute; if (PICT[kind]) for (let i = 0; i < n; i++) { const sx = w > d ? w : d, c = w > d ? P.getX(i) * Math.sign(No.getZ(i) || 1) : -P.getZ(i) * Math.sign(No.getX(i) || 1); uv.setXY(i, c / sx + 0.5, P.getY(i) / h + 0.5); } else g.deleteAttribute('uv');
    if (kind !== 'pane') paint(g, p.c, kind === 'glow' ? 0.95 : 1.25); g.applyMatrix4(mx.compose(pos.set(...p.p), q.set(...p.q), one)); const key = `${kind}|${Math.floor((p.p[0] + HALF) / 60)}|${Math.floor((p.p[2] + HALF) / 60)}`, l = extra.get(key) ?? []; l.push(g); extra.set(key, l);
  }
  for (const [key, list] of extra) { const kind = key.split('|')[0] as Kind, m = new THREE.Mesh(mergeGeometries(list), kind === 'glow' ? GLOW : PICT[kind] ? pict(kind as 'rose') : PANE); list.forEach(g => g.dispose()); m.receiveShadow = kind === 'pane'; still(m); scene.add(m); }
  const mesh = (parts: Part[], fine: boolean, cast: boolean) => { if (!parts.length) return null; const list = parts.map(p => dress(p, shape(p, fine))), m = new THREE.Mesh(pack(list), mat); list.forEach(x => x.g.dispose()); m.receiveShadow = true; m.castShadow = cast; still(m); scene.add(m); return m; }, blocks: Block[] = [];
  mesh(big, false, true); for (const parts of cells.values()) { const xs = parts.map(p => p.p[0]), zs = parts.map(p => p.p[2]); blocks.push({ x0: Math.min(...xs) - 2, x1: Math.max(...xs) + 2, z0: Math.min(...zs) - 2, z1: Math.max(...zs) + 2, near: mesh(parts, true, false), mid: mesh(parts, false, true), far: mesh(parts.filter(p => Math.max(...p.d) > 1.5 && (p.s !== 'box' || Math.min(p.d[0], p.d[2]) > 0.24)), false, false) }); }
  return blocks;
}
export function pickLevels(blocks: Block[], x: number, z: number) { for (const b of blocks) { const d = Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.z0 - z, 0, z - b.z1)), k = d < NEAR ? 0 : d < MID ? 1 : 2; if (b.near) b.near.visible = k === 0; if (b.mid) b.mid.visible = k === 1; if (b.far) b.far.visible = k === 2; } }
/** 静止物体不必每帧重算矩阵 */
export function still(o: THREE.Object3D) { o.updateMatrix(); o.updateMatrixWorld(true); o.matrixAutoUpdate = false; o.matrixWorldAutoUpdate = false; }
const PANE = new THREE.MeshStandardMaterial({ color: 0x0c1216, roughness: 0.12, metalness: 0.1 }), arts = new Map<string, THREE.Material>();
PANE.defines = { ...PANE.defines, SKY_K: '2.2' };
function pict(k: 'rose' | 'clock' | 'lancet') { let m = arts.get(k); if (!m) arts.set(k, (m = new THREE.MeshBasicMaterial({ map: glassArt(k), vertexColors: true, alphaTest: 0.4 }))); return m; }
/** 木船：两头收窄上翘，船底内收 */
function hullShape(w: number, h: number, d: number) { const g = new THREE.BoxGeometry(w, h, d, 6, 6, 22), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const k = P.getZ(i) / (d / 2), y = Math.max(0, P.getY(i) / h + 0.5), end = Math.abs(k) ** (k < 0 ? 2.1 : 3.4), wide = (1 - end * (k < 0 ? 0.97 : 0.45)) * (0.5 + 0.5 * Math.sqrt(y)); P.setX(i, P.getX(i) * wide); P.setY(i, P.getY(i) + (Math.abs(k) ** 2.4) * h * 0.34 * y - (Math.abs(P.getX(i)) < w * 0.42 * wide && y > 0.98 ? 0.35 : 0)); P.setZ(i, P.getZ(i) * (0.86 + 0.14 * y)); } g.computeVertexNormals(); return flat(g); }
/** 彩绘玻璃与钟面：用画布画出来 */
function glassArt(kind: 'rose' | 'clock' | 'lancet') {
  const W = 512, H = kind === 'lancet' ? 1024 : 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!, rnd = seeded(kind === 'rose' ? 5 : 9), C = 256; g.clearRect(0, 0, W, H); g.save(); g.beginPath(); if (kind === 'lancet') { g.moveTo(40, H); g.lineTo(40, 300); g.quadraticCurveTo(50, 90, C, 10); g.quadraticCurveTo(W - 50, 90, W - 40, 300); g.lineTo(W - 40, H); } else g.arc(C, C, 250, 0, 7); g.closePath(); g.fillStyle = '#0a0806'; g.fill(); g.clip();
  const hue = kind === 'rose' ? [265, 215, 350, 42] : [215, 260, 175, 30], shard = (p: number[][], h: number, l: number) => { g.fillStyle = `hsl(${h + rnd() * 18},${62 + rnd() * 20}%,${l + rnd() * 16}%)`; g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.lineWidth = 5; g.strokeStyle = '#080605'; g.stroke(); };
  if (kind === 'clock') { const f = g.createRadialGradient(C, C, 20, C, C, 250); f.addColorStop(0, '#fff2d0'); f.addColorStop(1, '#c89a58'); g.fillStyle = f; g.fillRect(0, 0, W, H); g.strokeStyle = '#1a120a'; g.lineWidth = 16; g.beginPath(); g.arc(C, C, 242, 0, 7); g.stroke(); g.lineWidth = 4; g.beginPath(); g.arc(C, C, 172, 0, 7); g.stroke(); g.fillStyle = '#1a120a'; g.font = '700 50px Georgia,serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((t, i) => { g.save(); g.translate(C, C); g.rotate((i / 12) * Math.PI * 2); g.fillText(t, 0, -206); g.restore(); }); for (const [a, l, w] of [[1.86, 120, 15], [3.45, 185, 9]]) { g.save(); g.translate(C, C); g.rotate(a); g.beginPath(); g.moveTo(-w, 26); g.lineTo(-w * 0.5, -l * 0.8); g.lineTo(0, -l); g.lineTo(w * 0.5, -l * 0.8); g.lineTo(w, 26); g.fill(); g.restore(); } g.beginPath(); g.arc(C, C, 17, 0, 7); g.fill(); }
  else if (kind === 'rose') { for (const [r0, r1, n, o] of [[165, 246, 24, 0], [92, 162, 12, 0.13], [40, 90, 12, 0]]) for (let i = 0; i < n; i++) { const a = (i / n) * 6.283 + o, b = ((i + 1) / n) * 6.283 + o, m = (a + b) / 2, q = (r: number, t: number) => [C + Math.cos(t) * r, C + Math.sin(t) * r]; shard([q(r0, a), q(r1, a), q(r1 * 1.03, m), q(r1, b), q(r0, b)], hue[(i + (r0 > 100 ? 0 : 1)) % (r0 > 160 ? 2 : 4)], 34); } g.fillStyle = '#ffdf90'; g.beginPath(); g.ellipse(C, C, 36, 22, 0, 0, 7); g.fill(); g.fillStyle = '#100804'; g.beginPath(); g.ellipse(C, C, 8, 21, 0, 0, 7); g.fill(); g.strokeStyle = '#080605'; g.lineWidth = 9; for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; g.beginPath(); g.moveTo(C + Math.cos(a) * 40, C + Math.sin(a) * 40); g.lineTo(C + Math.cos(a) * 250, C + Math.sin(a) * 250); g.stroke(); } }
  else { for (let y = 0; y < 13; y++) for (let x = 0; x < 5; x++) { const X = 40 + x * 88, Y = y * 80, j = (k: number) => Math.sin(k * 12.9) * 16; shard([[X + j(x + y * 5), Y + j(y)], [X + 88 + j(x + 1 + y * 5), Y + j(y)], [X + 88 + j(x + 1 + (y + 1) * 5), Y + 80 + j(y + 1)], [X + j(x + (y + 1) * 5), Y + 80 + j(y + 1)]], hue[(x * 3 + y) % 4], 24); } g.fillStyle = '#d8c8a0'; g.beginPath(); g.moveTo(C - 70, 900); g.quadraticCurveTo(C - 90, 480, C, 420); g.quadraticCurveTo(C + 90, 480, C + 70, 900); g.fill(); g.fillStyle = '#3a4a48'; g.beginPath(); g.arc(C, 400, 48, 0, 7); g.fill(); g.lineWidth = 11; g.strokeStyle = '#3a4a48'; for (let i = -3; i <= 3; i++) { g.beginPath(); g.moveTo(C + i * 11, 430); g.quadraticCurveTo(C + i * 34, 520, C + i * 20, 590); g.stroke(); } g.strokeStyle = '#ffe0a0'; g.lineWidth = 7; g.beginPath(); g.arc(C, 392, 74, 0, 7); g.stroke(); }
  g.restore(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
/** 双坡屋顶（脊沿 z）或四面尖顶 */
export function roofShape(gable: boolean, w: number, h: number, d: number) {
  const a = w / 2, b = h / 2, e = d / 2, v: number[][] = gable ? [[-a, -b, e], [-a, -b, -e], [0, b, -e], [-a, -b, e], [0, b, -e], [0, b, e], [a, -b, -e], [a, -b, e], [0, b, e], [a, -b, -e], [0, b, e], [0, b, -e], [-a, -b, e], [0, b, e], [a, -b, e], [a, -b, -e], [0, b, -e], [-a, -b, -e], [-a, -b, -e], [-a, -b, e], [a, -b, e], [-a, -b, -e], [a, -b, e], [a, -b, -e]] : [[-a, -b, e], [a, -b, e], [0, b, 0], [a, -b, e], [a, -b, -e], [0, b, 0], [a, -b, -e], [-a, -b, -e], [0, b, 0], [-a, -b, -e], [-a, -b, e], [0, b, 0]];
  const g = new THREE.BufferGeometry(); if (gable) for (const i of [12, 15]) [v[i + 1], v[i + 2]] = [v[i + 2], v[i + 1]]; g.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(v.length * 2).fill(0), 2)); g.computeVertexNormals(); return g;
}
export function seeded(s: number) { return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
function smoothCyl(g: THREE.BufferGeometry, top: number) { const P = g.attributes.position, No = g.attributes.normal; for (let i = 0; i < P.count; i++) if (Math.abs(No.getY(i)) < 0.3 && P.getY(i) <= top + 0.001) { const l = Math.hypot(P.getX(i), P.getZ(i)); if (l > 0) No.setXYZ(i, P.getX(i) / l, 0, P.getZ(i) / l); } }
