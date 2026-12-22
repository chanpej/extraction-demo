import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import './style.css';
import { ITEMS } from '../sim/items';
import type { Mode } from '../sim/config';
import type { Op, S2C } from '../sim/protocol';
import { World } from '../sim/world';
import { initAudio, listen, setHeat, setVolume, sfx } from './audio';
import { loadAssets, type Assets } from './assets';
import { Conn } from './conn';
import { ambientAt } from './gi';
import { Fx } from './fx';
import { $, Hud, show, text } from './hud';
import { Match, type Kit } from './match';
import { Menu, type Tab } from './menu';
import { setDetail } from './kit';
import { setLoot } from './loot';
import { FREE } from './moves';
import { makeBody, sculptAll, setPeople, type Body } from './people';
import { Post, type Quality } from './post';
import { Stage } from './scene';
import { saveSettings, settings, type Settings } from './settings';
import { ViewModel } from './viewmodel';

/** 集成显卡：从较低的画质起步，并减少贴图过滤 */
function weakGpu() { const gl = document.createElement('canvas').getContext('webgl2'), e = gl?.getExtension('WEBGL_debug_renderer_info'), n = gl && e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : ''; gl?.getExtension('WEBGL_lose_context')?.loseContext(); return /Intel(?!.*Arc)|Radeon\(TM\) Graphics|Vega|Mali|Adreno|SwiftShader|Basic Render/i.test(n); }

class App {
  private renderer: THREE.WebGLRenderer; private camera = new THREE.PerspectiveCamera(55, 1, 0.05, 700); private stage: Stage; private fx: Fx; private view: ViewModel; private hud = new Hud(); private post: Post; private conn: Conn; private menu = new Menu(); private kit: Kit;
  match: Match | null = null; private hero: Body | null = null; private heroId = ''; private heroSpin = 0; private showT = 2; private showN = 0; private t = 0; private dprK = 1; private slow = 0; private frames = 0; private fpsT = 0; private watching = false; private joinCode: string | null; private toastT = 0;

  constructor(canvas: HTMLCanvasElement, assets: Assets) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap; this.renderer.shadowMap.autoUpdate = false; this.renderer.autoClear = false; this.camera.rotation.order = 'YXZ';
    this.stage = new Stage(new World(), this.renderer, assets); this.fx = new Fx(this.stage.scene, this.stage.glow, this.stage.dot); this.view = new ViewModel(this.stage.scene.environment); this.post = new Post(this.renderer, assets.tex.sand.c); this.renderer.shadowMap.needsUpdate = true;
    this.joinCode = new URLSearchParams(location.search).get('room'); if (weakGpu()) { this.autoQ = this.baseQ = 'medium'; this.dprK = this.baseK = Math.min(1, Math.sqrt(1.02e6 / (innerWidth * innerHeight * Math.min(devicePixelRatio, 1) ** 2))); } this.applyQuality(); addEventListener('resize', () => this.resize()); this.events(); setVolume(settings.fx, settings.music);
    this.conn = new Conn(m => this.receive(m), (on, msg) => { text('net', msg); show('net', !on); if (!on && this.match) { this.match.dispose(); this.match = null; this.toMenu(); } }); this.kit = { stage: this.stage, fx: this.fx, view: this.view, hud: this.hud, camera: this.camera, canvas, conn: this.conn };
  }

  // ---------- 画质 ----------
  private applyQuality() { this.post.quality = settings.quality === 'auto' ? this.autoQ : settings.quality; this.stage.simpleFog(this.post.quality === 'low'); this.resize(); }
  private autoQ: Quality = 'high'; private baseQ: Quality = 'high'; private baseK = 1;
  private resize() { const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight), d = Math.min(devicePixelRatio, this.post.quality === 'high' ? 1.5 : 1) * (settings.quality === 'auto' ? this.dprK : 1); this.renderer.setPixelRatio(d); this.renderer.setSize(w, h, false); this.post.resize(w * d, h * d); for (const c of [this.camera, this.view.camera]) { c.aspect = w / h; c.updateProjectionMatrix(); } }
  /** 自动画质：持续掉帧时降一档；若帧率没有改善，说明瓶颈不在这里（例如浏览器限帧），就恢复原档并停止调整 */
  private avg = 0.016; private trial: { q: Quality; k: number; before: number; t: number } | null = null; private pinned = false;
  private adapt(dt: number) {
    if (settings.quality !== 'auto' || this.pinned || dt > 0.2 || document.hidden) return; this.avg += (dt - this.avg) * 0.03;
    if (this.trial) { if ((this.trial.t += dt) < 2.2) return; const t = this.trial; this.trial = null; if (this.avg > t.before * 0.88) { this.autoQ = t.q; this.dprK = t.k; this.pinned = true; this.applyQuality(); return; } }
    this.slow = this.avg > 0.0195 ? this.slow + dt : 0; if (this.slow < 2) return; this.slow = 0; const was = { q: this.autoQ, k: this.dprK };
    if (this.autoQ === 'high') this.autoQ = 'medium'; else if (this.dprK > 0.58) this.dprK -= 0.1; else if (this.autoQ === 'medium' && this.avg > 0.034) this.autoQ = 'low'; else return; this.trial = { ...was, before: this.avg, t: 0 }; this.applyQuality();
  }

  // ---------- 消息 ----------
  private toast(m: string) { const e = $('toast'); e.textContent = m; e.classList.add('on'); this.toastT = 2.8; }
  private receive(m: S2C) {
    const u = this.menu;
    switch (m.t) {
      case 'error': this.toast(m.m); sfx.deny(); return;
      case 'profile': { const first = !u.p; u.p = m.p; this.setHero(); if (first) { this.toMenu(); $('loading').classList.add('done'); setTimeout(() => $('loading').remove(), 700); if (this.joinCode && !this.match) { this.conn.send({ t: 'join', code: this.joinCode }); this.joinCode = null; } } u.render(); return; }
      case 'joined': u.room = m.kind === 'solo' ? null : { code: m.code, kind: m.kind }; u.lobby = null; u.tab = 'play'; if (m.kind !== 'solo') history.replaceState(null, '', this.link(m.code)); return;
      case 'left': u.room = null; u.lobby = null; history.replaceState(null, '', this.link('')); u.render(); return;
      case 'lobby': u.lobby = m; if (!this.match) u.render(); return;
      case 'start': this.match?.dispose(); this.watching = false; this.match = new Match(this.kit, m); this.match.onOver = o => { if (this.match!.drill) { this.endMatch(); return; } this.menu.result(o, this.match!.solo, !this.match!.solo && !!u.lobby?.members.some(x => !x.you && x.state === 'alive')); show('result', true); show('hud', false); }; $('tips').classList.toggle('hidden', (u.p?.raids ?? 9) > 3); this.match.onPause = v => { show('pause', v); if (v) { text('pauseT', this.match?.solo ? '已暂停' : '菜单（对局仍在进行）'); $('pauseSet').innerHTML = u.set(); } }; for (const i of ['menu', 'result', 'pause']) show(i, false); show('hud', true); if (Object.assign(window, {}) && import.meta.env.DEV) (window as unknown as Record<string, unknown>).__match = this.match; return;
      default: this.match?.receive(m);
    }
  }
  private link(code: string) { const q = new URLSearchParams(location.search); if (code) q.set('room', code); else q.delete('room'); const s = q.toString(); return location.pathname + (s ? `?${s}` : ''); }
  private toMenu() { for (const i of ['hud', 'result', 'pause', 'panel', 'choose']) show(i, false); show('menu', true); this.menu.render(); setHeat(0); }
  private endMatch() { this.match?.dispose(); this.match = null; this.watching = false; this.toMenu(); }

  // ---------- 界面事件 ----------
  private op(op: Op) { this.conn.send({ t: 'op', op }); }
  private opts(o: Partial<{ mode: Mode; bots: number; diff: number }>) { const l = this.menu.lobby; if (l) this.conn.send({ t: 'opts', o: { ...l.opts, ...o } }); }
  private act(a: string, d: DOMStringMap, right: boolean) {
    const c = this.conn, m = this.match, i = d.i ?? '', n = Number(i), u = this.menu;
    switch (a) {
      case 'tab': u.tab = i as Tab; u.render(); break; case 'hero': this.op({ k: 'hero', id: i as never }); break; case 'diff': u.setDiff(n); u.render(); break;
      case 'solo': c.send({ t: 'solo', diff: u.diff }); break; case 'drill': c.send({ t: 'solo', diff: u.diff, drill: true }); break; case 'quick': c.send({ t: 'quick' }); break; case 'create': c.send({ t: 'create' }); break; case 'leave': c.send({ t: 'leave' }); break; case 'start': c.send({ t: 'start' }); break; case 'mode': this.opts({ mode: i as Mode }); break; case 'bots': this.opts({ bots: n }); break; case 'rdiff': this.opts({ diff: n }); break;
      case 'copy': { const url = location.origin + location.pathname + `?room=${u.room?.code ?? ''}`; navigator.clipboard?.writeText(url).then(() => this.toast('邀请链接已复制'), () => prompt('复制这个链接发给朋友', url)) ?? prompt('复制这个链接发给朋友', url); break; }
      case 'rename': { const s = prompt('输入新的昵称（最多 12 个字）', u.p?.name ?? ''); if (s) this.op({ k: 'name', name: s }); break; }
      case 'stash': if (right) { sfx.pick(); this.op({ k: 'sell', i: n }); } else if (u.p && ITEMS[u.p.stash[n]]?.kind === 'loot') this.toast('这件物品只能出售（右键）'); else this.op({ k: 'equip', i: n }); break;
      case 'sellLoot': sfx.rare(); this.op({ k: 'sellLoot' }); break; case 'unequip': this.op({ k: 'unequip', slot: d.slot as never, i: n }); break; case 'buy': sfx.pick(); this.op({ k: 'buy', id: i }); break; case 'talent': sfx.level(); this.op({ k: 'talent', id: i as never }); break; case 'respec': this.op({ k: 'respec' }); break;
      case 'take': m?.take(Number(d.u)); break; case 'takeAll': m?.takeAll(); break; case 'bagItem': m?.bagItem(Number(d.u), right); break; case 'closeBag': m?.setOpen(false); break; case 'pick': m?.pick(n); break; case 'reroll': m?.reroll(); break; case 'resume': m?.pause(false); break; case 'quit': { const drill = m?.drill; m?.pause(false); c.send({ t: drill ? 'leave' : 'quit' }); break; }
      case 'back': { const solo = m?.solo; this.endMatch(); if (solo) c.send({ t: 'leave' }); break; } case 'again': this.endMatch(); c.send({ t: 'solo', diff: u.diff }); break; case 'watch': this.watching = true; show('result', false); this.toast('观战中 · 按 Esc 返回'); break;
    }
  }
  private events() {
    const find = (e: Event) => (e.target as HTMLElement).closest?.<HTMLElement>('[data-act]') ?? null;
    addEventListener('click', e => { initAudio(); const b = find(e); if (!b || (b as HTMLButtonElement).disabled) return; sfx.click(); this.act(b.dataset.act!, b.dataset, false); });
    addEventListener('contextmenu', e => { e.preventDefault(); const b = find(e); if (b && !(b as HTMLButtonElement).disabled && ['stash', 'bagItem'].includes(b.dataset.act!)) this.act(b.dataset.act!, b.dataset, true); });
    addEventListener('submit', e => { e.preventDefault(); const v = $<HTMLInputElement>('joinCode').value.trim(); if (v) this.conn.send({ t: 'join', code: v }); });
    addEventListener('input', e => { const t = e.target as HTMLInputElement, k = t.dataset?.set as keyof Settings | undefined; if (!k) return; const v = t.type === 'checkbox' ? t.checked : t.type === 'range' ? Number(t.value) : t.value; Object.assign(settings, { [k]: v }); saveSettings(); const o = t.parentElement!.querySelector('output'); if (o) o.textContent = k === 'fov' ? `${v}°` : k === 'fx' || k === 'music' ? `${Math.round(Number(v) * 100)}%` : Number(v).toFixed(2); if (k === 'quality') { this.autoQ = this.baseQ; this.dprK = this.baseK; this.pinned = false; this.trial = null; this.applyQuality(); } setVolume(settings.fx, settings.music); });
    addEventListener('keydown', e => { if (this.watching && e.code === 'Escape') { this.watching = false; show('result', true); } });
    $('view').addEventListener('mousemove', e => { if (!this.match && e.buttons & 1) this.heroSpin += e.movementX * 0.012; });
  }

  // ---------- 基地场景 ----------
  private readonly stand = new THREE.Vector3(-10.5, 0, 31);
  private setHero() { const p = this.menu.p; if (!p || this.heroId === p.hero) return; if (this.hero) { this.stage.scene.remove(this.hero.root); this.hero.dispose(); } this.hero = makeBody(p.hero); this.hero.root.position.copy(this.stand); this.stage.scene.add(this.hero.root); this.heroId = p.hero; this.hero.act('skill'); }
  /** 自动曝光：暗巷里瞳孔放大，灯下收缩 */
  meter(e: number) { return THREE.MathUtils.clamp(0.95 / (0.3 + e * 0.85), 0.8, 2.4); }
  frame(dt: number) {
    const m = this.match, vis = Math.min(dt, 0.05); this.t += vis; if (this.toastT > 0 && (this.toastT -= dt) <= 0) $('toast').classList.remove('on'); if (this.hero) this.hero.root.visible = !m;
    if (m) { m.frame(dt); this.post.hurt = this.hud.hurtK; this.post.mad = m.mad; this.post.punch = m.punch; } else {
      const p = this.stand, a = 2.45 + Math.sin(this.t * 0.16) * 0.05; this.camera.position.set(p.x + Math.sin(a) * 4.2, 1.2 + Math.sin(this.t * 0.4) * 0.03, p.z + Math.cos(a) * 4.2); this.camera.lookAt(p.x - Math.cos(a) * 0.42, 1.22, p.z + Math.sin(a) * 0.42); if (this.camera.fov !== 42) { this.camera.fov = 42; this.camera.updateProjectionMatrix(); } this.camera.updateMatrixWorld(); if ((this.showT -= vis) <= 0 && this.hero) { this.showT = 4 + Math.random() * 3; const h = this.heroId; if (h === 'warden' || h === 'rivet') this.hero.act('swing', this.showN++ % 3); else this.hero.act('cast'); } this.hero?.update(vis, { vx: 0, vz: 0, yaw: a + 0.3 + this.heroSpin, pitch: -0.04, air: false, hold: FREE }); const lamp = this.stage.torch; lamp.position.set(p.x + Math.sin(a + 0.8) * 2.2, 2.3, p.z + Math.cos(a + 0.8) * 2.2); lamp.intensity = 9 + Math.sin(this.t * 11) * 0.5; this.stage.update(vis, this.camera.position); this.fx.update(vis, innerHeight); this.post.hurt = this.post.mad = this.post.punch = 0; listen(0, 0, 0);
    }
    const g = ambientAt(this.camera.position), want = this.meter(g.e); this.post.exposure += (want - this.post.exposure) * (1 - Math.exp(-1.6 * dt)); this.post.time = this.t; // 自动曝光：进屋变亮、出门变暗
    const r = this.renderer; this.post.render(this.camera, () => r.render(this.stage.scene, this.camera), () => { r.render(this.stage.glow, this.camera); if (m && !$('hud').classList.contains('hidden')) { r.clearDepth(); r.render(this.view.scene, this.view.camera); } }); this.adapt(dt);
    this.frames++; if ((this.fpsT += dt) > 0.5) { show('fps', settings.fps); text('fps', `${Math.round(this.frames / this.fpsT)} FPS · ${this.post.quality}${this.dprK < 1 ? ` ${Math.round(this.dprK * 100)}%` : ''}`); this.frames = this.fpsT = 0; }
  }
}

async function boot() {
  const [assets] = await Promise.all([loadAssets(k => text('loadMsg', `正在翻阅卷宗 ${Math.round(k * 100)}%`), weakGpu() ? 2 : 8), RAPIER.init()]); const breath = () => new Promise<void>(r => setTimeout(r, 0)); text('loadMsg', '正在唤醒沉睡之物…'); setDetail(assets); setPeople(assets); setLoot(assets); await breath(); await sculptAll(breath); text('loadMsg', '雾正在升起…'); await breath(); const app = new App($<HTMLCanvasElement>('view'), assets); if (import.meta.env.DEV) { (window as unknown as Record<string, unknown>).__app = app; void import('./dev'); } // 仅开发模式，用于调试
  let last = performance.now(); const loop = (now: number) => { const dt = Math.max(0, (now - last) / 1000); last = now; app.frame(dt); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
}
boot().catch(e => { console.error(e); const l = document.getElementById('loadMsg'); if (l) l.textContent = `启动失败：${e instanceof Error ? e.message : e}`; });
