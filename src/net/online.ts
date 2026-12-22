import * as THREE from 'three';
import { ITEMS, PLAYER, PVP, RAID, RARITY_COLOR, WEAPONS } from '../config';
import { initAudio, sfx } from '../audio';
import type { Game } from '../game';
import { TIER_COLOR, aimedBox, boxMesh } from '../lootbox';
import { buildRobot, rayBody } from '../robot';
import type { HudView } from '../ui';
import { BTN, Fighter, STEP, differs, type Cmd, type FighterState } from './fighter';
import type { BoxInfo, C2S, Item, MemberInfo, S2C, Score, V3 } from './protocol';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const vec = (v: V3) => new THREE.Vector3(...v);
const NADE_GEO = new THREE.SphereGeometry(0.16, 10, 8), NADE_MAT = new THREE.MeshBasicMaterial({ color: 0x55e6ff });

/** 其他玩家：按服务器快照插值，比实际晚 PVP.interp 毫秒 */
class Avatar {
  readonly bot: ReturnType<typeof buildRobot>; readonly pos = new THREE.Vector3();
  private buf: { ts: number; p: THREE.Vector3; a: number; b: number }[] = []; private walk = 0; private foot = 0;
  constructor(readonly id: number, color: number, private scene: THREE.Scene) { this.bot = buildRobot(color); this.bot.group.visible = false; scene.add(this.bot.group); }
  push(ts: number, x: number, y: number, z: number, a: number, b: number) { this.buf.push({ ts, p: new THREE.Vector3(x, y, z), a, b }); if (this.buf.length > 40) this.buf.shift(); }
  update(ts: number, dt: number, ear: THREE.Vector3) {
    const b = this.buf; if (!b.length) return;
    while (b.length > 2 && b[1].ts <= ts) b.shift();
    const s = b[0], e = b[1] ?? s, k = e === s ? 1 : THREE.MathUtils.clamp((ts - s.ts) / (e.ts - s.ts), 0, 1), old = this.pos.clone();
    this.pos.lerpVectors(s.p, e.p, k); const da = Math.atan2(Math.sin(e.a - s.a), Math.cos(e.a - s.a)), g = this.bot.group;
    g.position.copy(this.pos); g.rotation.y = s.a + da * k + Math.PI; this.bot.aim.rotation.x = -(s.b + (e.b - s.b) * k);
    const moved = g.visible ? Math.hypot(this.pos.x - old.x, this.pos.z - old.z) : 0, air = Math.abs(this.pos.y - old.y) > 0.03; g.visible = true;
    this.walk += moved * 2.4; const sw = moved > 0.2 * dt ? Math.sin(this.walk) * 0.6 : 0; this.bot.legs[0].rotation.x = sw; this.bot.legs[1].rotation.x = -sw;
    if (!air && (this.foot += moved) > 2.2) { this.foot = 0; sfx.step(this.pos.distanceTo(ear)); }
  }
  dispose() { this.scene.remove(this.bot.group); this.bot.mats.forEach(m => m.dispose()); }
}
interface ClientBox { id: number; name: string; pos: THREE.Vector3; mesh: THREE.Group; light: THREE.MeshBasicMaterial; tier: number; empty: boolean }
interface Pending { c: Cmd; s: FighterState }

export class Online implements HudView {
  readonly online = true; readonly level = 1; readonly xp = 0; readonly pending = 0; readonly threat = 0;
  phase: 'connect' | 'lobby' | 'count' | 'play' | 'over' = 'connect';
  private ws: WebSocket; private fighter: Fighter; private abort = new AbortController(); private closed = false; private lag: number;
  private myId = 0; private code = ''; private members: MemberInfo[] = []; private avatars = new Map<number, Avatar>(); private boxes: ClientBox[] = [];
  private beacons: THREE.Group[] = []; private ext: { x: number; z: number }[] = []; private nades = new Map<number, { mesh: THREE.Mesh; vel: THREE.Vector3; life: number }>();
  private items: Item[] = []; private seen: Item[] = []; bagCap: number = PLAYER.bag; openBox: HudView['openBox'] = null; panelOpen = false;
  private yaw = 0; private pitch = 0; private keys = new Set<string>(); private bits = 0; private firing = false; private aiming = false; private free = false; private want = 0; private paused = false;
  private q = 0; private acc = 0; private hist: Pending[] = []; private prev = new THREE.Vector3(); private err = new THREE.Vector3(); private shake = 0;
  private offset: number | null = null; private rtt = 0; private pingT = 0; private wait = 0;
  timeLeft = 0; kills = 0; extractT = 0; corrections = 0;

  constructor(private game: Game, name: string, code: string, private onExit: (msg: string) => void) {
    game.enterOnline(); game.ui.bind(this); initAudio();
    this.fighter = new Fighter(game.world, game.player);
    this.lag = import.meta.env.DEV ? Math.max(0, Number(new URLSearchParams(location.search).get('lag')) || 0) : 0; // 开发用：模拟单程延迟（毫秒）
    this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    this.ws.onopen = () => this.send({ t: 'join', name, code });
    this.ws.onmessage = e => { const m = JSON.parse(e.data) as S2C; if (this.lag) setTimeout(() => this.receive(m), this.lag); else this.receive(m); };
    this.ws.onclose = () => this.exit('与服务器的连接已断开');
    this.input(); this.message('正在连接…');
  }
  // ---------- HudView ----------
  get player() { return this.game.player; }
  get weapon() { return this.fighter.ammo[this.fighter.wi]; }
  get wi() { return this.fighter.wi; }
  get reloadT() { return this.fighter.reloadT; }
  get bag() { return this.items.map(i => i[1]); }
  get bagUsed() { return this.items.reduce((s, i) => s + ITEMS[i[1]].size, 0); }
  get extractK() { return this.extractT / RAID.extractHold; }
  get crossGap() { return 4 + (this.fighter.spread() * innerHeight) / 2 / Math.tan((this.game.camera.fov * Math.PI) / 360); }
  get status() { return `击杀 ${this.kills} · 场上 ${this.avatars.size + 1} 人 · ${Math.round(this.rtt)} ms`; }
  take(i: number) { const it = this.seen[i]; if (it) this.send({ t: 'take', u: it[0] }); }
  useBagItem(i: number) { const it = this.items[i]; if (it) this.send({ t: 'put', u: it[0] }); }
  closePanel() { if (this.openBox) this.send({ t: 'close' }); this.shut(); if (this.phase === 'play') this.lock(); }
  resume() { this.paused = false; this.game.ui.pause(false); this.lock(); }
  quit() { this.paused = false; this.game.ui.pause(false); this.send({ t: 'quit' }); }
  leaveResult() { this.clearField(); this.phase = 'lobby'; this.game.ui.screen('online'); this.renderLobby(); }

  // ---------- 网络 ----------
  private send(m: C2S) {
    const go = () => { if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); };
    if (this.lag) setTimeout(go, this.lag); else go();
  }
  leave() { this.send({ t: 'leave' }); this.exit(''); }
  private exit(msg: string) {
    if (this.closed) return; this.closed = true; this.abort.abort(); this.clearField(); this.ws.onclose = null; setTimeout(() => this.ws.close(), this.lag + 50);
    if (document.pointerLockElement) document.exitPointerLock(); this.onExit(msg);
  }
  private get serverNow() { return performance.now() + (this.offset ?? 0); }
  private get renderTime() { return this.serverNow - PVP.interp; }
  private receive(m: S2C) {
    if (this.closed) return;
    const g = this.game, ui = g.ui;
    switch (m.t) {
      case 'error': this.exit(m.m); break;
      case 'pong': this.rtt = this.rtt ? this.rtt * 0.8 + (performance.now() - m.c) * 0.2 : performance.now() - m.c; break;
      case 'joined': this.myId = m.id; this.code = m.code; this.phase = 'lobby'; history.replaceState(null, '', this.link()); this.message(''); break;
      case 'lobby': this.members = m.members; this.lobbyInfo = m; this.renderLobby(); break;
      case 'start': this.begin(m); break;
      case 'go': this.phase = 'play'; this.acc = 0; this.offset = null; ui.toast('行动开始！搜刮、交战、撤离', '#7fe9ff'); sfx.ult(); break;
      case 's': this.snapshot(m); break;
      case 'bag': {
        const had = new Set(this.items.map(i => i[0])); for (const [u, id] of m.items) if (!had.has(u) && this.phase === 'play') { sfx.pick(); ui.toast(`+ ${ITEMS[id].name}`, RARITY_COLOR[ITEMS[id].rarity]); }
        this.items = m.items; this.bagCap = m.cap; ui.panel(); break;
      }
      case 'box': if (this.phase !== 'play') break; this.seen = m.items; if (!this.panelOpen) this.showPanel(); this.openBox = { name: m.name, items: [...m.items.map(i => i[1]), ...Array<string>(m.hidden).fill('scrap')], revealed: m.items.length }; ui.panel(); break;
      case 'shut': this.closePanel(); break;
      case 'boxAdd': this.addBox(m.b); break;
      case 'boxSet': { const b = this.boxes.find(x => x.id === m.id); if (b) { b.empty = m.empty; b.light.color.setHex(m.empty ? 0x39424c : TIER_COLOR[b.tier]); } break; }
      case 'shot': {
        const a = this.avatars.get(m.id), from = vec(m.o); if (a) from.copy(a.pos).add(new THREE.Vector3(-Math.sin(a.bot.group.rotation.y + Math.PI), 1.15, -Math.cos(a.bot.group.rotation.y + Math.PI)));
        m.e.forEach(e => { g.fx.tracer(from, vec(e), 0xff9a6a); g.fx.sparks(vec(e), 0xfff0c0, 1, 2); }); sfx.enemy(from.distanceTo(this.player.pos)); break;
      }
      case 'hit': ui.hit(m.head, m.kill); m.kill ? sfx.kill() : m.head ? sfx.head() : sfx.hit(); break;
      case 'hurt': { const d = vec(m.p).sub(this.player.pos); ui.hurt(this.yaw - Math.atan2(-d.x, -d.z)); sfx.hurt(); this.shake = 0.25; break; }
      case 'nade': { const mesh = new THREE.Mesh(NADE_GEO, NADE_MAT); mesh.position.copy(vec(m.p)); g.scene.add(mesh); this.nades.set(m.n, { mesh, vel: vec(m.v), life: 4 }); break; }
      case 'boom': this.dropNade(m.n); g.fx.blast(vec(m.p), PLAYER.grenadeRadius, 0x55e6ff); sfx.boom(); break;
      case 'gone': {
        const a = this.avatars.get(m.id); this.avatars.delete(m.id); a?.dispose(); const at = vec(m.p).setY(m.p[1] + 1);
        g.fx.blast(at, 1.4, m.how === 'dead' ? 0xffa050 : 0x4dffa6); ui.toast(m.msg, m.how === 'dead' ? '#ff9d7a' : '#8dffc6'); break;
      }
      case 'note': ui.toast(m.m, m.c); break;
      case 'over': this.phase = 'over'; this.shut(); this.paused = false; this.release(); if (document.pointerLockElement) document.exitPointerLock(); m.win ? sfx.win() : sfx.lose(); ui.result(m.win, m.reason, m.items, m.kills, m.time); ui.screen('result'); break;
    }
  }
  private begin(m: Extract<S2C, { t: 'start' }>) {
    const g = this.game; this.clearField(); this.phase = 'count'; this.wait = m.wait;
    this.fighter.reset(m.x, m.z); this.yaw = this.player.yaw; this.pitch = 0; this.prev.copy(this.player.pos); this.err.set(0, 0, 0);
    this.q = this.acc = this.kills = this.extractT = this.want = this.corrections = 0; this.hist = []; this.offset = null; this.timeLeft = PVP.time;
    m.boxes.forEach(b => this.addBox(b)); this.ext = m.ext; this.beacons = m.ext.map(p => g.beacon(p)); g.renderer.shadowMap.needsUpdate = true;
    for (const x of this.members) if (x.id !== this.myId) this.avatars.set(x.id, new Avatar(x.id, x.color, g.scene));
    g.view.select(0); g.ui.setMarkers(m.ext.length); g.ui.screen('hud'); this.lock();
  }
  private snapshot(m: Extract<S2C, { t: 's' }>) {
    if (this.phase !== 'play') return;
    // 以最快到达的包估计服务器时钟
    const s = m.ts - performance.now(); if (this.offset === null || s > this.offset || s < this.offset - 300) this.offset = s; else this.offset += (s - this.offset) * 0.01;
    for (const [id, x, y, z, a, b] of m.ps) this.avatars.get(id)?.push(m.ts, x, y, z, a, b);
    const p = this.player; p.hp = m.me.hp; p.shield = m.me.sh; p.armor = m.me.ar; p.medT = m.me.med; this.extractT = m.me.ex; this.kills = m.me.k; this.timeLeft = m.left;
    // 校正：预测与服务器不一致时，回到服务器状态并重放尚未确认的输入
    // 已确认的那条要保留：网络抖动时服务器会重复确认同一个序号
    const at = this.hist.find(h => h.c.q === m.ack); this.hist = this.hist.filter(h => h.c.q >= m.ack);
    if (m.ack === 0 || (at && !differs(at.s, m.me.f))) return;
    const before = p.pos.clone(); this.fighter.restore(m.me.f);
    for (const h of this.hist) { if (h.c.q > m.ack) this.fighter.step(h.c); h.s = this.fighter.snap(); }
    const d = before.sub(p.pos); this.corrections++; this.prev.sub(d);
    if (d.length() < 3) this.err.add(d); else this.err.set(0, 0, 0);
  }

  // ---------- 场景物件 ----------
  private addBox(b: BoxInfo) {
    const { mesh, light, h } = boxMesh(b.tier, b.small); mesh.position.copy(vec(b.p)); this.game.scene.add(mesh); if (b.empty) light.color.setHex(0x39424c);
    this.boxes.push({ id: b.id, name: b.name, pos: vec(b.p).setY(b.p[1] + h / 2), mesh, light, tier: b.tier, empty: b.empty });
  }
  private dropNade(n: number) { const x = this.nades.get(n); if (x) { this.game.scene.remove(x.mesh); this.nades.delete(n); } }
  private clearField() {
    const drop = (o: THREE.Object3D) => { this.game.scene.remove(o); o.traverse(x => { if (x instanceof THREE.Mesh) { x.geometry.dispose(); (x.material as THREE.Material).dispose(); } }); };
    this.avatars.forEach(a => a.dispose()); this.avatars.clear(); this.boxes.forEach(b => drop(b.mesh)); this.boxes = []; this.beacons.forEach(drop); this.beacons = [];
    [...this.nades.keys()].forEach(n => this.dropNade(n)); this.game.fx.clear(); this.items = []; this.shut(); this.release();
  }

  // ---------- 房间界面 ----------
  private lobbyInfo: { playing: boolean; last: Score[] } = { playing: false, last: [] };
  link() { return `${location.pathname}?room=${this.code}${this.lag ? `&lag=${this.lag}` : ''}`; }
  startMatch() { this.send({ t: 'start' }); }
  private message(s: string) { $('netMsg').textContent = s; }
  private renderLobby() {
    if (this.phase !== 'lobby') return;
    $('joinBox').classList.add('hidden'); $('lobby').classList.remove('hidden'); $('roomCode').textContent = this.code;
    const dot = (color: number) => { const i = document.createElement('i'); i.style.background = `#${color.toString(16).padStart(6, '0')}`; return i; };
    const label = { lobby: '', alive: '对局中', dead: '已阵亡', out: '已撤离' };
    $('members').replaceChildren(...this.members.map(m => { const li = document.createElement('li'); li.append(dot(m.color), `${m.name}${m.id === this.myId ? '（你）' : ''}${m.host ? ' · 房主' : ''} ${label[m.state]}`); return li; }));
    const last = this.lobbyInfo.last; $('lastGame').replaceChildren(...(last.length ? [Object.assign(document.createElement('b'), { textContent: '上一局' })] : []), ...last.map(s => { const d = document.createElement('div'); d.append(dot(s.color), `${s.name} · ${s.out ? `撤离，带出 ¥${s.value}` : '未能撤离'} · 击杀 ${s.kills}`); return d; }));
    const host = this.members.find(m => m.host)?.id === this.myId, b = $<HTMLButtonElement>('startMatch'), playing = this.lobbyInfo.playing;
    b.disabled = !host || playing; b.textContent = playing ? '对局进行中，请等待结束' : host ? (this.members.length < 2 ? '开始对局（当前只有你）' : '开始对局') : '等待房主开始';
  }

  // ---------- 输入 ----------
  private lock() { const c = this.game.renderer.domElement; try { (c.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => { this.free = true; }); } catch { this.free = true; } }
  private get locked() { return document.pointerLockElement === this.game.renderer.domElement; }
  private release() { this.keys.clear(); this.firing = this.aiming = false; this.bits = 0; }
  private get active() { return (this.phase === 'play' || this.phase === 'count') && !this.panelOpen && !this.paused; }
  private menu() { if (!this.active) return; this.paused = true; this.release(); this.game.ui.pause(true); if (this.locked) document.exitPointerLock(); }
  private showPanel() { this.panelOpen = true; this.release(); if (this.locked) document.exitPointerLock(); }
  private shut() { this.panelOpen = false; this.openBox = null; this.seen = []; this.game.ui.panel(); }
  private input() {
    const o = { signal: this.abort.signal };
    document.addEventListener('pointerlockchange', () => { if (this.locked) this.free = false; else { this.release(); this.menu(); } }, o);
    addEventListener('blur', () => { this.release(); this.menu(); }, o);
    addEventListener('mousemove', e => {
      if (!this.active || !(this.locked || this.free)) return; const k = 0.0021 * (this.game.camera.fov / 80);
      this.yaw -= e.movementX * k; this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * k, -1.54, 1.54); this.game.view.sway(e.movementX, e.movementY);
    }, o);
    this.game.renderer.domElement.addEventListener('mousedown', e => {
      if (!this.active) return; if (!this.locked) this.lock();
      if (e.button === 0) { this.firing = true; this.bits |= BTN.click; } if (e.button === 2) this.aiming = true;
    }, o);
    addEventListener('mouseup', e => { if (e.button === 0) this.firing = false; if (e.button === 2) this.aiming = false; }, o);
    addEventListener('wheel', () => { if (this.active) this.select(1 - this.want); }, { ...o, passive: true });
    addEventListener('keyup', e => this.keys.delete(e.code), o);
    addEventListener('keydown', e => {
      if (this.phase !== 'play' && this.phase !== 'count') return;
      if (['Tab', 'Space', 'KeyF'].includes(e.code)) e.preventDefault();
      if (e.repeat || this.paused) return;
      if (this.panelOpen) {
        if (e.code === 'Tab' || e.code === 'Escape') this.closePanel(); else if (e.code === 'KeyF') this.seen.forEach(i => this.send({ t: 'take', u: i[0] })); else if (e.code === 'KeyH') this.bits |= BTN.med;
        return;
      }
      this.keys.add(e.code);
      switch (e.code) {
        case 'Space': this.bits |= BTN.jump; break; case 'ShiftLeft': this.bits |= BTN.dash; break; case 'KeyE': this.bits |= BTN.nade; break;
        case 'KeyR': this.bits |= BTN.reload; break; case 'KeyH': this.med(); break; case 'Digit1': this.select(0); break; case 'Digit2': this.select(1); break;
        case 'KeyF': { const b = this.aimed(); if (b) this.send({ t: 'open', id: b.id }); break; }
        case 'Tab': this.showPanel(); this.game.ui.panel(); break; case 'Escape': if (this.free) this.menu(); break;
      }
    }, o);
  }
  private med() { if (this.player.hp < PLAYER.hp && this.bag.includes('medkit')) { this.bits |= BTN.med; this.game.ui.toast('正在使用医疗包…'); } else sfx.deny(); }
  private select(i: number) { if (i !== this.want) { this.want = i; this.game.view.select(i); } }
  private aimed() { return aimedBox(this.player, this.boxes.filter(b => !b.empty)); }

  // ---------- 每帧 ----------
  private stepOnce() {
    const k = (c: string) => +this.keys.has(c), f = this.fighter, p = this.player;
    const c: Cmd = { q: ++this.q, x: k('KeyD') - k('KeyA'), z: k('KeyW') - k('KeyS'), a: this.yaw, p: this.pitch, b: this.bits | (this.firing ? BTN.fire : 0) | (this.aiming ? BTN.aim : 0), w: this.want, r: this.renderTime };
    this.bits = 0; this.prev.copy(p.pos); const r = f.step(c); this.hist.push({ c, s: f.snap() }); if (this.hist.length > 180) this.hist.shift();
    this.send({ t: 'cmd', c });
    if (r.dashed) sfx.dash(); if (r.reloading) sfx.reload(); if (r.nade) sfx.dash();
    if (r.shot) this.shotFx(r.shot);
  }
  /** 自己开枪的画面立即播放；是否命中以服务器回复为准 */
  private shotFx(s: { origin: THREE.Vector3; dirs: THREE.Vector3[] }) {
    const g = this.game, d = WEAPONS[this.wi], muz = g.view.muzzle(g.camera, this.fighter.ads); this.wi === 0 ? sfx.rifle() : sfx.shotgun();
    for (const dir of s.dirs) {
      let t = g.world.ray(s.origin, dir, d.range)?.t ?? d.range, body = false;
      for (const a of this.avatars.values()) { const h = rayBody(a.pos, 1, s.origin, dir); if (h && h.t < t) { t = h.t; body = true; } }
      const end = s.origin.clone().addScaledVector(dir, t); g.fx.tracer(muz, end, 0x8df0ff); if (t < d.range) g.fx.sparks(end, body ? 0xff8a4a : 0xfff0c0, 2, 2);
    }
    g.view.fire(this.wi === 0 ? 0.35 : 1.3); this.pitch = Math.min(1.54, this.pitch + d.recoil * (1 - this.fighter.ads * 0.4)); this.yaw += (Math.random() - 0.5) * d.recoil * 0.7;
  }
  frame(dt: number) {
    const g = this.game; if (this.closed) return;
    if ((this.pingT -= dt) <= 0) { this.pingT = 1; this.send({ t: 'ping', c: performance.now() }); }
    if (this.phase === 'connect' || this.phase === 'lobby') { g.orbit(Math.min(dt, 0.05)); g.render(); return; }
    if (this.phase === 'play') { this.acc = Math.min(this.acc + dt, 0.25); while (this.acc >= STEP) { this.acc -= STEP; this.stepOnce(); } }
    const p = this.player, f = this.fighter, vis = Math.min(dt, 0.05); this.err.multiplyScalar(Math.exp(-12 * dt)); this.shake = Math.max(0, this.shake - dt);
    if (this.phase !== 'over') {
      const eye = this.prev.clone().lerp(p.pos, this.phase === 'play' ? this.acc / STEP : 1).add(this.err); eye.y += p.eye().y - p.pos.y; const s = this.shake * 0.04;
      g.camera.position.copy(eye); g.camera.rotation.set(this.pitch + (Math.random() - 0.5) * s, this.yaw + (Math.random() - 0.5) * s, 0);
      g.setFov(THREE.MathUtils.lerp(80, this.wi === 0 ? 50 : 65, f.ads) + (p.dashT > 0 ? 8 : 0)); g.camera.updateMatrixWorld();
    }
    if (this.offset !== null) for (const a of this.avatars.values()) a.update(this.renderTime, vis, p.pos);
    for (const [n, x] of this.nades) { x.vel.y -= 12 * vis; x.mesh.position.addScaledVector(x.vel, vis); if ((x.life -= vis) <= 0) this.dropNade(n); }
    g.fx.update(vis);
    if (this.phase !== 'over') {
      g.view.update(vis, p.grounded ? Math.hypot(p.vel.x, p.vel.z) : 0, f.ads, f.reloadT > 0 ? 1 - f.reloadT / WEAPONS[f.wi].reload : 0);
      this.ext.forEach((e, i) => g.ui.marker(i, new THREE.Vector3(e.x, 3, e.z), g.camera, `撤离点 ${'AB'[i]} ${Math.round(Math.hypot(e.x - p.pos.x, e.z - p.pos.z))}m`));
      p.yaw = this.yaw; p.pitch = this.pitch; const b = this.phase === 'play' ? this.aimed() : null; if (this.phase === 'count') this.wait = Math.max(0, this.wait - dt);
      g.ui.update(vis, this.phase === 'count' ? `${Math.ceil(this.wait)} 秒后开始` : b ? `[F] 搜索 ${b.name}` : '');
    }
    g.render(this.phase !== 'over');
  }
}
