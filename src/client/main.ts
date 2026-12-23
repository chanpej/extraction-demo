import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import './style.css';
import './ui.css';
import './item.css';
import { ITEMS } from '../sim/items';
import { HERO_IDS, MONSTER_IDS, type Mode } from '../sim/config';
import type { Op, S2C } from '../sim/protocol';
import { World } from '../sim/world';
import { initAudio, listen, setHeat, setVolume, sfx } from './audio';
import { loadAssets, type Assets } from './assets';
import { Conn } from './conn';
import { ambientAt } from './gi';
import { confirmed, holdable } from './guard';
import { Ears } from './ears';
import { Fx } from './fx';
import { $, Hud, show, text } from './hud';
import { Match, samples, type Kit } from './match';
import { Menu, atHome, type Tab } from './menu';
import { NameBox } from './name';
import { setOwner, setWorn, watchTips } from './item';
import { setDetail } from './kit';
import { setLoot } from './loot';
import { lodReady } from './lod';
import { FREE } from './moves';
import { unpackBodies } from './pack';
import { makeBody, RIM_K, RIM_S, setBodies, setPeople, type Body } from './people';
import { Post, type Quality } from './post';
import { Stage } from './scene';
import { saveSettings, settings, type Settings } from './settings';
import { ViewModel } from './viewmodel';

/** 集成显卡：从较低的画质起步，并减少贴图过滤 */
function weakGpu() { const gl = document.createElement('canvas').getContext('webgl2'), e = gl?.getExtension('WEBGL_debug_renderer_info'), n = gl && e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : ''; gl?.getExtension('WEBGL_lose_context')?.loseContext(); return /Intel(?!.*Arc)|Radeon\(TM\) Graphics|Vega|Mali|Adreno|SwiftShader|Basic Render/i.test(n); }

const KEYS = [['WASD','移动'],['Shift','疾跑'],['空格','跳跃'],['X','潜行'],['Q','位移'],['E','技能'],['R','大招'],['T','遗物'],['F','搜索'],['Tab','背包'],['M','地图'],['C','契约'],['H','急救包'],['G','镇定剂'],['- =','灵敏度']];
/** 点一下不会立刻生效的按钮，以及第二次点之前显示的话 */
const ASK: Record<string, string> = { sellLoot: '再点一次，全部卖掉', respec: '再点一次，重置学识' };

class App {
  private renderer: THREE.WebGLRenderer; private camera = new THREE.PerspectiveCamera(55, 1, 0.05, 700); private stage: Stage; private fx: Fx; private view: ViewModel; private hud = new Hud(); private post: Post; private conn: Conn; private menu = new Menu(); private kit: Kit;
  /** 每种角色留一个不上场的样本，着色器才不会被引擎回收 */ private warm: Body[]; private spare: ReturnType<typeof samples>;
  match: Match | null = null; private hero: Body | null = null; private heroId = ''; private heroSpin = 0; private showT = 2; private showN = 0; private t = 0; private dprK = 1; private frames = 0; private fpsT = 0; private watching = false; private joinCode: string | null; private toastT = 0;

  constructor(canvas: HTMLCanvasElement, assets: Assets) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap; this.renderer.shadowMap.autoUpdate = false; this.renderer.autoClear = false; this.camera.rotation.order = 'YXZ';
    this.stage = new Stage(new World(), this.renderer, assets, weakGpu()); this.fx = new Fx(this.stage.scene, this.stage.glow, this.stage.dot); this.view = new ViewModel(this.stage.env); this.post = new Post(this.renderer, assets.tex.sand.c);
    this.joinCode = new URLSearchParams(location.search).get('room') ?? this.recall(); if (weakGpu()) { this.autoQ = this.baseQ = 'medium'; this.dprK = this.baseK = Math.min(1, Math.sqrt(1.02e6 / (innerWidth * innerHeight * Math.min(devicePixelRatio, 1) ** 2))); } this.applyQuality(); this.warm = ([...HERO_IDS, ...MONSTER_IDS] as const).map(k => makeBody(k)); this.warm[0].setRim(true, true); /* 队友的蓝色描边也要提前编译 */ performance.mark('stage'); this.spare = samples(this.stage.dot); this.post.tone();  addEventListener('resize', () => this.resize()); this.events(); setVolume(settings.fx, settings.music);
    this.conn = new Conn(m => this.receive(m), (on, msg) => { text('net', msg); show('net', !on); if (!on && this.match) { this.match.dispose(); this.match = null; this.toMenu(); } }); this.kit = { ears: new Ears($<HTMLCanvasElement>('ears')), stage: this.stage, fx: this.fx, view: this.view, hud: this.hud, camera: this.camera, canvas, conn: this.conn };
  }

  /** 编译全部着色器并算好阴影；分步进行，载入画面不会卡死 */
  async prepare() { await this.stage.prime(this.renderer, [...this.warm.map(b => b.root), ...this.spare.solid], this.spare.glow, this.post.quality === 'low'); performance.mark('prime'); this.ready = true; for (const m of this.early.splice(0)) this.receive(m); }
  private ready = false; private early: S2C[] = [];

  // ---------- 画质 ----------
  private applyQuality() { this.post.quality = settings.quality === 'auto' ? this.autoQ : settings.quality; this.stage.simpleFog(this.post.quality === 'low'); this.resize(); }
  private autoQ: Quality = 'high'; private baseQ: Quality = 'high'; private baseK = 1;
  /** 画布保持屏幕分辨率，只缩放三维场景：文字和界面始终清晰，调整时也不会闪 */
  private resize() { const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight), d = Math.min(devicePixelRatio, this.post.quality === 'high' ? 1.5 : 1), k = settings.quality === 'auto' ? this.dprK : 1, low = this.post.quality === 'low' ? k : 1; this.renderer.setPixelRatio(d * low); this.renderer.setSize(w, h, false); this.post.resize(w * d * k, h * d * k); for (const c of [this.camera, this.view.camera]) { c.aspect = w / h; c.updateProjectionMatrix(); } }
  /** 自动画质：按显卡实际耗时估算合适的分辨率；没有显卡计时器时退回看帧率 */
  private avg = 0.016; private gpu = 0; private hold = 0; private bad = 0;
  private adapt(dt: number) {
    if (settings.quality !== 'auto' || dt > 0.2 || document.hidden) return; this.avg += (dt - this.avg) * 0.04; const g = this.post.gpuTime(); if (g > 0) this.gpu += (g - this.gpu) * (this.gpu ? 0.06 : 1); if ((this.hold -= dt) > 0) return;
    const late = this.avg > 0.0185, cost = this.gpu || (late ? this.avg * 900 : 10), k = this.dprK; if (late ? cost < 11 : cost > 9 || k >= this.topK) { this.bad = 0; return; } // 不掉帧就不动；掉帧但显卡不忙，降分辨率也没用
    if (late) { let n = Math.max(0.6, k * Math.sqrt(10.5 / cost)); if (k - n < 0.04) return; if (this.autoQ === 'high') { this.autoQ = 'medium'; n = Math.min(1, k); } else if (k <= 0.62 && cost > 22 && ++this.bad > 3) this.autoQ = 'low'; this.dprK = Math.max(k - 0.12, n); this.hold = 1.6; } else { this.dprK = Math.min(this.topK, k + 0.05); this.hold = 5; } this.gpu = 0; this.applyQuality();
  }
  private get topK() { return this.autoQ === 'high' ? 1 : Math.max(this.baseK, 0.85); }

  // ---------- 消息 ----------
  private toast(m: string) { const e = $('toast'); e.textContent = m; e.classList.add('on'); this.toastT = m.length > 24 ? 5.5 : 2.8; }
  private receive(m: S2C) {
    if (!this.ready) { this.early.push(m); return; } // 场景还没准备好，先存着
    const u = this.menu;
    switch (m.t) {
      case 'error': this.toast(m.m); sfx.deny(); return;
      case 'profile': { const first = !u.p; u.p = m.p; setOwner(m.p); if (!this.match) setWorn(m.p.load); this.setHero(); if (first) { this.toMenu(); $('loading').classList.add('done'); performance.mark('ready'); setTimeout(() => $('loading').remove(), 700); if (this.joinCode && !this.match) { const code = this.joinCode; this.joinCode = null; this.recall(''); this.names.first(m.p.name, () => this.conn.send({ t: 'join', code })); } } u.render(); return; }
      case 'joined': u.room = m.kind === 'solo' ? null : { code: m.code, kind: m.kind }; u.lobby = null; u.tab = m.kind === 'solo' ? 'play' : 'net'; if (m.kind !== 'solo') this.conn.send({ t: 'rooms' }); if (m.kind !== 'solo') { history.replaceState(null, '', this.link(m.code)); this.recall(m.code); } return;
      case 'left': this.recall(''); u.room = null; u.lobby = null; history.replaceState(null, '', this.link('')); u.render(); return;
      case 'rooms': u.rooms = m; if (!this.match && u.tab === 'net') u.render(); return;
      case 'lobby': u.lobby = m; if (!this.match) u.render(); return;
      case 'start': this.names.close(); this.match?.dispose(); this.watching = false; this.match = new Match(this.kit, m); this.match.onOver = o => { if (this.match!.drill) { this.endMatch(); return; } this.menu.result(o, this.match!.solo, !this.match!.solo && !!u.lobby?.members.some(x => !x.you && x.state === 'alive')); show('result', true); show('hud', false); }; $('tips').classList.toggle('hidden', (u.p?.raids ?? 9) > 3); this.match.onPause = v => { show('pause', v); if (v) { const m = this.match!; text('pauseT', m.solo ? '已暂停' : '对局仍在进行'); $('quitBtn').innerHTML = m.drill ? '<b>离开训练场</b><small>按住 1 秒</small>' : '<b>放弃行动</b><small>按住 1 秒 · 携带的一切都会丢失</small>'; $('pauseKeys').innerHTML = KEYS.map(([k, n]) => `<span>${k.split(' ').map(x => `<kbd class="cap">${x}</kbd>`).join('')}</span><span>${n}</span>`).join(''); $('pauseSet').innerHTML = u.set(); } }; for (const i of ['menu', 'result', 'pause']) show(i, false); show('hud', true); if (Object.assign(window, {}) && import.meta.env.DEV) (window as unknown as Record<string, unknown>).__match = this.match; return;
      default: this.match?.receive(m);
    }
  }
  /** 记住所在的房间，刷新网页后自动回去 */
  private recall(code?: string) { try { if (code) sessionStorage.setItem('fog-harbor-room', code); else if (code === '') sessionStorage.removeItem('fog-harbor-room'); return sessionStorage.getItem('fog-harbor-room'); } catch { return null; } }
  private link(code: string) { const q = new URLSearchParams(location.search); if (code && !atHome()) q.set('room', code); /* 主机的地址栏是 localhost，带上房间号会被误当成邀请链接 */ else q.delete('room'); const s = q.toString(); return location.pathname + (s ? `?${s}` : ''); }
  private toMenu() { for (const i of ['hud', 'result', 'pause', 'panel', 'choose']) show(i, false); show('menu', true); this.menu.render(); setHeat(0); }
  private endMatch() { this.match?.dispose(); this.match = null; this.watching = false; if (this.menu.p) setWorn(this.menu.p.load); this.toMenu(); }

  // ---------- 界面事件 ----------
  /** 用局域网地址打开时没有剪贴板接口，退回到旧办法 */
  private copy(s: string, ok: string) { const old = () => { const t = document.createElement('textarea'); t.value = s; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select(); const done = document.execCommand('copy'); t.remove(); if (done) this.toast(ok); else prompt('复制下面的内容', s); }; if (navigator.clipboard) navigator.clipboard.writeText(s).then(() => this.toast(ok), old); else old(); }
  private readonly names = new NameBox(name => this.op({ k: 'name', name }), m => { this.toast(m); sfx.deny(); });
  private op(op: Op) { this.conn.send({ t: 'op', op }); }
  private opts(o: Partial<{ mode: Mode; bots: number; diff: number; open: boolean }>) { const l = this.menu.lobby; if (l) this.conn.send({ t: 'opts', o: { ...l.opts, ...o } }); }
  private act(a: string, d: DOMStringMap, right: boolean) {
    const c = this.conn, m = this.match, i = d.i ?? '', n = Number(i), u = this.menu;
    switch (a) {
      case 'tab': u.tab = i as Tab; if (i === 'net') c.send({ t: 'rooms' }); u.render(); break; case 'enter': this.names.first(u.p?.name, () => c.send({ t: 'join', code: i })); break; case 'side': c.send({ t: 'side', n }); break; case 'open': this.opts({ open: i === '1' }); break; case 'copyUrl': this.copy(i, '网址已复制，发给朋友吧'); break; case 'hero': this.op({ k: 'hero', id: i as never }); break; case 'diff': u.setDiff(n); u.render(); break;
      case 'solo': c.send({ t: 'solo', diff: u.diff, mate: u.mate || null }); break; case 'mate': u.setMate(i as never); u.render(); break; case 'drill': c.send({ t: 'solo', diff: u.diff, drill: true }); break; case 'quick': this.names.first(u.p?.name, () => c.send({ t: 'quick' })); break; case 'create': this.names.first(u.p?.name, () => c.send({ t: 'create' })); break; case 'leave': c.send({ t: 'leave' }); break; case 'start': c.send({ t: 'start' }); break; case 'mode': this.opts({ mode: i as Mode }); break; case 'bots': this.opts({ bots: n }); break; case 'rdiff': this.opts({ diff: n }); break;
      case 'copy': { const url = u.invites()[0]; if (url) this.copy(url, `已复制 ${url}`); else { c.send({ t: 'rooms' }); this.toast(!u.rooms ? '还在获取地址，请再点一次' : u.rooms.open ? '没找到这台电脑的局域网地址，请检查 Wi-Fi 或网线是否连好' : '现在连着的服务器只允许本机进入，多半是旧窗口还开着。请关掉所有黑色窗口，重新双击 start-game.cmd'); sfx.deny(); } break; }
      case 'rename': this.names.open(u.p?.name); break; case 'dice': this.names.dice(); break; case 'nameSkip': this.names.skip(); break;
      case 'stash': if (right) { sfx.pick(); this.op({ k: 'sell', i: n }); } else if (u.p && ITEMS[u.p.stash[n]]?.kind === 'loot') { this.toast('财物不能装备，只能卖钱或升级设施'); sfx.deny(); } else this.op({ k: 'equip', i: n }); break;
      case 'auto': sfx.pick(); this.op({ k: 'auto' }); break; case 'strip': this.op({ k: 'strip' }); break; case 'build': sfx.level(); this.op({ k: 'build', id: i as never }); break; case 'craft': sfx.level(); this.op({ k: 'craft', id: i }); break; case 'deal': sfx.pick(); this.op({ k: 'deal', i: n }); break; case 'claim': sfx.rare(); this.op({ k: 'claim', id: i as never }); break;
      case 'sellLoot': sfx.rare(); this.op({ k: 'sellLoot' }); break; case 'unequip': this.op({ k: 'unequip', slot: d.slot as never, i: n }); break; case 'buy': sfx.pick(); this.op({ k: 'buy', id: i }); break; case 'talent': sfx.level(); this.op({ k: 'talent', id: i as never }); break; case 'respec': this.op({ k: 'respec' }); break;
      case 'take': m?.take(Number(d.u)); break; case 'takeAll': m?.takeAll(); break; case 'bagItem': m?.bagItem(Number(d.u), right); break; case 'closeBag': m?.setOpen(false); break; case 'pick': m?.pick(n); break; case 'reroll': m?.reroll(); break; case 'resume': m?.pause(false); break; case 'quit': { const drill = m?.drill; m?.pause(false); c.send({ t: drill ? 'leave' : 'quit' }); break; }
      case 'back': { const solo = m?.solo; this.endMatch(); if (solo) c.send({ t: 'leave' }); break; } case 'again': this.endMatch(); c.send({ t: 'solo', diff: u.diff, mate: u.mate || null }); break; case 'watch': this.watching = true; show('result', false); this.toast('观战中 · 按 Esc 返回'); break;
    }
  }
  private events() {
    watchTips();
    holdable($('quitBtn'), () => this.act('quit', {}, false)); if (import.meta.env.PROD) addEventListener('beforeunload', e => { if (this.match?.risky) e.preventDefault(); }); for (const k of ['mousedown', 'mouseup'] as const) addEventListener(k, e => { if (e.button > 2) e.preventDefault(); }); // 鼠标侧键不要触发网页后退
    setInterval(() => { if (!this.match && this.menu.tab === 'net' && !this.menu.room && !document.hidden) this.conn.send({ t: 'rooms' }); }, 1500);
    const find = (e: Event) => (e.target as HTMLElement).closest?.<HTMLElement>('[data-act]') ?? null;
    addEventListener('click', e => { initAudio(); const b = find(e); if (!b || (b as HTMLButtonElement).disabled || b.dataset.act === 'quit') return; sfx.click(); const ask = ASK[b.dataset.act!]; if (ask && !confirmed(b, ask)) return; this.act(b.dataset.act!, b.dataset, false); });
    addEventListener('contextmenu', e => { e.preventDefault(); const b = find(e); if (b && !(b as HTMLButtonElement).disabled && ['stash', 'bagItem'].includes(b.dataset.act!) && confirmed(b, b.dataset.act === 'stash' ? '再按一次右键出售' : '再按一次右键丢弃')) this.act(b.dataset.act!, b.dataset, true); });
    addEventListener('submit', e => { e.preventDefault(); if ((e.target as HTMLElement).id === 'nameForm') { sfx.click(); this.names.submit(); return; } const v = $<HTMLInputElement>('joinCode').value.trim(); if (v.length !== 4) this.toast('房间号是 4 位字母或数字'); else this.names.first(this.menu.p?.name, () => this.conn.send({ t: 'join', code: v })); });
    addEventListener('input', e => { const t = e.target as HTMLInputElement, k = t.dataset?.set as keyof Settings | undefined; if (!k) return; let v: string | number | boolean = t.type === 'checkbox' ? t.checked : t.type === 'range' || t.type === 'number' ? Number(t.value) : t.value; if (k === 'sens') { if (!t.value || !(Number(v) > 0)) return; v = Math.min(5, Math.max(0.05, Number(v))); t.closest('label')!.querySelectorAll<HTMLInputElement>('input').forEach(x => { if (x !== t) x.value = String(v); }); } Object.assign(settings, { [k]: v }); saveSettings(); const o = t.parentElement!.querySelector('output'); if (o) o.textContent = k === 'fov' ? `${v}°` : (k === 'bob' || k === 'rim') && !v ? '关' : k === 'fx' || k === 'music' || k === 'bob' || k === 'rim' ? `${Math.round(Number(v) * 100)}%` : Number(v).toFixed(2); if (k === 'quality') { this.autoQ = this.baseQ; this.dprK = this.baseK; this.gpu = 0; this.applyQuality(); } setVolume(settings.fx, settings.music); });
    addEventListener('keydown', e => { if (e.code === 'Escape' && this.names.on && !e.isComposing) { this.names.skip(); return; } if (this.watching && e.code === 'Escape') { this.watching = false; show('result', true); } });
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
      const p = this.stand, a = 2.45 + Math.sin(this.t * 0.16) * 0.05; this.camera.position.set(p.x + Math.sin(a) * 4.2, 1.2 + Math.sin(this.t * 0.4) * 0.03, p.z + Math.cos(a) * 4.2); this.camera.lookAt(p.x - Math.cos(a) * 0.42, 1.22, p.z + Math.sin(a) * 0.42); if (this.camera.fov !== 42) { this.camera.fov = 42; this.camera.updateProjectionMatrix(); } this.camera.updateMatrixWorld(); if ((this.showT -= vis) <= 0 && this.hero) { this.showT = 4 + Math.random() * 3; const h = this.heroId; if (h === 'warden' || h === 'rivet') this.hero.act('swing', this.showN++ % 3); else this.hero.act('cast'); } this.hero?.update(vis, { vx: 0, vz: 0, yaw: a + 0.3 + this.heroSpin, pitch: -0.04, air: false, hold: FREE }); const lamp = this.stage.torch; lamp.position.set(p.x + Math.sin(a + 0.8) * 2.2, 2.3, p.z + Math.cos(a + 0.8) * 2.2); lamp.intensity = 9 + Math.sin(this.t * 11) * 0.5; this.stage.update(vis, this.camera); this.fx.update(vis, innerHeight); this.post.hurt = this.post.mad = this.post.punch = 0; listen(0, 0, 0);
    }
    const g = ambientAt(this.camera.position), want = this.meter(g.e); this.post.exposure += (want - this.post.exposure) * (1 - Math.exp(-1.6 * dt)); this.post.time = this.t; RIM_K.value = 1 / this.post.exposure; RIM_S.value = settings.rim; // 自动曝光：进屋变亮、出门变暗；描边不受影响
    const r = this.renderer; this.post.render(this.camera, () => r.render(this.stage.scene, this.camera), () => { r.render(this.stage.glow, this.camera); if (m && !$('hud').classList.contains('hidden')) { r.clearDepth(); r.render(this.view.scene, this.view.camera); } }); this.adapt(dt);
    this.frames++; if ((this.fpsT += dt) > 0.5) { show('fps', settings.fps); text('fps', `${Math.round(this.frames / this.fpsT)} FPS · ${this.post.quality}${this.dprK < 1 ? ` ${Math.round(this.dprK * 100)}%` : ''}`); this.frames = this.fpsT = 0; }
  }
}

async function boot() {
  const [assets] = await Promise.all([loadAssets(k => text('loadMsg', `正在翻阅卷宗 ${Math.round(k * 100)}%`), weakGpu() ? 2 : 8), RAPIER.init()]); const breath = () => new Promise<void>(r => setTimeout(r, 0)); performance.mark('assets'); text('loadMsg', '正在唤醒沉睡之物…'); setDetail(assets); setPeople(assets); setLoot(assets); await breath(); await lodReady(); const b = unpackBodies(assets.bodies); setBodies(b.bones, b.shapes); performance.mark('sculpt'); text('loadMsg', '雾正在升起…'); await breath(); const app = new App($<HTMLCanvasElement>('view'), assets); await breath(); await app.prepare(); if (import.meta.env.DEV) { (window as unknown as Record<string, unknown>).__app = app; void import('./dev'); } // 仅开发模式，用于调试
  let last = performance.now(); const loop = (now: number) => { const dt = Math.max(0, (now - last) / 1000); last = now; app.frame(dt); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
}
boot().catch(e => { console.error(e); const l = document.getElementById('loadMsg'); if (l) l.textContent = `启动失败：${e instanceof Error ? e.message : e}`; });
