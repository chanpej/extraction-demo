import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CORE, HALF, rockShape, type Part, type Prop, type World } from '../sim/world';
import { flatten, type Assets, type ModelId, type SurfaceId } from './assets';
import { applyGI, setupGI } from './gi';
import { GLOW, chamfer, flat, paint } from './kit';
import { SUN_DIR, SUN_E, realTint } from './palette';
import { dotTexture } from './textures';

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
type Shader = THREE.WebGLProgramParametersWithUniforms;
type Kind = SurfaceId | 'glow' | 'glass';

export class Stage {
  private maxTex: number; readonly scene = new THREE.Scene(); readonly dot = dotTexture(); readonly map: HTMLCanvasElement;
  private crystal = new THREE.Group(); private shards = new THREE.Group(); private beam!: THREE.Mesh; private pads: THREE.Mesh[] = []; private t = 0; private wind = { value: 0 }; private near: { o: THREE.Object3D; x: number; z: number; from: number; to: number }[] = []; private cullT = 0;

  constructor(readonly world: World, renderer: THREE.WebGLRenderer, readonly assets: Assets) {
    this.maxTex = renderer.capabilities.maxTextureSize; setupGI(assets.gi); this.sky(renderer); this.light(); this.ground(); this.statics(); this.props(); this.stones(); this.nature(); this.core(); this.far(); this.map = this.minimap();
  }

  // ---------- 天空与太阳：都来自同一张实拍 HDR ----------
  private sky(renderer: THREE.WebGLRenderer) {
    const t = this.assets.sky, clampTo = (max: number) => { const c = t.clone(), src = t.image.data as Uint16Array, d = new Uint16Array(src.length), lim = THREE.DataUtils.toHalfFloat(max); for (let i = 0; i < src.length; i++) d[i] = i % 4 === 3 ? src[i] : Math.min(src[i], lim); c.image = { ...t.image, data: d }; c.mapping = THREE.EquirectangularReflectionMapping; c.needsUpdate = true; return c; };
    const env = clampTo(9), pm = new THREE.PMREMGenerator(renderer); this.scene.environment = pm.fromEquirectangular(env).texture; env.dispose(); pm.dispose(); this.scene.background = clampTo(24); this.scene.fog = new THREE.FogExp2(new THREE.Color(0.4, 0.46, 0.56), 0.0027);
  }
  private light() {
    const sun = new THREE.DirectionalLight(new THREE.Color(...SUN_E).multiplyScalar(1 / SUN_E[0]), SUN_E[0]); sun.position.copy(SUN_DIR).multiplyScalar(260); sun.castShadow = true; const big = Math.min(8192, this.maxTex); sun.shadow.mapSize.set(big, big); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.045; sun.shadow.radius = 1.6;
    Object.assign(sun.shadow.camera, { left: -232, right: 232, top: 184, bottom: -184, near: 40, far: 480 }); this.scene.add(sun);
  }

  // ---------- 地面：沙土、沥青、水泥三层扫描材质，按手绘遮罩混合 ----------
  private ground() {
    const S = 4096, k = S / (HALF * 2), X = (v: number) => (v + HALF) * k, layer = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c.getContext('2d')!; }, mask = layer(), over = layer(); mask.fillStyle = '#0000ff'; mask.fillRect(0, 0, S, S);
    const line = (g: CanvasRenderingContext2D, a: readonly [number, number], b: readonly [number, number], w: number, col: string, dash: number[] = []) => { g.strokeStyle = col; g.lineWidth = w * k; g.setLineDash(dash.map(d => d * k)); g.beginPath(); g.moveTo(X(a[0]), X(a[1])); g.lineTo(X(b[0]), X(b[1])); g.stroke(); g.setLineDash([]); };
    // 枯草与泥土的颜色变化
    for (let i = 0; i < 1500; i++) { const x = Math.random() * S, y = Math.random() * S, r = 16 + Math.random() * 120, a = over.createRadialGradient(x, y, 0, x, y, r), c = ['88,96,44', '110,104,58', '92,74,48', '70,82,40'][i % 4]; a.addColorStop(0, `rgba(${c},.42)`); a.addColorStop(1, `rgba(${c},0)`); over.fillStyle = a; over.fillRect(x - r, y - r, r * 2, r * 2); }
    over.globalCompositeOperation = 'destination-out'; for (const r of this.world.roads) line(over, r.a, r.b, r.w, '#000'); over.globalCompositeOperation = 'source-over';
    for (const r of this.world.roads) { line(mask, r.a, r.b, r.w, '#ff00ff'); const dx = r.b[0] - r.a[0], dz = r.b[1] - r.a[1], l = Math.hypot(dx, dz), nx = (-dz / l) * (r.w / 2 - 0.35), nz = (dx / l) * (r.w / 2 - 0.35); if (r.w > 5) for (const o of [-1, 1]) line(over, [r.a[0] + nx * o, r.a[1] + nz * o], [r.b[0] + nx * o, r.b[1] + nz * o], 0.14, 'rgba(214,208,190,.6)'); line(over, r.a, r.b, r.w > 10 ? 0.5 : 0.16, r.w > 10 ? 'rgba(220,216,204,.75)' : 'rgba(205,150,48,.7)', r.w > 10 ? [6, 5] : [2.2, 2.6]); }
    for (const a of this.world.roads) for (const b of this.world.roads) { if (a === b || a.w < b.w) continue; const ah = a.a[1] === a.b[1], bv = b.a[0] === b.b[0]; if (!ah || !bv) continue; const x = b.a[0], z = a.a[1]; if (x < Math.min(a.a[0], a.b[0]) - 4 || x > Math.max(a.a[0], a.b[0]) + 4 || z < Math.min(b.a[1], b.b[1]) - 4 || z > Math.max(b.a[1], b.b[1]) + 4) continue; over.clearRect(X(x) - (b.w / 2) * k, X(z) - (a.w / 2) * k, b.w * k, a.w * k); } // 路口不画标线
    const disc = (x: number, z: number, r: number) => { mask.fillStyle = '#00ffff'; mask.beginPath(); mask.arc(X(x), X(z), r * k, 0, 7); mask.fill(); over.save(); over.globalCompositeOperation = 'destination-out'; over.beginPath(); over.arc(X(x), X(z), r * k, 0, 7); over.fill(); over.restore(); }; disc(0, 0, 22); disc(0, 42, 10.5); disc(0, -42, 9.5); disc(-14, 112, 9); disc(114, 0, 34); disc(-118, 16, 17); disc(-112, -98, 21); disc(108, -112, 17); for (const x of [-32, 32]) { mask.fillStyle = '#00ffff'; mask.fillRect(X(x - 20), X(-125), 40 * k, 34 * k); over.clearRect(X(x - 20), X(-125), 40 * k, 34 * k); }
    for (const r of this.world.roads) if (r.a[0] === 104 || r.a[0] === -104 || r.w === 7) line(mask, r.a, r.b, r.w, '#ff00ff');
    over.strokeStyle = 'rgba(205,150,48,.7)'; over.lineWidth = 0.22 * k; over.beginPath(); over.arc(X(0), X(0), 21.6 * k, 0, 7); over.stroke();
    for (const e of this.world.extracts) { mask.fillStyle = '#00ffff'; mask.fillRect(X(e.x) - 6 * k, X(e.z) - 6 * k, 12 * k, 12 * k); over.save(); over.translate(X(e.x), X(e.z)); over.clearRect(-6 * k, -6 * k, 12 * k, 12 * k); over.beginPath(); over.rect(-6 * k, -6 * k, 12 * k, 12 * k); over.rect(-5.2 * k, 5.2 * k, 10.4 * k, -10.4 * k); over.clip(); over.fillStyle = 'rgba(205,150,48,.8)'; for (let i = -14; i < 14; i++) { over.beginPath(); over.moveTo(i * k, -7 * k); over.lineTo((i + 0.6) * k, -7 * k); over.lineTo((i + 7.6) * k, 7 * k); over.lineTo((i + 7) * k, 7 * k); over.fill(); } over.restore(); }
    for (const p of this.world.parts) { // 建筑周围的水泥散水与接触阴影
      if (p.p[1] - p.d[1] / 2 > 0.4 || p.d[1] < 0.3 || p.m === 'glow') continue; const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...p.q), 'YXZ'), draw = (g: CanvasRenderingContext2D, grow: number) => { g.save(); g.translate(X(p.p[0]), X(p.p[2])); if (p.s === 'cyl') { g.beginPath(); g.arc(0, 0, (p.d[0] + grow) * k, 0, 7); g.fill(); } else { g.rotate(-e.y); g.fillRect((-p.d[0] / 2 - grow) * k, (-p.d[2] / 2 - grow) * k, (p.d[0] + grow * 2) * k, (p.d[2] + grow * 2) * k); } g.restore(); };
      over.save(); over.shadowColor = 'rgba(22,17,13,.85)'; over.shadowBlur = 0.75 * k; over.fillStyle = 'rgba(22,17,13,.5)'; draw(over, 0.02); over.restore();
    }
    const tm = new THREE.CanvasTexture(mask.canvas), to = new THREE.CanvasTexture(over.canvas); to.colorSpace = THREE.SRGBColorSpace; to.anisotropy = 4; const { sand, asphalt, apron } = this.assets.tex, mat = new THREE.MeshStandardMaterial({ map: to, roughness: 1 });
    mat.onBeforeCompile = (s: Shader) => {
      applyGI(s); Object.assign(s.uniforms, { mk: { value: tm }, sC: { value: sand.c }, sN: { value: sand.n }, aC: { value: asphalt.c }, aN: { value: asphalt.n }, pC: { value: apron.c }, pN: { value: apron.n } });
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D mk,sC,sN,aC,aN,pC,pN; vec3 gNrm; float gRgh;').replace('#include <map_fragment>', `
        vec2 w=vMapUv*${HALF * 2}.; vec4 o=texture2D(map,vMapUv); vec3 m=texture2D(mk,vMapUv).rgb; vec4 bs=texture2D(sC,w*.043); float big=bs.g*2.2, mid=bs.r*2.0; vec2 us=w*.21,ua=w*.2,up=w*.13; vec2 sx=dFdx(us),sy=dFdy(us); vec3 col=vec3(0.),nn=vec3(0.,0.,1.); gRgh=.95;
        float r=smoothstep(.3,.7,m.r+(mid-1.)*.22), p=smoothstep(.3,.7,m.g+(mid-1.)*.18)*(1.-r), sd=1.-r-p, dust=smoothstep(.45,1.25,mid*.8+(1.-m.r)*.9), g0=.45; vec3 cs=vec3(.36,.284,.194);
        if(sd>.01||dust>.6){ vec3 s1=textureGrad(sC,us,sx,sy).rgb; cs=s1*vec3(.80,.63,.43)*mix(.72,1.12,big*.5)*mix(.8,1.1,mid*.5); cs=mix(cs,o.rgb*(.45+s1.g*1.2),o.a*step(.5,sd)); }
        if(sd>.01){ col+=cs*sd; nn.xy+=(textureGrad(sN,us,sx,sy).xy*2.-1.)*1.15*sd; }
        if(p>.01){ vec3 q=textureGrad(pC,up,sx*.62,sy*.62).rgb*vec3(.74,.70,.65)*mix(.68,1.08,mid*.5); q=mix(q,cs*.85,smoothstep(.55,1.2,big*.62)*.3); col+=q*p; nn.xy+=(textureGrad(pN,up,sx*.62,sy*.62).xy*2.-1.)*p; gRgh=mix(gRgh,.82,p); }
        if(r>.01){ vec3 q=textureGrad(aC,ua,sx*.95,sy*.95).rgb; g0=q.g; vec3 c=q*vec3(.30,.31,.33)*mix(.75,1.15,big*.5); col+=mix(c,cs*.8,dust*.45)*r; nn.xy+=(textureGrad(aN,ua,sx*.95,sy*.95).xy*2.-1.)*.9*r; gRgh=mix(gRgh,.86-g0*.12,r); }
        col=mix(col,o.rgb*(.5+g0),o.a*max(r,p)*smoothstep(.2,.62,g0+mid*.18)); diffuseColor.rgb=col; gNrm=normalize(vec3(nn.x,nn.z,-nn.y));`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRgh;').replace('#include <normal_fragment_maps>', 'normal=normalize(mat3(viewMatrix)*gNrm);');
    };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, HALF * 2).rotateX(-Math.PI / 2), mat); m.receiveShadow = true; this.scene.add(m);
  }

  // ---------- 静态构件 ----------
  private kindOf(p: Part): Kind {
    if (p.m === 'glow' || p.m === 'glass') return p.m; const thin = p.d[1] < 0.4 && Math.min(p.d[0], p.d[2]) > 1;
    return p.m === 'metal' ? (p.s === 'box' && thin ? 'tread' : 'metal') : p.m === 'wood' ? 'plaster' : p.m === 'dark' ? 'metal' : p.m;
  }
  private statics() {
    const by = new Map<string, THREE.BufferGeometry[]>(), scale: Partial<Record<Kind, number>> = { concrete: 3.2, plaster: 3.4, container: 2.7, metal: 3, tread: 1.6, floor: 3 }, q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), mx = new THREE.Matrix4();
    for (const p of this.world.parts) {
      if (p.k) continue; const [w, h, d] = p.d, kind = this.kindOf(p); let g: THREE.BufferGeometry;
      if (p.s === 'cyl') { const b = Math.min(0.08, w * 0.2, h * 0.3); g = flat(new THREE.LatheGeometry([new THREE.Vector2(0, -h / 2), new THREE.Vector2(w, -h / 2), new THREE.Vector2(w, h / 2 - b), new THREE.Vector2(w - b, h / 2), new THREE.Vector2(0, h / 2)], w > 2 ? 56 : 20)); g.computeVertexNormals(); if (w > 0.3) smoothCyl(g, h / 2 - b); } else g = p.m === 'dark' || p.m === 'glow' || Math.min(w, h, d) < 0.2 ? flat(new THREE.BoxGeometry(w, h, d)) : chamfer(w, h, d, p.m === 'concrete' ? 0.045 : 0.025);
      const P = g.attributes.position, No = g.attributes.normal, n = P.count, uv = new Float32Array(n * 2), half = new Float32Array(n * 3), loc = new Float32Array(n * 3), s = 1 / (scale[kind] ?? 3), off = (p.p[0] * 0.37 + p.p[2] * 0.21) % 1;
      for (let i = 0; i < n; i++) {
        const nx = Math.abs(No.getX(i)), ny = Math.abs(No.getY(i)), nz = Math.abs(No.getZ(i)), x = P.getX(i), y = P.getY(i), z = P.getZ(i); let u = x, v = y; if (p.s === 'cyl' && ny < 0.7) u = Math.atan2(z, x) * w; else if (ny > nx && ny > nz) { u = x; v = z; } else if (nx > nz) u = z;
        uv[i * 2] = u * s + off; uv[i * 2 + 1] = v * s + off * 0.7; loc.set([x, y, z], i * 3); half.set(p.s === 'cyl' ? [99, h / 2, 99] : [w / 2, h / 2, d / 2], i * 3);
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); if (kind === 'glow' || kind === 'glass') paint(g, p.c, kind === 'glow' ? 2.4 : 1); else { g.setAttribute('aP', new THREE.BufferAttribute(loc, 3)); g.setAttribute('aH', new THREE.BufferAttribute(half, 3)); const c = realTint(p.c, p.m), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
      g.applyMatrix4(mx.compose(pos.set(...p.p), q.set(...p.q), one)); const key = `${kind}|${Math.floor((p.p[0] + HALF) / 80)}|${Math.floor((p.p[2] + HALF) / 80)}`, l = by.get(key) ?? []; l.push(g); by.set(key, l);
    }
    const mats = new Map<Kind, THREE.Material>(), matOf = (kind: Kind) => { let m = mats.get(kind); if (!m) mats.set(kind, (m = kind === 'glow' ? GLOW : kind === 'glass' ? new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.5, roughness: 0.05, metalness: 0, emissive: 0x7050b0, emissiveIntensity: 0.35 }) : surfaceMaterial(this.assets, kind))); return m; };
    for (const [key, list] of by) {
      const kind = key.split('|')[0] as Kind, m = new THREE.Mesh(mergeGeometries(list), matOf(kind)); m.castShadow = kind !== 'glow' && kind !== 'glass'; m.receiveShadow = kind !== 'glow'; this.scene.add(m);
    }
    for (const p of this.world.pads) { const g = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 1.6, 28, 1, true), fade(0x4fe3ff, 0.55)); g.position.set(p.x, p.y + 0.85, p.z); this.pads.push(g); this.scene.add(g); const a = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.5, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9ff4ff).multiplyScalar(1.6) })); a.position.set(p.x, 0.6, p.z); a.userData.y = 0.6; this.pads.push(a); this.scene.add(a); }
  }

  // ---------- 扫描道具：按构件尺寸拼放，每种只占几次绘制 ----------
  private place(id: ModelId, spots: THREE.Matrix4[], far = 115) {
    if (!spots.length) return; const C = 48, near = 20, cells = new Map<string, THREE.Matrix4[]>(); for (const m of spots) { const k = `${Math.floor(m.elements[12] / C)},${Math.floor(m.elements[14] / C)}`; cells.set(k, [...(cells.get(k) ?? []), m]); }
    const full = flatten(this.assets.models[id]).parts, low = this.assets.far[id], lite = low ? flatten(low).parts.map((p, i) => ({ geo: p.geo, mat: (full.find(f => f.mat.name === p.mat.name) ?? full[Math.min(i, full.length - 1)]).mat })) : null;
    for (const l of cells.values()) for (const [parts, level] of [[full, 0], [lite, 1]] as const) for (const p of parts ?? []) { const im = new THREE.InstancedMesh(p.geo, p.mat, l.length); l.forEach((m, i) => im.setMatrixAt(i, m)); im.receiveShadow = true; im.castShadow = level === (lite ? 1 : 0); im.computeBoundingSphere(); this.scene.add(im); const c = im.boundingSphere!, edge = near + c.radius; this.near.push({ o: im, x: c.center.x, z: c.center.z, from: level ? edge : 0, to: level || !lite ? far + c.radius : edge }); }
  }
  /** 用 nx×ny×nz 个模型填满一个构件的包围盒 */
  private fill(p: Part, id: ModelId, n: [number, number, number], turn = false, filter?: RegExp): THREE.Matrix4[] {
    const f = flatten(this.assets.models[id], filter), size = f.size.clone(), [w, h, d] = p.s === 'cyl' ? [p.d[0] * 2, p.d[1], p.d[0] * 2] : p.d, out: THREE.Matrix4[] = [], base = new THREE.Matrix4().compose(new THREE.Vector3(...p.p), new THREE.Quaternion(...p.q), new THREE.Vector3(1, 1, 1)), rot = new THREE.Matrix4().makeRotationY(turn ? Math.PI / 2 : 0); if (turn) [size.x, size.z] = [size.z, size.x];
    const s = new THREE.Vector3(w / n[0] / size.x, h / n[1] / size.y, d / n[2] / size.z), inner = turn ? new THREE.Vector3(s.z, s.y, s.x) : s;
    for (let x = 0; x < n[0]; x++) for (let y = 0; y < n[1]; y++) for (let z = 0; z < n[2]; z++) { const flip = (x + y + z) % 2 ? Math.PI : 0; out.push(base.clone().multiply(new THREE.Matrix4().makeTranslation((x + 0.5) * (w / n[0]) - w / 2, (y + 0.5) * (h / n[1]) - h / 2, (z + 0.5) * (d / n[2]) - d / 2)).multiply(new THREE.Matrix4().makeRotationY(flip)).multiply(rot).multiply(new THREE.Matrix4().makeScale(inner.x, inner.y, inner.z)).multiply(new THREE.Matrix4().makeTranslation(-f.center.x, -f.center.y, -f.center.z))); }
    return out;
  }
  private props() {
    const of = (k: Prop) => this.world.parts.filter(p => p.k === k);
    this.place('wooden_crate_02', of('crate').flatMap(p => this.fill(p, 'wooden_crate_02', [2, 2, 1]))); const b = of('barrel'); this.place('Barrel_01', b.filter((_, i) => i % 2).flatMap(p => this.fill(p, 'Barrel_01', [1, 1, 1]))); this.place('barrel_03', b.filter((_, i) => !(i % 2)).flatMap(p => this.fill(p, 'barrel_03', [1, 1, 1])));
    this.place('concrete_road_barrier_02', of('cover').flatMap(p => this.fill(p, 'concrete_road_barrier_02', [2, 1, 1]))); this.place('exterior_aircon_unit', of('ac').flatMap(p => this.fill(p, 'exterior_aircon_unit', [Math.max(1, Math.round(p.d[0] / 1.3)), 1, Math.max(1, Math.round(p.d[2] / 0.75))]))); this.place('street_lamp_01', of('lamp').map(p => new THREE.Matrix4().compose(new THREE.Vector3(p.p[0], 0, p.p[2]), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-p.p[0], -p.p[2])), new THREE.Vector3(1.3, 1.3, 1.3))));
    this.place('steel_frame_shelves_01', of('shelf').flatMap(p => this.fill(p, 'steel_frame_shelves_01', [1, 1, 4], true))); const goods: THREE.Matrix4[] = [], ammo: THREE.Matrix4[] = [], rnd = seeded(5); for (const p of of('shelf')) for (let i = 0; i < 9; i++) for (const y of [0.35, 1.4, 2.45]) if (rnd() < 0.55) (rnd() < 0.5 ? goods : ammo).push(new THREE.Matrix4().compose(new THREE.Vector3(p.p[0] + (rnd() - 0.5) * 0.5, y, p.p[2] - 2.9 + i * 0.7), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 0.4 + 1.4), new THREE.Vector3(1, 1, 1).multiplyScalar(rnd() * 0.3 + 0.95))); this.place('wooden_crate_02', goods.map(m => m.multiply(new THREE.Matrix4().makeScale(0.75, 0.9, 0.5)))); this.place('ammo_box', ammo.map(m => m.multiply(new THREE.Matrix4().makeScale(2, 2, 2))));
    // 贴墙的电箱、管线、摄像头：纯装饰，让墙面不空
    const at = (x: number, y: number, z: number, ry: number, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(s, s, s)), PI = Math.PI;
    this.place('utility_box_02', [at(-7.5, 0, 13.3, 0, 1.3), at(6.4, 0, -13.3, PI, 1.3), at(16.35, 0, 6.5, PI / 2, 1.3), at(-29, 0, -26.75, 0, 1.2), at(27, 0, -23.7, 0, 1.2), at(-36.5, 0, 20.7, PI, 1.1), at(24.4, 0, 42.7, PI, 1.1), at(-49.8, 0, -3.5, -PI / 2, 1.1)]);
    this.place('power_box_01', [at(-5.2, 1.6, 13.1, 0, 1.4), at(8.2, 1.6, -13.1, PI, 1.4), at(-38.6, 1.6, -26.9, 0, 1.4), at(33, 1.6, -23.9, 0, 1.4), at(-16.1, 1.6, 5.5, -PI / 2, 1.4), at(-35.4, 1.5, 27.5, PI / 2, 1.3)]); this.place('security_camera_01', [at(3.2, 3.9, 13.15, 0, 1.6), at(-3.2, 3.9, -13.15, PI, 1.6), at(-39.6, 3.9, -26.85, 0, 1.6), at(28, 3.8, -23.85, 0, 1.6), at(16.15, 3.9, 3.1, PI / 2, 1.6)]);
    const pipes: THREE.Matrix4[] = [], one = flatten(this.assets.models.modular_industrial_pipes_01), px = one.size.x; for (const [x, z, ry, n] of [[-12.5, 13.12, 0, 2], [11, -13.12, PI, 2], [-24.5, -45.1, PI, 3], [46.1, -29, PI / 2, 2]] as const) for (let i = 0; i < n; i++) pipes.push(at(x + Math.cos(ry) * i * px * 1.5, 2.9, z - Math.sin(ry) * i * px * 1.5, ry, 1.5)); this.place('modular_industrial_pipes_01', pipes);
  }

  // ---------- 岩石与土丘 ----------
  private stones() {
    const { concrete, sand } = this.assets.tex, cells = new Map<string, THREE.BufferGeometry[]>(); for (const o of this.world.rocks) { const v = rockShape(o), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(v.position, 3)); g.setIndex(new THREE.BufferAttribute(v.index, 1)); g.computeVertexNormals(); const n = v.position.length / 3, c = new Float32Array(n * 3), t = o.walk ? [0.80, 0.63, 0.43] : [[0.62, 0.55, 0.47], [0.56, 0.52, 0.48], [0.66, 0.54, 0.42]][o.seed % 3], uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) { c.set(t, i * 3); uv[i * 2] = o.walk ? 1 : 0; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); const k = `${Math.floor(o.x / 80)},${Math.floor(o.z / 80)}`; cells.set(k, [...(cells.get(k) ?? []), g]); }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, map: sand.c }); mat.onBeforeCompile = s => { applyGI(s); Object.assign(s.uniforms, { rC: { value: concrete.c }, rN: { value: sand.n } }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW,vG;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=position; vG=normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW,vG; uniform sampler2D rC,rN; vec3 gT;').replace('#include <map_fragment>', `vec3 b=pow(abs(normalize(vG)),vec3(4.)); b/=b.x+b.y+b.z; float f=vMapUv.x>.5?.21:.34; vec3 A=texture2D(map,vW.zy*f).rgb*b.x+texture2D(map,vW.xz*f).rgb*b.y+texture2D(map,vW.xy*f).rgb*b.z; vec3 R=texture2D(rC,vW.zy*.4).rgb*b.x+texture2D(rC,vW.xz*.4).rgb*b.y+texture2D(rC,vW.xy*.4).rgb*b.z; float lay=texture2D(map,vec2((vW.x+vW.z)*.03,vW.y*.55)).g*2.2; diffuseColor.rgb=vMapUv.x>.5?A:mix(A,R,.45)*mix(.62,1.15,lay*.5)*(.55+.45*smoothstep(0.,.8,vW.y)); vec3 n1=texture2D(rN,vW.zy*f).xyz*2.-1.,n2=texture2D(rN,vW.xz*f).xyz*2.-1.,n3=texture2D(rN,vW.xy*f).xyz*2.-1.; gT=normalize(normalize(vG)+(vec3(0.,n1.y,n1.x)*b.x+vec3(n2.x,0.,n2.y)*b.y+vec3(n3.xy,0.)*b.z)*(vMapUv.x>.5?.8:1.5));`).replace('#include <normal_fragment_maps>', 'normal=normalize(mat3(viewMatrix)*gT);'); };
    for (const l of cells.values()) { const m = new THREE.Mesh(mergeGeometries(l), mat); m.castShadow = m.receiveShadow = true; this.scene.add(m); }
  }

  // ---------- 植被 ----------
  private nature() {
    const rnd = seeded(7), trunk: THREE.BufferGeometry[] = [], cards = new Map<string, { m: THREE.Matrix4; c: THREE.Color }[]>(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const limb = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) => { const d = b.clone().sub(a), l = d.length(), g = flat(new THREE.CylinderGeometry(r1, r0, l, 9, 3)); g.translate(0, l / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, d.normalize())).translate(a.x, a.y, a.z); trunk.push(paint(g, 0x5d4a39)); };
    for (const t of this.world.trees) {
      const base = new THREE.Vector3(t.x, 0, t.z), top = base.clone().add(new THREE.Vector3((rnd() - 0.5) * 0.5, 2.1 * t.s, (rnd() - 0.5) * 0.5)); limb(base, top, 0.2 * t.s, 0.13 * t.s);
      for (let i = 0; i < 6; i++) { const a = i * 1.05 + rnd() * 0.6, end = top.clone().add(new THREE.Vector3(Math.cos(a) * (0.9 + rnd() * 0.7), 0.7 + rnd() * 1.4, Math.sin(a) * (0.9 + rnd() * 0.7)).multiplyScalar(t.s)); limb(top.clone().lerp(base, 0.12 * rnd()), end, 0.075 * t.s, 0.025 * t.s); for (let j = 0; j < 20; j++) { const v = new THREE.Vector3(rnd() - 0.5, (rnd() - 0.5) * 0.75, rnd() - 0.5).normalize().multiplyScalar(0.35 + rnd() * 0.72).multiplyScalar(t.s), p = end.clone().add(v), s = (0.55 + rnd() * 0.45) * t.s; const key = `${Math.floor(t.x / 54)},${Math.floor(t.z / 54)}`, l = cards.get(key) ?? []; cards.set(key, l); l.push({ m: new THREE.Matrix4().compose(p, q.setFromEuler(new THREE.Euler(rnd() * 6, rnd() * 6, rnd() * 6)).clone(), new THREE.Vector3(s, s, s)), c: new THREE.Color().setHSL(0.2 + rnd() * 0.05, 0.42, 0.14 + v.y * 0.04 + rnd() * 0.06) }); } }
    }
    trunk.forEach(g => g.deleteAttribute('uv')); const tr = new THREE.Mesh(mergeGeometries(trunk), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })); tr.castShadow = tr.receiveShadow = true; this.scene.add(tr);
    const wind = this.wind, sway = (s: Shader) => { applyGI(s); s.uniforms.wt = wind; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float wt;').replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING\nvec3 ip=instanceMatrix[3].xyz; transformed.x+=sin(wt*1.7+ip.x*.6+ip.z*.4+position.y*3.)*.035*(position.y+.5); transformed.z+=cos(wt*1.3+ip.z*.7)*.025*(position.y+.5);\n#endif'); };
    const lm = new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.15 }); lm.onBeforeCompile = s => { sway(s); s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(normal*.35+mat3(viewMatrix)*vec3(0.,.9,0.)); nonPerturbedNormal=normal;'); };
    const card = new THREE.PlaneGeometry(1.3, 1.3); for (const l of cards.values()) { const im = new THREE.InstancedMesh(card, lm, l.length); l.forEach((x, i) => { im.setMatrixAt(i, x.m); im.setColorAt(i, x.c); }); im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); this.scene.add(im); }
    // 草：扫描草丛，按区块实例化以便裁剪
    const spots: [number, number][] = [], ray = new THREE.Vector3(), sky = new THREE.Vector3(); for (let i = 0; i < 60000 && spots.length < 12000; i++) { const x = (rnd() - 0.5) * 314, z = (rnd() - 0.5) * 314, core = Math.max(Math.abs(x), Math.abs(z)) < CORE; if (this.world.offRoad(x, z) < 0.4 || Math.hypot(x, z) < 22.3 || (core && (Math.hypot(x, z - 42) < 10.7 || Math.hypot(x, z + 42) < 9.8))) continue; const wall = !this.world.nav.isFree(x, z); if (Math.sin(x * 0.11) + Math.cos(z * 0.093 + 1) + rnd() * 1.7 > (wall ? -0.2 : 0.35) && this.world.sees(ray.set(x, 0.3, z), sky.set(x, 30, z))) spots.push([x, z]); }
    const tufts = flatten(this.assets.models.grass_medium_01, /small_b|tiny/).parts.sort((a, b) => a.geo.attributes.position.count - b.geo.attributes.position.count).slice(0, 7), C = 27; tufts.forEach((t, ti) => { t.geo.computeBoundingBox(); const c = t.geo.boundingBox!.getCenter(new THREE.Vector3()); t.geo.translate(-c.x, -t.geo.boundingBox!.min.y, -c.z); t.mat.onBeforeCompile = sway; t.mat.side = THREE.DoubleSide; const cells = new Map<string, [number, number][]>(); spots.forEach((p, i) => { if ((i % 5 === 0 ? 6 : i % 6) !== ti) return; const k = `${Math.floor(p[0] / C)},${Math.floor(p[1] / C)}`; cells.set(k, [...(cells.get(k) ?? []), p]); }); for (const l of cells.values()) { const g = new THREE.InstancedMesh(t.geo, t.mat, l.length * 2), m = new THREE.Matrix4(); l.flatMap(p => [p, [p[0] + (rnd() - 0.5) * 0.9, p[1] + (rnd() - 0.5) * 0.9] as [number, number]]).forEach(([x, z], i) => { const s = (ti === 6 ? 1.2 : 2.3) + rnd() * 1.2; g.setMatrixAt(i, m.compose(new THREE.Vector3(x, -0.01, z), q.setFromAxisAngle(up, rnd() * 6), new THREE.Vector3(s, s * (0.8 + rnd() * 0.5), s))); g.setColorAt(i, new THREE.Color().setHSL(0.13 + rnd() * 0.07, 0.35, 0.42 + rnd() * 0.2)); }); g.receiveShadow = true; g.computeBoundingSphere(); this.scene.add(g); this.near.push({ o: g, x: g.boundingSphere!.center.x, z: g.boundingSphere!.center.z, from: 0, to: 38 }); } });
  }

  // ---------- 海克斯核心 ----------
  private core() {
    const { x, z } = this.world.core, col = 0x66d9ff, mat = new THREE.ShaderMaterial({ transparent: true, uniforms: { t: { value: 0 } }, vertexShader: 'varying vec3 n,v,p; void main(){ p=position; vec4 w=modelViewMatrix*vec4(position,1.); n=normalize(normalMatrix*normal); v=normalize(-w.xyz); gl_Position=projectionMatrix*w; }', fragmentShader: 'varying vec3 n,v,p; uniform float t; void main(){ float f=pow(1.-abs(dot(n,v)),1.6); float b=.5+.5*sin(p.y*3.-t*2.4); vec3 c=mix(vec3(.10,.35,1.),vec3(.55,.95,1.),f)+vec3(.65,.35,1.)*b*.45; gl_FragColor=vec4(c*(1.1+f*1.6),.93); }' });
    const g = new THREE.OctahedronGeometry(1.15, 0).scale(1, 2.7, 1); this.crystal.add(new THREE.Mesh(g, mat)); this.crystal.position.set(x, 4.4, z); this.crystal.userData.mat = mat;
    for (let i = 0; i < 8; i++) { const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.2 + (i % 3) * 0.08, 0).scale(1, 2, 1), mat); s.position.set(Math.cos((i / 8) * 6.283) * (1.9 + (i % 2) * 0.4), Math.sin(i * 2.1) * 2, Math.sin((i / 8) * 6.283) * (1.9 + (i % 2) * 0.4)); this.shards.add(s); } this.crystal.add(this.shards);
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 0.7, 70, 24, 1, true), fade(col, 0.5)); this.beam.position.set(x, 40, z); this.scene.add(this.crystal, this.beam); 
  }
  // ---------- 远景：荒漠山体与雾中城市 ----------
  private far() {
    const rnd = seeded(11), rock: THREE.BufferGeometry[] = [], city: THREE.BufferGeometry[] = [], { sand } = this.assets.tex, uvs = (g: THREE.BufferGeometry, s: number) => { const P = g.attributes.position, N = g.attributes.normal, uv = new Float32Array(P.count * 2); for (let i = 0; i < P.count; i++) { const top = Math.abs(N.getY(i)) > 0.7; uv[i * 2] = (Math.abs(N.getX(i)) > Math.abs(N.getZ(i)) ? P.getZ(i) : P.getX(i)) * s; uv[i * 2 + 1] = (top ? P.getZ(i) : P.getY(i)) * s; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g; };
    const land = flat(new THREE.RingGeometry(HALF - 1, 1500, 96, 24).rotateX(-Math.PI / 2)), L = land.attributes.position; for (let i = 0; i < L.count; i++) { const x = L.getX(i), z = L.getZ(i), r = Math.hypot(x, z), k = Math.max(0, r - 260), n = Math.sin(x * 0.013 + 2) * Math.cos(z * 0.011) + 0.5 * Math.sin(x * 0.031 + z * 0.027) + 0.25 * Math.sin(x * 0.083 - z * 0.071); L.setY(i, -0.5 + Math.min(240, k * 0.24) * Math.max(0, n * 0.5 + 0.55) ** 2); } land.computeVertexNormals(); rock.push(uvs(paint(land, 0xb08a62), 0.03));
    for (let i = 0; i < 34; i++) { const a = rnd() * 6.283, r = 250 + rnd() * 190, h = 18 + rnd() * 62, w = 12 + rnd() * 16, d = 12 + rnd() * 16, g = flat(new THREE.BoxGeometry(w, h, d)); g.rotateY(rnd() * 0.6); g.translate(Math.cos(a) * r, h / 2 - 1, Math.sin(a) * r); city.push(uvs(paint(g, [0x8b8f92, 0x9a938a, 0x767d84][i % 3]), 1 / 14)); }
    const add = (l: THREE.BufferGeometry[], m: THREE.MeshStandardMaterial) => { const o = new THREE.Mesh(mergeGeometries(l), m); this.scene.add(o); }; const dull = (m: THREE.MeshStandardMaterial) => { m.onBeforeCompile = s => { applyGI(s); s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a=1.;').replace('irradiance = gE * (.8 + .3 * dot(gM, normalize(gN + vec3(0., .8, 0.))));', 'irradiance = vec3(1.2,1.35,1.8)*(.6+.4*gM.y);'); }; return m; };
    add(rock, dull(new THREE.MeshStandardMaterial({ map: sand.c, normalMap: sand.n, vertexColors: true, roughness: 1 }))); add(city, dull(new THREE.MeshStandardMaterial({ map: facadeTexture(), vertexColors: true, roughness: 0.6 })));
  }

  private minimap() {
    const S = 1280, k = S / (HALF * 2), c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!; g.fillStyle = '#26323dd8'; g.fillRect(0, 0, S, S); g.fillStyle = '#3d4c59'; for (const [x, z, w, d] of [] as number[][]) g.fillRect((x + HALF) * k, (z + HALF) * k, w * k, d * k);
    g.lineCap = 'round'; for (const r of this.world.roads) { g.strokeStyle = '#465663'; g.lineWidth = r.w * k; g.beginPath(); g.moveTo((r.a[0] + HALF) * k, (r.a[1] + HALF) * k); g.lineTo((r.b[0] + HALF) * k, (r.b[1] + HALF) * k); g.stroke(); } for (const r of this.world.rocks) { g.fillStyle = r.walk ? '#4a4a40' : '#5b5a52'; g.beginPath(); g.arc((r.x + HALF) * k, (r.z + HALF) * k, r.r * k * 0.95, 0, 7); g.fill(); } g.fillStyle = '#3f5a3c'; for (const t of this.world.trees) { g.beginPath(); g.arc((t.x + HALF) * k, (t.z + HALF) * k, 1.3 * k, 0, 7); g.fill(); }
    const list = this.world.parts.filter(p => p.m !== 'glow' && p.d[1] > 0.25).sort((a, b) => a.p[1] + a.d[1] / 2 - b.p[1] - b.d[1] / 2);
    for (const p of list) { const roof = p.p[1] > 3.6 && p.d[1] < 0.5; g.save(); g.translate((p.p[0] + HALF) * k, (p.p[2] + HALF) * k); g.fillStyle = roof ? '#55687799' : hex(new THREE.Color(p.c).lerp(new THREE.Color(0x9fb2c2), 0.55).getHex()); if (p.s === 'cyl') { g.beginPath(); g.arc(0, 0, p.d[0] * k, 0, 7); g.fill(); } else { const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...p.q), 'YXZ'); g.rotate(-e.y); g.fillRect((-p.d[0] / 2) * k, (-p.d[2] / 2) * k, p.d[0] * k, p.d[2] * k); } g.restore(); }
    return c;
  }

  update(dt: number, cam: THREE.Vector3) {
    if ((this.cullT -= dt) <= 0) { this.cullT = 0.2; for (const n of this.near) { const d = Math.hypot(n.x - cam.x, n.z - cam.z); n.o.visible = d >= n.from && d < n.to; } }
    this.t += dt; this.wind.value = this.t; const m = this.crystal.userData.mat as THREE.ShaderMaterial; m.uniforms.t.value = this.t; this.crystal.rotation.y = this.t * 0.35; this.crystal.position.y = 4.4 + Math.sin(this.t) * 0.15; this.shards.rotation.y = -this.t * 0.9;
    this.pads.forEach(p => { if (p.userData.y) { p.position.y = p.userData.y + ((this.t * 1.3) % 1) * 1.1; p.rotation.y = this.t * 2; p.scale.setScalar(1 - ((this.t * 1.3) % 1) * 0.6); } });
  }
}

/** 扫描材质：漆面上色、锈迹保留、棱角磨损、墙根积灰、雨水流痕 */
export function surfaceMaterial(a: Assets, kind: SurfaceId) {
  const t = a.tex[kind], bump: Partial<Record<SurfaceId, number>> = { concrete: 1.3, plaster: 1.1, container: 1, metal: 1, tread: 1.1, floor: 1.2 }, k = bump[kind] ?? 1, m = new THREE.MeshStandardMaterial({ map: t.c, normalMap: t.n, roughnessMap: t.r, metalnessMap: t.r, roughness: 1, metalness: kind === 'tread' ? 0.7 : kind === 'metal' ? 0.25 : kind === 'container' ? 0.1 : 0, vertexColors: true, normalScale: new THREE.Vector2(k, k) });
  const steel = kind === 'metal' || kind === 'container' || kind === 'tread'; m.customProgramCacheKey = () => `surface-${kind}`;
  m.onBeforeCompile = (s: Shader) => {
    applyGI(s); s.uniforms.dirt = { value: a.tex.sand.c };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aP,aH; varying vec3 vP,vH,vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP=aP; vH=aH; vW=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP,vH,vW; uniform sampler2D dirt; float gWear;').replace('#include <map_fragment>', `
      vec4 tx=texture2D(map,vMapUv); float big=texture2D(dirt,vW.xz*.05+vW.y*.031).g*2.2, fine=texture2D(dirt,vMapUv*1.7).g*2.2; vec3 q=max(vH-abs(vP),0.); float e=q.x+q.y+q.z-min(q.x,min(q.y,q.z))-max(q.x,max(q.y,q.z));
      ${kind === 'metal' ? 'tx.a=mix(1.,tx.a,smoothstep(1.02,1.35,big*.75+fine*.3)); vec3 clean=vec3(.45)*mix(.86,1.1,fine*.5); tx.rgb=mix(clean,tx.rgb,1.-tx.a);' : ''} vec3 c=mix(tx.rgb,tx.rgb*vColor.rgb*2.22,tx.a); gWear=1.-smoothstep(.004,${steel ? '.05' : '.035'},e-fine*${steel ? '.022' : '.014'}); c=mix(c,${steel ? 'mix(vec3(.16,.085,.05),vec3(.38,.37,.36),step(1.05,fine))' : 'c*1.25+.05'},gWear*.75);
      c*=mix(.74,1.1,clamp(big*.55,0.,1.)); float up=abs(normalize(cross(dFdx(vW),dFdy(vW))).y); float leak=smoothstep(.75,1.25,texture2D(dirt,vec2((vW.x+vW.z)*.55,vW.y*.018)).g*2.2)*(1.-up); c*=1.-leak*.3; float foot=smoothstep(.75,.0,vW.y-fine*.22)*(1.-up); c=mix(c,vec3(.20,.155,.105)*(.6+fine*.35),foot*.55); diffuseColor.rgb=c;`).replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+foot*.25+(big-1.)*.12-gWear*' + (steel ? '.15' : '0.') + ',.18,1.);').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=clamp(metalnessFactor+gWear*' + (steel ? '.45' : '0.') + ',0.,1.);');
  };
  return m;
}
/** 一簇叶片，用作树冠的透明卡片 */
function leafTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!, rnd = seeded(3); for (let i = 0; i < 70; i++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 100, x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r, l = 15 + rnd() * 13; g.save(); g.translate(x, y); g.rotate(a + (rnd() - 0.5) * 2); const v = 120 + rnd() * 90; g.fillStyle = `rgb(${v * 0.94},${v},${v * 0.8})`; g.beginPath(); g.ellipse(0, 0, l, l * 0.36, 0, 0, 7); g.fill(); g.strokeStyle = 'rgba(70,80,40,.5)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-l, 0); g.lineTo(l, 0); g.stroke(); g.restore(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function facadeTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!, rnd = seeded(9); g.fillStyle = '#b9b6b0'; g.fillRect(0, 0, 256, 256); for (let y = 0; y < 4; y++) for (let x = 0; x < 5; x++) { const v = 30 + rnd() * 50; g.fillStyle = `rgb(${v * 0.8},${v * 0.95},${v * 1.15})`; g.fillRect(x * 51 + 8, y * 64 + 14, 36, 36); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x * 51 + 8, y * 64 + 14, 36, 4); } const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

/** 向上渐隐的加色圆柱光效 */
export function fade(color: number, opacity: number) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(color) }, o: { value: opacity } }, vertexShader: 'varying float h; void main(){ h=uv.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying float h; uniform vec3 c; uniform float o; void main(){ float a=(1.-h)*(1.-h); gl_FragColor=vec4(c*a*o,1.); }' });
}
function seeded(s: number) { return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
function smoothCyl(g: THREE.BufferGeometry, top: number) { const P = g.attributes.position, No = g.attributes.normal; for (let i = 0; i < P.count; i++) if (Math.abs(No.getY(i)) < 0.3 && P.getY(i) <= top + 0.001) { const l = Math.hypot(P.getX(i), P.getZ(i)); if (l > 0) No.setXYZ(i, P.getX(i) / l, 0, P.getZ(i) / l); } }
