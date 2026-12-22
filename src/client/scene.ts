import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF, type Mat, type World } from '../sim/world';
import { GLOW, chamfer, paint } from './kit';
import { detailTexture, dotTexture, surfaces } from './textures';

const HORIZON = 0xf3c9a0, SUN = new THREE.Vector3(0.55, 0.62, 0.36).normalize();
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

export class Stage {
  readonly scene = new THREE.Scene(); readonly dot = dotTexture();
  private pool: THREE.PointLight[] = []; private crystal = new THREE.Group(); private shards = new THREE.Group(); private beam!: THREE.Mesh; private pads: THREE.Mesh[] = []; private t = 0; private leaves: THREE.Material | null = null;
  readonly map: HTMLCanvasElement;

  constructor(readonly world: World, renderer: THREE.WebGLRenderer) {
    this.sky(renderer); this.light(); this.ground(); this.statics(); this.nature(); this.core(); this.far(); this.map = this.minimap();
  }

  // ---------- 天空：渲染一次存成立方体贴图，同时作为环境反射 ----------
  private sky(renderer: THREE.WebGLRenderer) {
    const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { sun: { value: SUN } }, vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 d; uniform vec3 sun;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*n(p); p=p*2.03+7.1; a*=.5; } return s; }
      void main(){ vec3 v=normalize(d); float y=max(v.y,0.), s=max(dot(v,sun),0.);
        vec3 c=mix(vec3(.93,.60,.36),vec3(.20,.42,.74),smoothstep(0.,.42,y)); c=mix(c,vec3(.07,.20,.50),smoothstep(.35,1.,y));
        c+=vec3(1.,.55,.22)*pow(s,6.)*.35; vec2 q=v.xz/(y+.13); float k=smoothstep(.48,.86,fbm(q*.75+3.)); float lit=fbm(q*.75+3.-sun.xz*.35);
        vec3 cl=mix(vec3(1.05,.86,.70),vec3(.55,.52,.62),smoothstep(.4,.85,lit)); c=mix(c,cl,k*smoothstep(.02,.22,y)*.85);
        c+=vec3(1.,.8,.5)*(smoothstep(.9990,.9996,s)*6.+pow(s,220.)*.9); if(v.y<0.) c=mix(vec3(.93,.60,.36),vec3(.42,.36,.30),smoothstep(0.,-.25,v.y)); gl_FragColor=vec4(c,1.); }` });
    const s = new THREE.Scene(), rt = new THREE.WebGLCubeRenderTarget(768, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cam = new THREE.CubeCamera(0.1, 10, rt); s.add(new THREE.Mesh(new THREE.SphereGeometry(5, 32, 24), mat));
    const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; cam.update(renderer, s); renderer.toneMapping = tm;
    this.scene.background = rt.texture; const pm = new THREE.PMREMGenerator(renderer); this.scene.environment = pm.fromCubemap(rt.texture).texture; this.scene.environmentIntensity = 0.55; pm.dispose(); this.scene.fog = new THREE.Fog(HORIZON, 70, 330);
  }
  private light() {
    this.scene.add(new THREE.HemisphereLight(0xbfdcff, 0xb08a62, 1.15)); const sun = new THREE.DirectionalLight(0xffdfb0, 3.6); sun.position.copy(SUN).multiplyScalar(110); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.06;
    Object.assign(sun.shadow.camera, { left: -84, right: 84, top: 74, bottom: -74, near: 10, far: 230 }); this.scene.add(sun);
    // 室内灯很多，但只有离镜头最近的几盏真正参与光照
    for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xffffff, 0, 20, 1.6); this.pool.push(l); this.scene.add(l); }
  }

  // ---------- 地面：整张地图画在一张大贴图上，含道路、标线和接触阴影 ----------
  private ground() {
    const S = 2048, k = S / (HALF * 2), c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!, X = (v: number) => (v + HALF) * k;
    g.fillStyle = '#b39a6e'; g.fillRect(0, 0, S, S); const blot = (n: number, col: string[], r0: number, r1: number) => { for (let i = 0; i < n; i++) { const x = Math.random() * S, y = Math.random() * S, r = r0 + Math.random() * (r1 - r0), a = g.createRadialGradient(x, y, 0, x, y, r); const q = col[i % col.length]; a.addColorStop(0, q); a.addColorStop(1, q.slice(0, 7) + '00'); g.fillStyle = a; g.fillRect(x - r, y - r, r * 2, r * 2); } };
    blot(170, ['#7f9a4ea0', '#94a45aa0', '#6f8c4590'], 50, 190); blot(500, ['#c9ae7f60', '#9c825860', '#5f7a3c50'], 10, 50);
    const road = (pts: [number, number][], w: number) => { const line = (lw: number, col: string, dash: number[] = []) => { g.strokeStyle = col; g.lineWidth = lw * k; g.setLineDash(dash.map(d => d * k)); g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, z], i) => (i ? g.lineTo(X(x), X(z)) : g.moveTo(X(x), X(z)))); g.stroke(); }; line(w + 1.1, '#8d8068a0'); line(w, '#69727a'); line(w - 0.5, '#d9d4c480'); line(w - 0.8, '#69727a'); line(0.16, '#f2c14e', [1.6, 1.6]); g.setLineDash([]); };
    road([[-58, 0], [58, 0]], 7); road([[0, -58], [0, 58]], 7); road([[-19, -48], [-19, 48]], 4.5); road([[19.5, -56], [19.5, 40]], 4.5); road([[-51, -51], [-51, 51]], 5); road([[51.5, -51], [51.5, 51]], 5); road([[-51, -53], [51, -53]], 4.5); road([[-51, 54], [51, 54]], 4.5);
    g.fillStyle = '#8f979d'; g.beginPath(); g.arc(X(0), X(0), 22 * k, 0, 7); g.fill(); g.strokeStyle = '#f2c14e'; g.lineWidth = 0.3 * k; g.stroke(); g.fillStyle = '#a9afb3'; g.beginPath(); g.arc(X(0), X(42), 10.5 * k, 0, 7); g.fill();
    for (const e of this.world.extracts) { g.save(); g.translate(X(e.x), X(e.z)); g.fillStyle = '#59636b'; g.fillRect(-6 * k, -6 * k, 12 * k, 12 * k); g.beginPath(); g.rect(-6 * k, -6 * k, 12 * k, 12 * k); g.rect(-5.1 * k, 5.1 * k, 10.2 * k, -10.2 * k); g.clip(); g.fillStyle = '#f2c14e'; for (let i = -14; i < 14; i++) { g.beginPath(); g.moveTo(i * k, -7 * k); g.lineTo((i + 0.5) * k, -7 * k); g.lineTo((i + 7.5) * k, 7 * k); g.lineTo((i + 7) * k, 7 * k); g.fill(); } g.restore(); }
    g.strokeStyle = '#f7f3e8'; g.lineWidth = 0.35 * k; g.fillStyle = '#f7f3e8'; g.beginPath(); g.arc(X(0), X(-42), 8.4 * k, 0, 7); g.stroke();
    g.shadowColor = 'rgba(30,20,20,.75)'; g.shadowBlur = 20; g.fillStyle = 'rgba(40,30,28,.5)';
    for (const p of this.world.parts) { if (p.p[1] - p.d[1] / 2 > 0.4 || p.d[1] < 0.3 || p.m === 'glow') continue; g.save(); g.translate(X(p.p[0]), X(p.p[2])); if (p.s === 'cyl') { g.beginPath(); g.arc(0, 0, p.d[0] * k, 0, 7); g.fill(); } else { const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...p.q), 'YXZ'); g.rotate(-e.y); g.fillRect((-p.d[0] / 2) * k, (-p.d[2] / 2) * k, p.d[0] * k, p.d[2] * k); } g.restore(); }
    for (const t of this.world.trees) { g.beginPath(); g.arc(X(t.x), X(t.z), 0.6 * k, 0, 7); g.fill(); }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }), detail = detailTexture();
    mat.onBeforeCompile = s => { s.uniforms.det = { value: detail }; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D det;').replace('#include <map_fragment>', '#include <map_fragment>\nvec2 du=vMapUv*30.; diffuseColor.rgb*=.35+texture2D(det,du).r*texture2D(det,du*.23+.3).r*1.05;'); };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, HALF * 2).rotateX(-Math.PI / 2), mat); m.receiveShadow = true; this.scene.add(m);
  }

  // ---------- 静态构件 ----------
  private statics() {
    const by = new Map<Mat, THREE.BufferGeometry[]>(), scale: Partial<Record<Mat, number>> = { container: 2.6, wood: 1.4, metal: 2.4, floor: 4, dark: 2 }, q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), mx = new THREE.Matrix4();
    for (const p of this.world.parts) {
      const [w, h, d] = p.d; let g: THREE.BufferGeometry;
      if (p.s === 'cyl') { const n = w > 2 ? 40 : 16, b = Math.min(0.08, w * 0.2, h * 0.3); g = new THREE.LatheGeometry([new THREE.Vector2(0, -h / 2), new THREE.Vector2(w, -h / 2), new THREE.Vector2(w, h / 2 - b), new THREE.Vector2(w - b, h / 2), new THREE.Vector2(0, h / 2)], n).toNonIndexed(); g.computeVertexNormals(); if (w > 0.3) smoothCyl(g, h / 2 - b); } else g = chamfer(w, h, d, p.m === 'plaster' || p.m === 'concrete' ? 0.05 : 0.035);
      const P = g.attributes.position, No = g.attributes.normal, uv = new Float32Array(P.count * 2), s = 1 / (scale[p.m] ?? 4), crate = p.m === 'wood' && Math.abs(w - h) < 0.01;
      for (let i = 0; i < P.count; i++) {
        const nx = Math.abs(No.getX(i)), ny = Math.abs(No.getY(i)), nz = Math.abs(No.getZ(i)), x = P.getX(i), y = P.getY(i), z = P.getZ(i); let u = x, v = y; if (p.s === 'cyl' && ny < 0.7) u = Math.atan2(z, x) * w; else if (ny > nx && ny > nz) { u = x; v = z; } else if (nx > nz) u = z;
        if (crate) { uv[i * 2] = u / w + 0.5; uv[i * 2 + 1] = v / w + 0.5; } else { uv[i * 2] = u * s; uv[i * 2 + 1] = v * s + p.p[0] * 0.13; }
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); paint(g, p.c, p.m === 'glow' ? 1.9 : 1); g.applyMatrix4(mx.compose(pos.set(...p.p), q.set(...p.q), one)); const l = by.get(p.m) ?? []; l.push(g); by.set(p.m, l);
    }
    const tex = surfaces(), pbr: Partial<Record<Mat, [number, number, number]>> = { concrete: [0.9, 0, 0.8], plaster: [0.72, 0, 0.6], metal: [0.42, 0.55, 0.8], container: [0.55, 0.25, 1], wood: [0.8, 0, 0.9], floor: [0.45, 0.1, 0.5], dark: [0.5, 0.45, 0.4] };
    for (const [m, list] of by) {
      let mat: THREE.Material;
      if (m === 'glow') mat = GLOW; else if (m === 'glass') mat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.62, roughness: 0.08, metalness: 0.1, emissive: 0x8060c0, emissiveIntensity: 0.25 });
      else { const [r, me, n] = pbr[m]!, sm = new THREE.MeshStandardMaterial({ vertexColors: true, ...tex[m], roughness: r, metalness: me, normalScale: new THREE.Vector2(n, n) }); sm.onBeforeCompile = shadeStatic; mat = sm; }
      const mesh = new THREE.Mesh(mergeGeometries(list), mat); mesh.castShadow = m !== 'glow' && m !== 'glass'; mesh.receiveShadow = m !== 'glow'; this.scene.add(mesh);
    }
    for (const p of this.world.pads) { const g = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 1.6, 28, 1, true), fade(0x4fe3ff, 0.55)); g.position.set(p.x, p.y + 0.85, p.z); this.pads.push(g); this.scene.add(g); const a = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.5, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9ff4ff).multiplyScalar(1.6) })); a.position.set(p.x, 0.6, p.z); a.userData.y = 0.6; this.pads.push(a); this.scene.add(a); }
  }

  // ---------- 植被 ----------
  private nature() {
    const trunk: THREE.BufferGeometry[] = [], leaf: THREE.BufferGeometry[] = [], rnd = seeded(7);
    for (const t of this.world.trees) {
      trunk.push(paint(new THREE.CylinderGeometry(0.13 * t.s, 0.26 * t.s, 2.8 * t.s, 7).toNonIndexed(), 0x6b4a33).translate(t.x, 1.4 * t.s, t.z));
      for (let i = 0; i < 6; i++) { const a = i * 1.05 + rnd(), r = i === 5 ? 0 : 0.95 * t.s, g = new THREE.IcosahedronGeometry((i === 5 ? 1.25 : 0.95) * t.s, 1), P = g.attributes.position; for (let j = 0; j < P.count; j++) { const x = P.getX(j), y = P.getY(j), z = P.getZ(j), n = 1 + Math.sin(x * 7 + i) * Math.cos(z * 6 + y * 5) * 0.12; P.setXYZ(j, x * n, y * n * 0.85, z * n); } g.computeVertexNormals(); leaf.push(paint(g, [0x6f9a3c, 0x86ad48, 0x5b8a3a][i % 3]).translate(t.x + Math.cos(a) * r, (3 + (i === 5 ? 0.9 : rnd() * 0.5)) * t.s, t.z + Math.sin(a) * r)); }
    }
    const mt = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), add = (l: THREE.BufferGeometry[]) => { l.forEach(g => g.deleteAttribute('uv')); const m = new THREE.Mesh(mergeGeometries(l), mt); m.castShadow = m.receiveShadow = true; this.scene.add(m); }; add(trunk); add(leaf);
    // 草丛：实例化十字面片
    const blade = new THREE.BufferGeometry(), v: number[] = [], n: number[] = []; for (let i = 0; i < 7; i++) { const a = i * 0.9, x = Math.cos(a) * 0.16, z = Math.sin(a) * 0.16, dx = Math.cos(a * 2.3) * 0.045, dz = Math.sin(a * 2.3) * 0.045, h = 0.24 + (i % 3) * 0.1; v.push(x - dx, 0, z - dz, x + dx, 0, z + dz, x * 1.9, h, z * 1.9); n.push(0, 1, 0, 0, 1, 0, 0, 1, 0); }
    blade.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); blade.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); this.leaves = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, side: THREE.DoubleSide });
    const spots: [number, number][] = []; for (let i = 0; i < 9000 && spots.length < 2200; i++) { const x = (rnd() - 0.5) * 112, z = (rnd() - 0.5) * 112, road = Math.abs(x) < 4.6 || Math.abs(z) < 4.6 || Math.abs(x + 19) < 3.2 || Math.abs(x - 19.5) < 3.2 || Math.abs(Math.abs(x) - 51) < 3.4 || Math.abs(Math.abs(z) - 53.5) < 3 || Math.hypot(x, z) < 22.5 || Math.hypot(x, z - 42) < 10.8 || Math.hypot(x, z + 42) < 9; if (!road && this.world.nav.isFree(x, z) && Math.sin(x * 0.21) + Math.cos(z * 0.17 + 1) + rnd() > 0.35 && !this.indoor(x, z)) spots.push([x, z]); }
    const im = new THREE.InstancedMesh(blade, this.leaves, spots.length), m = new THREE.Matrix4(), c = new THREE.Color(); spots.forEach(([x, z], i) => { const s = 0.45 + rnd() * 0.5; m.makeRotationY(rnd() * 6).scale(new THREE.Vector3(s, s, s)).setPosition(x, 0, z); im.setMatrixAt(i, m); im.setColorAt(i, c.setHSL(0.2 + rnd() * 0.07, 0.42, 0.3 + rnd() * 0.12)); }); im.receiveShadow = true; this.scene.add(im);
  }
  private indoor(x: number, z: number) { return !this.world.sees(new THREE.Vector3(x, 0.3, z), new THREE.Vector3(x, 30, z)); }

  // ---------- 海克斯核心 ----------
  private core() {
    const { x, z } = this.world.core, col = 0x66d9ff, mat = new THREE.ShaderMaterial({ transparent: true, uniforms: { t: { value: 0 } }, vertexShader: 'varying vec3 n,v,p; void main(){ p=position; vec4 w=modelViewMatrix*vec4(position,1.); n=normalize(normalMatrix*normal); v=normalize(-w.xyz); gl_Position=projectionMatrix*w; }', fragmentShader: 'varying vec3 n,v,p; uniform float t; void main(){ float f=pow(1.-abs(dot(n,v)),1.6); float b=.5+.5*sin(p.y*3.-t*2.4); vec3 c=mix(vec3(.10,.35,1.),vec3(.55,.95,1.),f)+vec3(.65,.35,1.)*b*.45; gl_FragColor=vec4(c*(1.1+f*1.6),.93); }' });
    const g = new THREE.OctahedronGeometry(1.15, 0).scale(1, 2.7, 1); this.crystal.add(new THREE.Mesh(g, mat)); this.crystal.position.set(x, 4.4, z); this.crystal.userData.mat = mat;
    for (let i = 0; i < 8; i++) { const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.2 + (i % 3) * 0.08, 0).scale(1, 2, 1), mat); s.position.set(Math.cos((i / 8) * 6.283) * (1.9 + (i % 2) * 0.4), Math.sin(i * 2.1) * 2, Math.sin((i / 8) * 6.283) * (1.9 + (i % 2) * 0.4)); this.shards.add(s); } this.crystal.add(this.shards);
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 0.7, 70, 24, 1, true), fade(col, 0.5)); this.beam.position.set(x, 40, z); this.scene.add(this.crystal, this.beam); const l = new THREE.PointLight(col, 90, 26, 1.5); l.position.set(x, 5, z); this.scene.add(l);
  }
  private far() {
    const rnd = seeded(11), l: THREE.BufferGeometry[] = [], glow: THREE.BufferGeometry[] = [];
    l.push(paint(new THREE.RingGeometry(59, 420, 48, 1).rotateX(-Math.PI / 2).toNonIndexed(), 0xb08d62).translate(0, -0.6, 0));
    for (let i = 0; i < 46; i++) { const a = (i / 46) * 6.283 + rnd() * 0.1, r = 170 + rnd() * 120, h = 18 + rnd() * 50, w = 16 + rnd() * 30, g = new THREE.CylinderGeometry(w * 0.55, w, h, 7, 3).toNonIndexed(), P = g.attributes.position; for (let j = 0; j < P.count; j++) { const x = P.getX(j), y = P.getY(j), z = P.getZ(j), n = 1 + Math.sin(x * 0.4 + i) * Math.cos(z * 0.35 + y * 0.2) * 0.16; P.setXYZ(j, x * n, y, z * n); } g.computeVertexNormals(); l.push(paint(g, [0xb06a48, 0xa85f46, 0xc07d55][i % 3]).translate(Math.cos(a) * r, h / 2 - 2, Math.sin(a) * r)); }
    for (let i = 0; i < 26; i++) { const a = rnd() * 6.283, r = 92 + rnd() * 50, h = 14 + rnd() * 34, w = 6 + rnd() * 7, x = Math.cos(a) * r, z = Math.sin(a) * r; l.push(paint(new THREE.BoxGeometry(w, h, w).toNonIndexed(), [0x7e8d9a, 0x97a4ad, 0x6c7b88][i % 3]).translate(x, h / 2, z)); for (let f = 4; f < h - 2; f += 5) glow.push(paint(new THREE.BoxGeometry(w + 0.1, 0.5, w + 0.1).toNonIndexed(), i % 4 ? 0xffd9a0 : 0x66d9ff, 0.9).translate(x, f, z)); }
    l.forEach(g => g.deleteAttribute('uv')); glow.forEach(g => g.deleteAttribute('uv')); this.scene.add(new THREE.Mesh(mergeGeometries(l), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true })), new THREE.Mesh(mergeGeometries(glow), GLOW));
  }

  private minimap() {
    const S = 480, k = S / (HALF * 2), c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!; g.fillStyle = '#26323dd8'; g.fillRect(0, 0, S, S); g.fillStyle = '#3d4c59'; for (const [x, z, w, d] of [[-60, -3.5, 120, 7], [-3.5, -60, 7, 120]]) g.fillRect((x + HALF) * k, (z + HALF) * k, w * k, d * k);
    const list = this.world.parts.filter(p => p.m !== 'glow' && p.d[1] > 0.25).sort((a, b) => a.p[1] + a.d[1] / 2 - b.p[1] - b.d[1] / 2);
    for (const p of list) { const roof = p.p[1] > 3.6 && p.d[1] < 0.5; g.save(); g.translate((p.p[0] + HALF) * k, (p.p[2] + HALF) * k); g.fillStyle = roof ? '#55687799' : hex(new THREE.Color(p.c).lerp(new THREE.Color(0x9fb2c2), 0.55).getHex()); if (p.s === 'cyl') { g.beginPath(); g.arc(0, 0, p.d[0] * k, 0, 7); g.fill(); } else { const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...p.q), 'YXZ'); g.rotate(-e.y); g.fillRect((-p.d[0] / 2) * k, (-p.d[2] / 2) * k, p.d[0] * k, p.d[2] * k); } g.restore(); }
    return c;
  }

  update(dt: number, cam: THREE.Vector3) {
    this.t += dt; const m = this.crystal.userData.mat as THREE.ShaderMaterial; m.uniforms.t.value = this.t; this.crystal.rotation.y = this.t * 0.35; this.crystal.position.y = 4.4 + Math.sin(this.t) * 0.15; this.shards.rotation.y = -this.t * 0.9;
    this.pads.forEach(p => { if (p.userData.y) { p.position.y = p.userData.y + ((this.t * 1.3) % 1) * 1.1; p.rotation.y = this.t * 2; p.scale.setScalar(1 - ((this.t * 1.3) % 1) * 0.6); } });
    const near = this.world.lamps.map(l => ({ l, d: (l.x - cam.x) ** 2 + (l.z - cam.z) ** 2 })).sort((a, b) => a.d - b.d); this.pool.forEach((p, i) => { const n = near[i]; if (!n) return; p.position.set(n.l.x, n.l.y, n.l.z); p.color.setHex(n.l.c); p.distance = n.l.r; p.intensity = n.l.i * THREE.MathUtils.clamp(1.6 - Math.sqrt(n.d) / 34, 0, 1); });
  }
}

/** 向上渐隐的加色圆柱光效 */
export function fade(color: number, opacity: number) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(color) }, o: { value: opacity } }, vertexShader: 'varying float h; void main(){ h=uv.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying float h; uniform vec3 c; uniform float o; void main(){ float a=(1.-h)*(1.-h); gl_FragColor=vec4(c*a*o,1.); }' });
}
function seeded(s: number) { return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
function smoothCyl(g: THREE.BufferGeometry, top: number) { const P = g.attributes.position, No = g.attributes.normal; for (let i = 0; i < P.count; i++) if (Math.abs(No.getY(i)) < 0.3 && P.getY(i) <= top + 0.001) { const l = Math.hypot(P.getX(i), P.getZ(i)); if (l > 0) No.setXYZ(i, P.getX(i) / l, 0, P.getZ(i) / l); } }
/** 靠近地面处压暗，并加入大尺度的明暗变化，让大面积墙体不单调 */
function shadeStatic(s: THREE.WebGLProgramParametersWithUniforms) {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp=position;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <color_fragment>', '#include <color_fragment>\nfloat gr=smoothstep(0.,1.5,vWp.y); diffuseColor.rgb*=mix(.62,1.,gr)*(.94+.06*sin(vWp.x*.7+vWp.y*1.3)*sin(vWp.z*.6-vWp.y*.8));');
}
