import * as THREE from 'three';

export type Quality = 'high' | 'medium' | 'low';
const quad = (frag: string, u: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: u, vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: `varying vec2 u; ${frag}` });

/** 轻量后期：抗锯齿目标 → 四分之一分辨率泛光 → 色调映射、暗角。低画质直接输出 */
export class Post {
  private hdr: THREE.WebGLRenderTarget | null = null; private a!: THREE.WebGLRenderTarget; private b!: THREE.WebGLRenderTarget; private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); private s = new THREE.Scene(); quality: Quality = 'high'; hurt = 0; zoom = 0; exposure = 1; time = 0;
  private bright = quad('uniform sampler2D t; uniform vec2 px; void main(){ vec3 c=vec3(0.); for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) c+=min(texture2D(t,u+vec2(x,y)*px).rgb,vec3(8.)); c/=9.; float l=max(c.r,max(c.g,c.b)); gl_FragColor=vec4(c*smoothstep(2.2,5.,l),1.); }', { t: { value: null }, px: { value: new THREE.Vector2() } });
  private blur = quad('uniform sampler2D t; uniform vec2 d; void main(){ vec3 c=texture2D(t,u).rgb*.227; c+=(texture2D(t,u+d*1.385).rgb+texture2D(t,u-d*1.385).rgb)*.316; c+=(texture2D(t,u+d*3.231).rgb+texture2D(t,u-d*3.231).rgb)*.0703; gl_FragColor=vec4(c,1.); }', { t: { value: null }, d: { value: new THREE.Vector2() } });
  private out = quad(`uniform sampler2D t,g; uniform float hurt,zoom,aa,ex,tm; uniform vec2 px; vec3 aces(vec3 v){ v=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*v; vec3 a=v*(v+.0245786)-.000090537, b=v*(.983729*v+.432951)+.238081; return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*(a/b),0.,1.); }
    float lu(vec3 c){ c=c/(1.+c); return dot(c,vec3(.299,.587,.114)); }
    vec3 fx(){ vec3 m=texture2D(t,u).rgb; if(aa<.5) return m; float a=lu(texture2D(t,u-px).rgb),b=lu(texture2D(t,u+vec2(px.x,-px.y)).rgb),c=lu(texture2D(t,u+vec2(-px.x,px.y)).rgb),d=lu(texture2D(t,u+px).rgb),e=lu(m),lo=min(e,min(min(a,b),min(c,d))),hi=max(e,max(max(a,b),max(c,d))); if(hi-lo<max(.03,hi*.12)) return m; vec2 v=vec2(-((a+b)-(c+d)),(a+c)-(b+d)); float r=1./(min(abs(v.x),abs(v.y))+max((a+b+c+d)*.03125,.0078)); v=clamp(v*r,-6.,6.)*px; vec3 p=.5*(texture2D(t,u+v*(-.1667)).rgb+texture2D(t,u+v*.1667).rgb), q=p*.5+.25*(texture2D(t,u-v*.5).rgb+texture2D(t,u+v*.5).rgb); float l=lu(q); return l<lo||l>hi?p:q; }
    void main(){ vec2 k=u-.5; vec3 c=fx()+texture2D(g,u).rgb*.4; c=aces(c*ex*2.1+.0035); float y=dot(c,vec3(.299,.587,.114)); c=mix(vec3(y),c,1.04); c+=mix(vec3(-.004,.002,.012),vec3(.012,.004,-.012),y)*.9; c+=(fract(sin(dot(gl_FragCoord.xy+tm*61.,vec2(12.9898,78.233)))*43758.5453)-.5)*.007*(1.-y*.6); float v=smoothstep(.95,.32,length(k*vec2(1.05,1.))); c*=mix(.72,1.,v); c=mix(c,c*vec3(1.1,.35,.3)+vec3(.1,0.,0.),hurt*(1.-v)); if(zoom>.5){ float r=length(k*vec2(1.78,1.)); c*=smoothstep(.47,.45,r); } gl_FragColor=vec4(pow(c,vec3(1./2.2)),1.); }`, { t: { value: null }, g: { value: null }, hurt: { value: 0 }, zoom: { value: 0 }, aa: { value: 0 }, ex: { value: 1 }, tm: { value: 0 }, px: { value: new THREE.Vector2() } });
  constructor(private r: THREE.WebGLRenderer) { this.s.add(this.q); this.q.frustumCulled = false; }
  resize(w: number, h: number) {
    this.hdr?.dispose(); this.a?.dispose(); this.b?.dispose(); if (this.quality === 'low') { this.hdr = null; return; } const pw = Math.max(2, Math.floor(w)), ph = Math.max(2, Math.floor(h)), hdr = { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat } as const, o = { ...hdr, depthBuffer: false }; // R11G11B10：带宽是半精度浮点的一半，集显上差别明显
    this.hdr = new THREE.WebGLRenderTarget(pw, ph, { ...hdr, samples: this.quality === 'high' ? 4 : 0 }); this.a = new THREE.WebGLRenderTarget(pw >> 2, ph >> 2, o); this.b = new THREE.WebGLRenderTarget(pw >> 2, ph >> 2, o);
  }
  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) { this.q.material = m; this.r.setRenderTarget(to); this.r.render(this.s, this.cam); }
  render(draw: () => void) {
    const r = this.r; if (!this.hdr) { r.setRenderTarget(null); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = this.exposure * 1.26; r.clear(); draw(); return; }
    r.toneMapping = THREE.NoToneMapping; r.setRenderTarget(this.hdr); r.clear(); draw(); const { width: w, height: h } = this.hdr, bw = this.a.width, bh = this.a.height;
    this.bright.uniforms.t.value = this.hdr.texture; this.bright.uniforms.px.value.set(1.3 / w, 1.3 / h); this.pass(this.bright, this.a); for (const s of this.quality === 'high' ? [1, 2.2, 4] : [1.2, 3]) { this.blur.uniforms.t.value = this.a.texture; this.blur.uniforms.d.value.set(s / bw, 0); this.pass(this.blur, this.b); this.blur.uniforms.t.value = this.b.texture; this.blur.uniforms.d.value.set(0, s / bh); this.pass(this.blur, this.a); }
    this.out.uniforms.t.value = this.hdr.texture; this.out.uniforms.g.value = this.a.texture; this.out.uniforms.hurt.value = this.hurt; this.out.uniforms.ex.value = this.exposure; this.out.uniforms.tm.value = this.time % 10; this.out.uniforms.aa.value = this.quality === 'high' ? 0 : 1; this.out.uniforms.px.value.set(1 / w, 1 / h); this.out.uniforms.zoom.value = this.zoom; this.pass(this.out, null);
  }
}
