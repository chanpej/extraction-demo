import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF, QUAY, type World } from '../sim/world';
import { flatten, type Assets, type ModelId } from './assets';
import { buildCity, pickLevels, roofShape, seeded, still, type Block } from './city';
import { GI_FN, SKY, applyGI, giUniform, setupGI } from './gi';
import { Herd } from './herd';
import { GLOW, flat, paint } from './kit';
import { MOON_DIR, MOON_E } from './palette';
import { Tentacles, tickTentacles } from './tentacle';
import { dotTexture } from './textures';

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
type Shader = THREE.WebGLProgramParametersWithUniforms;
const PICT: Record<string, true> = { rose: true, clock: true, lancet: true };
const UP = new THREE.Vector3(0, 1, 0), BALL = new THREE.Sphere();

export class Stage {
  private maxTex: number; readonly scene = new THREE.Scene();
  /** 半透明特效单独一层：在雾气合成之后绘制，不会被雾吞掉 */
  readonly glow = new THREE.Scene(); readonly dot = dotTexture(); readonly map: HTMLCanvasElement;
  /** 固定数量的动态灯：灯的数量一变，所有材质都要重新编译，会卡顿 */
  readonly torch = new THREE.PointLight(0xffb878, 0, 15, 1.5); private aux = [0, 1].map(() => new THREE.PointLight(0xffffff, 0, 12, 1.4)); private asks: { p: THREE.Vector3; c: number; i: number; d: number }[] = [];
  /** 第一人称双手单独使用的环境贴图 */ env!: THREE.Texture;
  private t = 0; private wave = { value: 0 }; private blocks: Block[] = []; private herds: Herd[] = []; private frustum = new THREE.Frustum(); private pv = new THREE.Matrix4(); private near: { o: THREE.Object3D; x: number; z: number; from: number; to: number }[] = []; private cullT = 0; private vents: THREE.Mesh[] = []; private halo!: THREE.Points; private smoke!: THREE.Points; private giants: { t: Tentacles; at: number }[] = []; private beam!: THREE.Mesh;

  constructor(readonly world: World, renderer: THREE.WebGLRenderer, readonly assets: Assets, private weak = false) {
    this.maxTex = renderer.capabilities.maxTextureSize; setupGI(assets.gi); this.sky(renderer); this.light(); this.ground(); this.statics(); this.props(); this.nature(); this.sea(); this.lights(); this.far(); this.scene.add(this.torch, ...this.aux); this.map = this.minimap(); for (const o of this.scene.children) if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh)) still(o);
  }

  // ---------- 夜空与月光 ----------
  private sky(renderer: THREE.WebGLRenderer) {
    const t = this.assets.sky, clampTo = (max: number, k: number) => { const c = t.clone(), src = t.image.data as Uint16Array, d = new Uint16Array(src.length), lift = [0.005, 0.008, 0.013]; for (let i = 0; i < src.length; i++) d[i] = i % 4 === 3 ? src[i] : THREE.DataUtils.toHalfFloat(Math.min(THREE.DataUtils.fromHalfFloat(src[i]), max) * k + lift[i % 4]); c.image = { ...t.image, data: d }; c.mapping = THREE.EquirectangularReflectionMapping; c.needsUpdate = true; return c; };
    const env = clampTo(1, 0.45), pm = new THREE.PMREMGenerator(renderer); this.env = pm.fromEquirectangular(env).texture; this.fit(env); env.dispose(); pm.dispose(); const sky = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType }).fromEquirectangularTexture(renderer, clampTo(3, 0.34)); // 画在最后、贴着最远处：被建筑挡住的像素就不用算
    const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { t: { value: sky.texture } }, vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p.xyww; }', fragmentShader: 'varying vec3 d; uniform samplerCube t; void main(){ gl_FragColor=vec4(textureCube(t,vec3(-d.x,d.yz)).rgb,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' })); box.frustumCulled = false; box.renderOrder = 9; box.name = 'sky'; this.scene.add(box);
  }
  /** 从天空贴图里统计出反射用的三个颜色 */
  private fit(t: THREE.DataTexture) {
    const { data, width: w, height: h } = t.image as unknown as { data: Uint16Array; width: number; height: number }, f = THREE.DataUtils.fromHalfFloat, sum = [0, 1, 2].map(() => [0, 0, 0, 0]), d = new THREE.Vector3(); for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) { const lat = (0.5 - (y + 0.5) / h) * Math.PI * (t.flipY ? 1 : 1), lon = ((x + 0.5) / w - 0.5) * Math.PI * 2, c = Math.cos(lat); d.set(c * Math.cos(lon), Math.sin(lat), c * Math.sin(lon)); const k = d.dot(MOON_DIR) > 0.93 ? 2 : d.y > 0.55 ? 1 : d.y > -0.1 && d.y < 0.3 ? 0 : -1; if (k < 0) continue; const i = (y * w + x) * 4; for (let a = 0; a < 3; a++) sum[k][a] += f(data[i + a]) * c; sum[k][3] += c; }
    const [a, b, m] = sum.map(s => new THREE.Color(s[0] / s[3], s[1] / s[3], s[2] / s[3])); SKY.skA.value.copy(a); SKY.skB.value.copy(b); SKY.skG.value.setRGB(Math.max(0, m.r - b.r), Math.max(0, m.g - b.g), Math.max(0, m.b - b.b));
  }
  /** 低画质没有体积雾，用引擎自带的指数雾代替 */
  simpleFog(on: boolean) { const f = on ? new THREE.FogExp2(new THREE.Color(0.05, 0.068, 0.09), 0.017) : null; if (!!this.scene.fog === on) return; this.scene.fog = f; this.scene.traverse(o => { if (o instanceof THREE.Mesh) for (const m of [o.material].flat()) (m as THREE.Material).needsUpdate = true; }); }
  private light() {
    const m = new THREE.DirectionalLight(new THREE.Color(...MOON_E).multiplyScalar(1 / MOON_E[2]), MOON_E[2] * 2.6); m.position.copy(MOON_DIR).multiplyScalar(220); m.castShadow = true; const big = Math.min(this.weak ? 4096 : 8192, this.maxTex); m.shadow.mapSize.set(big, big); m.shadow.bias = -0.0005; m.shadow.normalBias = 0.05; m.shadow.radius = 2.2; Object.assign(m.shadow.camera, { left: -172, right: 172, top: 150, bottom: -150, near: 30, far: 420 }); this.scene.add(m);
  }

  // ---------- 地面：湿石板路、铺石、泥地，积水映出灯火 ----------
  private ground() {
    const S = 3072, k = S / (HALF * 2), X = (v: number) => (v + HALF) * k, layer = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c.getContext('2d')!; }, mask = layer(); mask.fillStyle = '#00ff00'; mask.fillRect(0, 0, S, S); // 红：马路 绿：铺石 蓝：泥地；alpha 不用
    for (const r of this.world.roads) { mask.strokeStyle = '#ff0000'; mask.lineWidth = r.w * k; mask.beginPath(); mask.moveTo(X(r.a[0]), X(r.a[1])); mask.lineTo(X(r.b[0]), X(r.b[1])); mask.stroke(); }
    for (const [x, z, r] of [[-100, -100, 16], [-100, -20, 16]]) { mask.fillStyle = '#0000ff'; mask.fillRect(X(x - r), X(z - r), r * 2 * k, r * 2 * k); } const ao = layer(); ao.fillStyle = '#fff'; ao.fillRect(0, 0, S, S);
    for (const p of this.world.parts) { if (p.p[1] - p.d[1] / 2 > 0.4 || p.d[1] < 0.3 || p.m === 'glow' || p.p[2] > QUAY + 1) continue; const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...p.q), 'YXZ'); ao.save(); ao.shadowColor = 'rgba(0,0,0,.95)'; ao.shadowBlur = 0.9 * k; ao.fillStyle = 'rgba(0,0,0,.6)'; ao.translate(X(p.p[0]), X(p.p[2])); if (p.s === 'cyl') { ao.beginPath(); ao.arc(0, 0, p.d[0] * k, 0, 7); ao.fill(); } else { ao.rotate(-e.y); ao.fillRect((-p.d[0] / 2) * k, (-p.d[2] / 2) * k, p.d[0] * k, p.d[2] * k); } ao.restore(); }
    const tm = new THREE.CanvasTexture(mask.canvas), ta = new THREE.CanvasTexture(ao.canvas), { sand, cobble, stone } = this.assets.tex, mat = new THREE.MeshStandardMaterial({ map: ta, roughness: 1 });
    mat.onBeforeCompile = (s: Shader) => {
      applyGI(s); Object.assign(s.uniforms, { mk: { value: tm }, sC: { value: sand.c }, sN: { value: sand.n }, aC: { value: cobble.c }, aN: { value: cobble.n }, aR: { value: cobble.r }, pC: { value: stone.c }, pN: { value: stone.n }, wt: this.wave });
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D mk,sC,sN,aC,aN,aR,pC,pN; uniform float wt; vec3 gNrm; float gRgh,gWet;').replace('#include <map_fragment>', `
        vec2 w=vec2(vMapUv.x-.5,.5-vMapUv.y)*${HALF * 2}.; vec3 m=texture2D(mk,vMapUv).rgb; float ao=texture2D(map,vMapUv).r; vec4 bs=texture2D(sC,w*.037); float big=bs.g*2.2, mid=texture2D(sC,w*.13+.4).g*2.2; vec2 uc=w*.36,up=w*.3,us=w*.22; vec2 cx=dFdx(w),cy=dFdy(w); vec3 col=vec3(0.),nn=vec3(0.,0.,1.); float h=.5,md=smoothstep(.35,.65,m.b+(mid-1.)*.3), r=smoothstep(.35,.65,m.r)*(1.-md), p=1.-r-md;
        if(r>.01){ vec3 q=textureGrad(aC,uc,cx*.36,cy*.36).rgb; col+=q*vec3(.50,.52,.56)*r; nn.xy+=(textureGrad(aN,uc,cx*.36,cy*.36).xy*2.-1.)*1.25*r; h=q.g*1.6; }
        if(p>.01){ vec3 q=textureGrad(pC,up,cx*.3,cy*.3).rgb; col+=q*vec3(.42,.42,.43)*p; nn.xy+=(textureGrad(pN,up,cx*.3,cy*.3).xy*2.-1.)*.9*p; h=mix(h,q.g*1.5,p); }
        if(md>.01){ vec3 q=textureGrad(sC,us,cx*.22,cy*.22).rgb; col+=q*vec3(.24,.21,.15)*mix(.7,1.2,mid*.5)*md; nn.xy+=(textureGrad(sN,us,cx*.22,cy*.22).xy*2.-1.)*1.2*md; h=mix(h,q.g*1.3,md); }
        float pud=smoothstep(1.02,1.3,big*.72+mid*.42+(ao-1.)*.5)*(1.-smoothstep(.55,.95,h*.8)*.55); gWet=clamp(.42+(big-1.)*.35+pud*.6-md*.25,0.,1.); col*=mix(1.,.5,gWet)*mix(.35,1.,ao); nn.xy*=mix(1.,.07,pud); gRgh=mix(mix(.86,.36,gWet),.045,pud); diffuseColor.rgb=mix(col,vec3(.006,.009,.011),pud*.75); gNrm=normalize(vec3(nn.x,nn.z,-nn.y));`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRgh;').replace('#include <normal_fragment_maps>', 'normal=normalize(mat3(viewMatrix)*gNrm);')
        .replace('#include <lights_fragment_end>', `{ vec3 gd=-transpose(mat3(viewMatrix))*geometryViewDir, rr=reflect(gd,gNrm), P0=cameraPosition-transpose(mat3(viewMatrix))*vViewPosition; rr.y=max(rr.y,.03); rr=normalize(rr); vec3 acc=vec3(0.); float op=0., st=mix(1.4,.8,gWet); for(int i=1;i<=${this.weak ? 4 : 6};i++){ float dd=st*float(i*i)*${this.weak ? '.8' : '.42'}+.5; vec4 g=giAt(P0+rr*dd+vec3(0.,.25,0.)); acc+=max(g.rgb-.12,vec3(0.))*exp(-dd*.09); } acc*=${this.weak ? '.25' : '.17'}; float fr=.035+.965*pow(1.-max(dot(gNrm,-gd),0.),5.); reflectedLight.indirectSpecular+=acc*fr*mix(.5,3.6,gWet*gWet)*(1.-gRgh*.6)*ao; }\n#include <lights_fragment_end>`); // 沿反射方向在光照体里步进，湿地上就有了灯火的倒影
    };
    const g = new THREE.PlaneGeometry(HALF * 2, QUAY + HALF).rotateX(-Math.PI / 2).translate(0, 0, (QUAY - HALF) / 2), P = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < P.count; i++) uv.setXY(i, P.getX(i) / (HALF * 2) + 0.5, 0.5 - P.getZ(i) / (HALF * 2)); const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.renderOrder = 1; this.scene.add(m);
  }

  // ---------- 建筑与道具 ----------
  private statics() {
    this.blocks = buildCity(this.world, this.assets, this.scene, this.maxTex >= 4096 ? 1024 : 512, this.weak ? 2 : 8);
    for (const p of this.world.pads) { const g = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 0.8, 3.4, 28, 1, true), fade(0x9fb6b4, 0.3)); g.position.set(p.x, p.y + 1.7, p.z); this.vents.push(g); this.glow.add(g); }
  }
  private props() {
    const by = new Map<string, THREE.Matrix4[]>(), q = new THREE.Quaternion(); for (const p of this.world.props) { const id = p.off ? `${p.m}|off` : p.m, l = by.get(id) ?? []; by.set(id, l); l.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(UP, p.ry), new THREE.Vector3(p.s, p.s, p.s))); }
    for (const [key, l] of by) { const [id, off] = key.split('|'), street = /street_lamp|crate/.test(id), wide = street || /Barrel|wine/.test(id); this.herds.push(new Herd(this.scene, this.assets, id as ModelId, l, street ? 80 : wide ? 60 : /pipes/.test(id) ? 30 : 17, !!off)); }
  }

  // ---------- 枯树与荒草 ----------
  private nature() {
    const rnd = seeded(7), groves = [[-100, -100], [-100, -20]].map(([x, z]) => ({ x, z, near: [] as THREE.BufferGeometry[], far: [] as THREE.BufferGeometry[] })); let trunk = groves[0]; const q = new THREE.Quaternion();
    const limb = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) => { const d = b.clone().sub(a), l = d.length(), turn = new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()); for (const [list, n] of [[trunk.near, r0 > 0.08 ? 8 : 5], [trunk.far, r0 > 0.08 ? 5 : r0 > 0.022 ? 3 : 0]] as const) { if (!n) continue; const g = new THREE.CylinderGeometry(r1, r0, l * 1.08 + r0 * 0.7, n, 1, true); g.translate(0, l / 2, 0).applyQuaternion(turn).translate(a.x, a.y, a.z); g.deleteAttribute('uv'); list.push(paint(g, 0x2c2622)); } };
    const grow = (p: THREE.Vector3, d: THREE.Vector3, len: number, r: number, depth: number) => { let a = p; for (let i = 0; i < 2; i++) { const b = a.clone().addScaledVector(d, len / 2); limb(a, b, r * (1 - i * 0.16), r * (0.84 - i * 0.16)); a = b; d = d.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() * 0.25 - 0.08, rnd() - 0.5).multiplyScalar(0.6)).normalize(); } if (depth <= 0) return; const n = depth > 2 ? 3 : 2; for (let i = 0; i < n; i++) { const side = new THREE.Vector3(rnd() - 0.5, rnd() * 0.5 - 0.1, rnd() - 0.5).normalize(); grow(a, d.clone().addScaledVector(side, 0.95).normalize(), len * (0.62 + rnd() * 0.2), r * 0.62, depth - 1); } };
    for (const t of this.world.trees) { trunk = groves.reduce((p, c) => (Math.hypot(c.x - t.x, c.z - t.z) < Math.hypot(p.x - t.x, p.z - t.z) ? c : p)); grow(new THREE.Vector3(t.x, -0.1, t.z), new THREE.Vector3((rnd() - 0.5) * 0.25, 1, (rnd() - 0.5) * 0.25).normalize(), 2.3 * t.s, 0.24 * t.s, 4); }
    const bark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }); for (const g of groves) for (const [list, from, to] of [[g.near, 0, 34], [g.far, 34, 130]] as const) { if (!list.length) continue; const tr = new THREE.Mesh(mergeGeometries(list), bark); tr.castShadow = !from; tr.receiveShadow = true; this.scene.add(tr); this.near.push({ o: tr, x: g.x, z: g.z, from, to }); list.forEach(x => x.dispose()); }
    const spots: [number, number][] = []; for (let i = 0; i < 9000 && spots.length < 1500; i++) { const [cx, cz] = i % 2 ? [-100, -100] : [-100, -20], x = cx + (rnd() - 0.5) * 32, z = cz + (rnd() - 0.5) * 32; if (Math.sin(x * 0.5) + Math.cos(z * 0.43) + rnd() * 1.6 > 0.4) spots.push([x, z]); } const wt = this.wave;
    const sway = (s: Shader) => { applyGI(s); s.uniforms.wt = wt; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float wt;').replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING\nvec3 ip=instanceMatrix[3].xyz; transformed.x+=sin(wt*1.4+ip.x*.6+ip.z*.4+position.y*3.)*.05*position.y;\n#endif'); };
    const tufts = flatten(this.assets.models.grass_medium_01, /small_b|tiny/).parts.sort((a, b) => a.geo.attributes.position.count - b.geo.attributes.position.count).slice(0, 5), C = 16; tufts.forEach((t, ti) => { t.geo.computeBoundingBox(); const c = t.geo.boundingBox!.getCenter(new THREE.Vector3()); t.geo.translate(-c.x, -t.geo.boundingBox!.min.y, -c.z); t.mat.onBeforeCompile = sway; t.mat.side = THREE.DoubleSide; const cells = new Map<string, [number, number][]>(); spots.forEach((p, i) => { if (i % 5 !== ti) return; const k = `${Math.floor(p[0] / C)},${Math.floor(p[1] / C)}`; cells.set(k, [...(cells.get(k) ?? []), p]); }); for (const l of cells.values()) { const g = new THREE.InstancedMesh(t.geo, t.mat, l.length), m = new THREE.Matrix4(); l.forEach(([x, z], i) => { const s = 4.4 + rnd() * 2.8; g.setMatrixAt(i, m.compose(new THREE.Vector3(x, -0.01, z), q.setFromAxisAngle(UP, rnd() * 6), new THREE.Vector3(s, s * (0.9 + rnd() * 0.8), s))); g.setColorAt(i, new THREE.Color().setHSL(0.16 + rnd() * 0.05, 0.2, 0.2 + rnd() * 0.12)); }); g.receiveShadow = true; g.computeBoundingSphere(); this.scene.add(g); this.near.push({ o: g, x: g.boundingSphere!.center.x, z: g.boundingSphere!.center.z, from: 0, to: 34 }); } });
  }

  // ---------- 海 ----------
  private sea() {
    const { sand } = this.assets.tex, m = new THREE.ShaderMaterial({ uniforms: { t: this.wave, n: { value: sand.n }, giTex: giUniform, md: { value: MOON_DIR } }, vertexShader: 'varying vec3 w; void main(){ vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }', fragmentShader: `varying vec3 w; uniform float t; uniform sampler2D n; uniform vec3 md; ${GI_FN}
      void main(){ vec2 u=w.xz; vec3 a=texture2D(n,u*.045+vec2(t*.012,t*.02)).xyz*2.-1., b=texture2D(n,u*.13+vec2(-t*.03,t*.014)).xyz*2.-1., c=texture2D(n,u*.011+vec2(t*.004,-t*.006)).xyz*2.-1.; float far=length(w-cameraPosition); vec3 N=normalize(vec3((a.xy*.5+b.xy*.35+c.xy*.8)*mix(.55,.16,smoothstep(10.,90.,far)),1.)).xzy; vec3 V=normalize(cameraPosition-w), R=reflect(-V,N); R.y=abs(R.y);
        float f=.02+.98*pow(1.-max(dot(N,V),0.),5.); vec3 col=vec3(.004,.010,.012); vec3 g=vec3(0.); for(int i=1;i<=4;i++){ float d=float(i*i)*1.1; g+=max(giAt(w+vec3(0.,1.4,0.)+R*d).rgb-.1,vec3(0.))*exp(-d*.05); } col+=f*(vec3(.030,.044,.062)+g*.55); col+=pow(max(dot(R,md),0.),180.)*vec3(.9,1.15,1.5)*1.6+pow(max(dot(R,md),0.),14.)*vec3(.02,.03,.045); gl_FragColor=vec4(col,1.); }` });
    const o = new THREE.Mesh(new THREE.PlaneGeometry(900, 420).rotateX(-Math.PI / 2), m); o.position.set(0, -1.25, QUAY + 210.6); o.renderOrder = 2; this.scene.add(o);
    // 雾海深处缓慢摆动的庞然巨物
    for (const [x, z, n, len, r] of [[-60, 205, 4, 74, 4.4], [85, 230, 5, 92, 5.4], [10, 285, 3, 120, 7]]) { const t = new Tentacles(Array.from({ length: n }, (_, i) => ({ x: x + (i - n / 2) * r * 4.5, y: -8, z: z + (i % 2) * 14, ry: Math.PI + (i - n / 2) * 0.4, len: len * (0.7 + (i % 3) * 0.18), r, phase: i * 2.7 + x, lean: 0.35 })), 0x8a9a94, 0.16); t.set(1); this.scene.add(t.mesh); this.giants.push({ t, at: x }); }
  }

  // ---------- 灯光光晕、烟囱与灯塔 ----------
  private lights() {
    const L = this.world.lamps, n = L.length, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(L.flatMap(l => [l.x, l.y - (l.street ? 0.35 : 0), l.z]), 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(L.flatMap(l => new THREE.Color(l.c).multiplyScalar(l.street ? 1 : 0.6).toArray()), 3)); g.setAttribute('size', new THREE.Float32BufferAttribute(L.map(l => (l.i > 50 ? 9 : l.street ? 2.7 : 1.5)), 1)); void n;
    this.halo = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { m: { value: this.dot }, h: { value: 700 }, t: this.wave }, vertexShader: 'attribute float size; attribute vec3 color; varying vec3 c; uniform float h,t; void main(){ vec4 w=modelViewMatrix*vec4(position,1.); float fl=.9+.1*sin(t*9.+position.x*7.)*sin(t*5.3+position.z*3.); c=color*fl*exp(-length(w.xyz)*.018); w.z+=.35; gl_Position=projectionMatrix*w; gl_PointSize=min(size*h/max(-w.z,.1),420.); }', fragmentShader: 'uniform sampler2D m; varying vec3 c; void main(){ float a=texture2D(m,gl_PointCoord).a; gl_FragColor=vec4(c*(a*a*.55+a*.07),1.); }' })); this.halo.frustumCulled = false; this.glow.add(this.halo);
    const S = this.world.smoke, K = 9, p: number[] = [], a: number[] = []; for (const s of S) for (let i = 0; i < K; i++) { p.push(s.x, s.y, s.z); a.push(i / K, s.s, Math.random() * 6); } const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); sg.setAttribute('a', new THREE.Float32BufferAttribute(a, 3));
    this.smoke = new THREE.Points(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { m: { value: this.dot }, h: { value: 700 }, t: this.wave }, vertexShader: 'attribute vec3 a; uniform float t,h; varying float o; void main(){ float k=fract(a.x+t*.045); vec3 p=position+vec3(k*k*7.+sin(k*9.+a.z)*.5,k*9.*sqrt(a.y),k*3.+cos(k*7.+a.z)*.5)*a.y; vec4 w=modelViewMatrix*vec4(p,1.); o=(1.-k)*smoothstep(0.,.12,k)*.34*smoothstep(3.,12.,-w.z); gl_Position=projectionMatrix*w; gl_PointSize=min((.8+k*4.5)*a.y*h/max(-w.z,.1),300.); }', fragmentShader: 'uniform sampler2D m; varying float o; void main(){ gl_FragColor=vec4(.045,.052,.062,texture2D(m,gl_PointCoord).a*o); }' })); this.smoke.frustumCulled = false; this.glow.add(this.smoke);
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(7, 0.9, 130, 20, 1, true).translate(0, 65, 0).rotateX(Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexShader: 'varying float h; varying vec3 n,v; void main(){ h=uv.y; vec4 w=modelViewMatrix*vec4(position,1.); n=normalize(normalMatrix*normal); v=normalize(w.xyz); gl_Position=projectionMatrix*w; }', fragmentShader: 'varying float h; varying vec3 n,v; void main(){ float a=(1.-h)*(1.-h)*pow(abs(dot(n,v)),1.5); gl_FragColor=vec4(vec3(1.,.86,.6)*a*.16,1.); }' })); this.beam.position.set(108, 20.8, 86); this.glow.add(this.beam);
  }

  // ---------- 远景：雾中的屋脊、尖塔与海崖 ----------
  private far() {
    const rnd = seeded(11), list: THREE.BufferGeometry[] = [], add = (g: THREE.BufferGeometry) => { g.deleteAttribute('uv'); list.push(paint(g, 0x14181c)); }; for (let i = 0; i < 130; i++) { const side = i % 3, x = side === 0 ? (rnd() - 0.5) * 340 : side === 1 ? -132 - rnd() * 90 : 132 + rnd() * 90, z = side === 0 ? -134 - rnd() * 90 : -130 + rnd() * 210, w = 9 + rnd() * 9, d = 9 + rnd() * 9, h = 9 + rnd() * 13; add(flat(new THREE.BoxGeometry(w, h, d)).translate(x, h / 2, z)); add(roofShape(true, w + 1, 4 + rnd() * 4, d + 1).translate(x, h + 2.5, z)); if (rnd() < 0.16) { const t = h + 14 + rnd() * 18; add(flat(new THREE.BoxGeometry(5, t, 5)).translate(x, t / 2, z)); add(roofShape(false, 6, 12, 6).translate(x, t + 6, z)); } }
    const cliff = flat(new THREE.ConeGeometry(60, 46, 9, 4)), P = cliff.attributes.position; for (let i = 0; i < P.count; i++) { const s = Math.sin(P.getX(i) * 0.31 + P.getY(i) * 0.4) * Math.cos(P.getZ(i) * 0.27) * 7; P.setX(i, P.getX(i) + s); P.setZ(i, P.getZ(i) + s * 0.6); } cliff.computeVertexNormals(); for (const [x, z, s] of [[-210, 150, 1], [235, 170, 1.25]]) add(cliff.clone().scale(s, s, s).translate(x, 10, z));
    this.scene.add(new THREE.Mesh(mergeGeometries(list), new THREE.MeshBasicMaterial({ vertexColors: true }))); const lit: THREE.BufferGeometry[] = []; for (let i = 0; i < 150; i++) { const side = i % 3, g = flat(new THREE.PlaneGeometry(1, 1.6)); if (side) g.rotateY(side === 1 ? Math.PI / 2 : -Math.PI / 2); g.translate(side === 0 ? (rnd() - 0.5) * 300 : side === 1 ? -131.9 + 5 * -rnd() : 131.9 + 5 * rnd(), 11 + rnd() * 9, side === 0 ? -133 - rnd() * 6 : -120 + rnd() * 190); g.deleteAttribute('uv'); lit.push(paint(g, 0xffa050, 1.4)); } this.scene.add(new THREE.Mesh(mergeGeometries(lit), GLOW));
  }

  private minimap() {
    const S = 1200, k = S / (HALF * 2), c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!; g.fillStyle = '#2a241c'; g.fillRect(0, 0, S, S); g.fillStyle = '#16262b'; g.fillRect(0, (QUAY + HALF) * k, S, S); g.fillStyle = '#28301f'; for (const [x, z] of [[-100, -100], [-100, -20]]) g.fillRect((x - 16 + HALF) * k, (z - 16 + HALF) * k, 32 * k, 32 * k);
    for (const r of this.world.roads) { g.strokeStyle = '#4a4032'; g.lineWidth = r.w * k; g.beginPath(); g.moveTo((r.a[0] + HALF) * k, (r.a[1] + HALF) * k); g.lineTo((r.b[0] + HALF) * k, (r.b[1] + HALF) * k); g.stroke(); }
    for (const p of this.world.parts.filter(p => p.m !== 'glow' && p.m !== 'pane' && !PICT[p.m] && p.d[1] > 0.25 && Math.max(p.d[0], p.d[2]) > 0.6).sort((a, b) => a.p[1] + a.d[1] / 2 - b.p[1] - b.d[1] / 2)) { g.save(); g.translate((p.p[0] + HALF) * k, (p.p[2] + HALF) * k); g.fillStyle = hex(new THREE.Color(p.c).lerp(new THREE.Color(0x8a7a5c), 0.6).multiplyScalar(p.m === 'slate' ? 0.75 : 1).getHex()) + (p.m === 'slate' ? 'b0' : ''); if (p.s === 'cyl') { g.beginPath(); g.arc(0, 0, p.d[0] * k, 0, 7); g.fill(); } else { const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...p.q), 'YXZ'); g.rotate(-e.y); g.fillRect((-p.d[0] / 2) * k, (-p.d[2] / 2) * k, p.d[0] * k, p.d[2] * k); if (p.s === 'gable') { g.strokeStyle = '#0006'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, (-p.d[2] / 2) * k); g.lineTo(0, (p.d[2] / 2) * k); g.stroke(); } } g.restore(); }
    g.fillStyle = '#e0a84a55'; for (const l of this.world.lamps) if (l.street) { g.beginPath(); g.arc((l.x + HALF) * k, (l.z + HALF) * k, 2.2 * k, 0, 7); g.fill(); } return c;
  }

  /** 申请一盏动态灯，每帧调用；离镜头最近的两处会真正点亮 */
  lamp(p: THREE.Vector3, c: number, i: number, d: number) { this.asks.push({ p, c, i, d }); }
  /** 开局前把所有东西画一遍：阴影只在这时计算一次，着色器和贴图也提前就位，进了对局不会突然卡住 */
  async prime(renderer: THREE.WebGLRenderer, extra: THREE.Object3D[], shiny: THREE.Object3D[], direct: boolean) {
    const hidden: [THREE.Object3D, boolean, boolean][] = [], rt = new THREE.WebGLRenderTarget(64, 64, { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat }), cam = new THREE.PerspectiveCamera(84, 1, 0.05, 700); cam.position.set(-20, 1.7, 41); cam.lookAt(0, 1.7, 39); cam.updateMatrixWorld(); extra.forEach(o => this.scene.add(o)); shiny.forEach(o => this.glow.add(o)); this.herds.forEach(h => h.all());
    for (const s of [this.scene, this.glow]) s.traverse(o => { if (o === s) return; hidden.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; });
    renderer.shadowMap.needsUpdate = true; renderer.setRenderTarget(direct ? null : rt); renderer.clear(); await Promise.all([renderer.compileAsync(this.scene, cam), renderer.compileAsync(this.glow, cam)]); renderer.setRenderTarget(direct ? null : rt); renderer.render(this.scene, cam); renderer.render(this.glow, cam); renderer.setRenderTarget(null); for (const [o, v, f] of hidden) { o.visible = v; o.frustumCulled = f; } extra.forEach(o => this.scene.remove(o)); shiny.forEach(o => this.glow.remove(o)); rt.dispose(); this.cullT = 0;
  }
  /** 视野内是否可能看到半径 r 的球 */
  sees(p: THREE.Vector3, r: number) { BALL.center.copy(p); BALL.radius = r; return this.frustum.intersectsSphere(BALL); }
  update(dt: number, view: THREE.PerspectiveCamera) {
    const cam = view.position; this.frustum.setFromProjectionMatrix(this.pv.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse)); for (const h of this.herds) h.update(this.frustum, cam);
    this.asks.sort((a, b) => a.p.distanceToSquared(cam) - b.p.distanceToSquared(cam)); this.aux.forEach((l, i) => { const q = this.asks[i]; if (!q) { l.intensity = 0; return; } l.position.copy(q.p); l.color.setHex(q.c); l.intensity = q.i; l.distance = q.d; }); this.asks = [];
    if ((this.cullT -= dt) <= 0) { this.cullT = 0.2; pickLevels(this.blocks, cam.x, cam.z); for (const n of this.near) { const d = Math.hypot(n.x - cam.x, n.z - cam.z); n.o.visible = d >= n.from && d < n.to; } for (const g of this.giants) g.t.mesh.visible = cam.z > 10; }
    this.t += dt; this.wave.value = this.t; tickTentacles(this.t); this.beam.rotation.y = this.t * 0.35; for (const p of [this.halo, this.smoke]) (p.material as THREE.ShaderMaterial).uniforms.h.value = innerHeight * 0.9; this.vents.forEach((p, i) => { p.scale.set(1, 0.85 + Math.sin(this.t * 7 + i) * 0.15, 1); });
  }
}

/** 向上渐隐的加色圆柱光效 */
export function fade(color: number, opacity: number) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(color) }, o: { value: opacity } }, vertexShader: 'varying float h; void main(){ h=uv.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying float h; uniform vec3 c; uniform float o; void main(){ float a=(1.-h)*(1.-h); gl_FragColor=vec4(c*a*o,1.); }' });
}

