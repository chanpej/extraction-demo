import * as THREE from 'three';
import { ITEMS, PLAYER, RAID, RARITY_COLOR, SHOP, THREAT, WEAPONS, rollLoot, type EnemyDef } from './config';
import { AUGMENTS, augment, offer, xpNeed, type AugId } from './augments';
import { initAudio, sfx } from './audio';
import { Effects } from './effects';
import { Enemy, type EnemyCtx } from './enemy';
import type { P2 } from './nav';
import { EYE, Player } from './player';
import { persist, save, valueOf } from './save';
import { UI } from './ui';
import { ViewModel } from './viewmodel';
import { World } from './world';

interface LootBox { name: string; tier: number; xp: number; items: string[]; revealed: number; t: number; pos: THREE.Vector3; mesh: THREE.Group; light: THREE.MeshBasicMaterial }
interface Shot { pos: THREE.Vector3; dir: THREE.Vector3; def: EnemyDef; mesh: THREE.Mesh; life: number }
interface Nade { pos: THREE.Vector3; vel: THREE.Vector3; mesh: THREE.Mesh; life: number }
type Mode = 'menu' | 'play' | 'pause' | 'choose' | 'result';
const TIER = ['物资箱', '高级物资箱', '核心保险箱'], TIER_COLOR = [0x8fd3ff, 0xc77dff, 0xffb020];
const SHOT_GEO = new THREE.SphereGeometry(0.09, 8, 6), SHOT_MAT = new THREE.MeshBasicMaterial({ color: 0xff6a3a }), NADE_MAT = new THREE.MeshBasicMaterial({ color: 0x55e6ff });

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(80, 1, 0.05, 300);
  readonly world = new World(this.scene);
  readonly player = new Player(this.world);
  private view = new ViewModel(); private fx = new Effects(this.scene); readonly ui = new UI(this);
  mode: Mode = 'menu';
  enemies: Enemy[] = []; boxes: LootBox[] = []; private shots: Shot[] = []; private nades: Nade[] = [];
  bag: string[] = []; bagCap: number = PLAYER.bag; kills = 0; timeLeft = 0;
  ammo: { mag: number; reserve: number }[] = []; wi = 0; reloadT = 0; private fireCd = 0; private bloom = 0; private ads = 0;
  panelOpen = false; openBox: LootBox | null = null;
  extractT = 0; extracts: { p: P2; mesh: THREE.Group; name: string }[] = []; private alarmed = false;
  private keys = new Set<string>(); private firing = false; private aiming = false; private fireEdge = false; private freeLook = false;
  augs = new Set<AugId>(); level = 1; xp = 0; pending = 0; rerolls = 0; choices: AugId[] = []; threat = 0;
  private galeT = 0; private invul = 0; private phoenixUsed = false; private reloadDur = 1;
  private menuT = 0; private shake = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // 地图是静态的，每局只烘焙一次阴影，集显上每帧可省约 27ms
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.autoClear = false;
    this.camera.rotation.order = 'YXZ';
    addEventListener('resize', () => this.resize()); this.resize(); this.input(canvas); this.renderer.shadowMap.needsUpdate = true; this.toMenu();
  }
  private resize() {
    const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); this.renderer.setSize(w, h, false);
    for (const c of [this.camera, this.view.camera]) { c.aspect = w / h; c.updateProjectionMatrix(); }
  }
  get weapon() { return this.ammo[this.wi]; }
  get bagUsed() { return this.bag.reduce((s, i) => s + ITEMS[i].size, 0); }
  get extractK() { return this.extractT / this.extractHold; }
  private get extractHold() { return RAID.extractHold * (this.augs.has('smuggle') ? 0.5 : 1); }
  private magOf(i: number) { return Math.round(WEAPONS[i].mag * (this.augs.has('mag') ? 1.5 : 1)); }
  get crossGap() { return 4 + (this.spread() * innerHeight) / 2 / Math.tan((this.camera.fov * Math.PI) / 360); }
  private spread() { const d = WEAPONS[this.wi]; return THREE.MathUtils.lerp(d.spread, d.adsSpread, this.ads) + this.bloom + (this.augs.has('twin') ? 0.012 : 0) + (this.player.grounded ? 0 : 0.012); }

  // ---------- 输入 ----------
  private lock() {
    const c = this.renderer.domElement;
    try { (c.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => { this.freeLook = true; }); } catch { this.freeLook = true; }
  }
  private get locked() { return document.pointerLockElement === this.renderer.domElement; }
  private input(canvas: HTMLCanvasElement) {
    addEventListener('contextmenu', e => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      if (this.locked) this.freeLook = false;
      else { this.release(); if (this.mode === 'play' && !this.panelOpen) this.pause(); }
    });
    addEventListener('blur', () => { this.release(); if (this.mode === 'play' && !this.panelOpen) this.pause(); });
    addEventListener('mousemove', e => {
      if (this.mode !== 'play' || this.panelOpen || !(this.locked || this.freeLook)) return;
      const k = 0.0021 * (this.camera.fov / 80);
      this.player.yaw -= e.movementX * k; this.player.pitch = THREE.MathUtils.clamp(this.player.pitch - e.movementY * k, -1.54, 1.54);
      this.view.sway(e.movementX, e.movementY);
    });
    canvas.addEventListener('mousedown', e => {
      if (this.mode !== 'play' || this.panelOpen) return;
      if (!this.locked) this.lock();
      if (e.button === 0) this.firing = this.fireEdge = true;
      if (e.button === 2) this.aiming = true;
    });
    addEventListener('mouseup', e => { if (e.button === 0) this.firing = false; if (e.button === 2) this.aiming = false; });
    addEventListener('wheel', () => { if (this.mode === 'play' && !this.panelOpen) this.select(1 - this.wi); }, { passive: true });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('keydown', e => {
      if (this.mode === 'choose' && !e.repeat) {
        const i = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
        if (i >= 0) this.pick(i); else if (e.code === 'KeyR') this.reroll();
        return;
      }
      if (this.mode !== 'play') return;
      if (['Tab', 'Space', 'KeyF'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (this.panelOpen) {
        if (e.code === 'Tab' || e.code === 'Escape') this.closePanel();
        else if (e.code === 'KeyF') this.takeAll();
        else if (e.code === 'KeyH') this.useMed();
        return;
      }
      switch (e.code) {
        case 'Space': this.player.jump(); break;
        case 'ShiftLeft': { const [x, z] = this.axes(); if (this.player.dash(x, z)) { sfx.dash(); if (this.augs.has('gale')) this.galeT = 2; } break; }
        case 'KeyE': this.grenade(); break;
        case 'KeyQ': this.ultimate(); break;
        case 'KeyR': this.reload(); break;
        case 'KeyH': this.useMed(); break;
        case 'KeyF': this.interact(); break;
        case 'KeyC': this.openChoice(); break;
        case 'Digit1': this.select(0); break;
        case 'Digit2': this.select(1); break;
        case 'Tab': this.openPanel(null); break;
        case 'Escape': if (this.freeLook) this.pause(); break;
      }
    });
  }
  private release() { this.keys.clear(); this.firing = this.aiming = this.fireEdge = false; }
  private axes(): [number, number] { const k = (c: string) => +this.keys.has(c); return [k('KeyD') - k('KeyA'), k('KeyW') - k('KeyS')]; }

  // ---------- 局内流程 ----------
  toMenu() { this.clearRaid(); this.mode = 'menu'; this.ui.screen('menu'); this.ui.menu(); }
  sellAll() { save.money += valueOf(save.stash); save.stash = []; persist(); sfx.pick(); this.ui.menu(); }
  pause() { this.mode = 'pause'; this.release(); this.ui.pause(true); if (this.locked) document.exitPointerLock(); }
  resume() { this.mode = 'play'; this.ui.pause(false); this.lock(); }

  startRaid() {
    const cost = this.ui.cost(); if (cost > save.money) return;
    initAudio(); this.clearRaid();
    const has = (id: (typeof SHOP)[number]['id']) => this.ui.picked.has(id);
    save.money -= cost; save.raids++; persist();
    this.bag = has('meds') ? ['medkit', 'medkit'] : []; this.bagCap = has('bag') ? PLAYER.bigBag : PLAYER.bag;
    const w = this.world, s = w.spawns[Math.floor(Math.random() * w.spawns.length)];
    this.player.reset(s.x, s.z, has('armor') ? PLAYER.armor : 0); this.ui.picked.clear();
    this.ammo = WEAPONS.map(d => ({ mag: d.mag, reserve: d.reserve })); this.wi = 0; this.view.select(0);
    this.reloadT = this.fireCd = this.bloom = this.ads = this.extractT = this.kills = this.shake = 0; this.alarmed = false; this.timeLeft = RAID.time;
    this.augs.clear(); this.level = 1; this.xp = this.threat = this.galeT = this.invul = 0; this.pending = 1; this.rerolls = 2; this.phoenixUsed = false;
    for (const l of w.loot) this.addBox(TIER[l.tier], rollLoot(l.tier), new THREE.Vector3(l.x, l.y, l.z), l.tier, false, 15 + l.tier * 10);
    for (const z of w.enemyZones) {
      if (Math.hypot(z.p.x - s.x, z.p.z - s.z) < 15) continue;
      for (const k of z.kinds) this.spawnEnemy(k, w.nav.randomNear(z.p.x, z.p.z, 0, 7) ?? z.p, z.p);
    }
    this.renderer.shadowMap.needsUpdate = true;
    // 从离出生点较远的角落中选两个撤离点
    const far = [...w.extracts].sort((a, b) => Math.hypot(b.x - s.x, b.z - s.z) - Math.hypot(a.x - s.x, a.z - s.z)).slice(0, 3).sort(() => Math.random() - 0.5).slice(0, 2);
    this.extracts = far.map((p, i) => ({ p, mesh: this.beacon(p), name: `撤离点 ${'AB'[i]}` }));
    this.ui.setMarkers(this.extracts.length); this.mode = 'play'; this.ui.screen('hud'); this.ui.build();
    this.ui.toast('搜刮物资，活着抵达撤离点', '#7fe9ff'); this.openChoice();
  }

  // ---------- 海克斯、升级与威胁 ----------
  private gainXp(n: number) {
    this.xp += n;
    while (this.xp >= xpNeed(this.level)) {
      this.xp -= xpNeed(this.level); this.level++;
      if (this.augs.size + this.pending < AUGMENTS.length) { this.pending++; this.ui.toast(`升到 ${this.level} 级！按 C 选择海克斯`, '#d9a8ff'); sfx.ult(); }
    }
  }
  /** 选择期间游戏暂停；由玩家主动按键打开，不在交火中强行弹出 */
  private openChoice() {
    if (this.pending <= 0 || this.mode !== 'play') return;
    if (!this.choices.length) this.choices = offer(this.augs, this.level);
    this.mode = 'choose'; this.release(); this.ui.choose(true); if (this.locked) document.exitPointerLock();
  }
  reroll() { if (this.mode !== 'choose' || this.rerolls <= 0) return; this.rerolls--; this.choices = offer(this.augs, this.level, this.choices); sfx.tick(); this.ui.choose(true); }
  pick(i: number) {
    const id = this.choices[i]; if (this.mode !== 'choose' || !id) return;
    this.pending--; this.choices = []; this.applyAugment(id); sfx.win(); this.ui.toast(`获得海克斯：${augment(id).name}`, '#d9a8ff');
    this.mode = 'play'; this.ui.choose(false); this.ui.build(); this.lock();
  }
  private applyAugment(id: AugId) {
    const p = this.player; this.augs.add(id);
    if (id === 'barrier' && !this.augs.has('glass')) { p.maxShield += 40; p.shield += 40; }
    if (id === 'barrier') p.shieldDelay -= 1.5;
    if (id === 'glass') p.maxShield = p.shield = 0;
    if (id === 'light') { p.speedMul = 1.15; p.dashMax++; p.dashes++; }
    if (id === 'trinade') { p.maxHp /= 2; p.hp = Math.min(p.hp, p.maxHp); }
    if (id === 'smuggle') this.bagCap += 4;
    if (id === 'mag') this.ammo.forEach((a, i) => { a.mag += this.magOf(i) - WEAPONS[i].mag; });
  }
  private get greed() { return this.augs.has('greed') ? Math.min(0.6, (valueOf(this.bag) / 500) * 0.06) : 0; }
  private damageMul(e: Enemy) {
    return (1 + this.greed) * (this.augs.has('glass') ? 1.8 : 1) * (this.augs.has('execute') && e.hp < e.maxHp * 0.35 ? 1.6 : 1);
  }
  private raiseThreat() {
    this.threat++; this.ui.toast(`威胁等级 ${this.threat}：追兵出动，物资升级`, '#ff8a7a'); sfx.deny();
    for (const b of this.boxes) if (b.xp > 0) b.items.push(rollLoot(Math.min(2, b.tier + 1))[0]);
    const p = this.player.pos, eye = this.player.eye();
    const zones = this.world.enemyZones.map(z => z.p).filter(z => Math.hypot(z.x - p.x, z.z - p.z) > 24).sort(() => Math.random() - 0.5);
    const kinds = this.threat >= 3 ? ['heavy', 'rusher', 'guard', 'rusher'] : ['guard', 'rusher', 'guard'];
    for (const k of kinds) {
      if (this.enemies.length >= THREAT.maxAlive) break;
      for (const z of zones) {
        const q = this.world.nav.randomNear(z.x, z.z, 0, 6);
        if (!q || this.world.sees(eye, new THREE.Vector3(q.x, 1.6, q.z))) continue;
        this.spawnEnemy(k, q, z).alert(p); break;
      }
    }
  }
  private spawnEnemy(kind: string, p: P2, home: P2) { const e = new Enemy(kind, p, home, this.scene, 1 + this.threat * THREAT.hp); this.enemies.push(e); return e; }
  private beacon(p: P2) {
    const g = new THREE.Group(), r = RAID.extractRadius;
    const mat = new THREE.MeshBasicMaterial({ color: 0x4dffa6, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
    const col = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 26, 40, 1, true), mat); col.position.y = 13;
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.25, r, 48), new THREE.MeshBasicMaterial({ color: 0x4dffa6, side: THREE.DoubleSide })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06;
    g.add(col, ring); g.position.set(p.x, 0, p.z); this.scene.add(g); return g;
  }
  private addBox(name: string, items: string[], pos: THREE.Vector3, tier: number, small: boolean, xp = 0) {
    const mesh = new THREE.Group(), light = new THREE.MeshBasicMaterial({ color: TIER_COLOR[tier] }), body = new THREE.MeshStandardMaterial({ color: small ? 0x3a424c : 0x4b5a68, roughness: 0.5, metalness: 0.4 });
    const [w, h, d] = small ? [0.6, 0.35, 0.4] : [1.2, 0.8, 0.8];
    const a = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), body), b = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, 0.08, d + 0.03), light);
    a.position.y = h / 2; b.position.y = h * 0.68; a.castShadow = !small; mesh.add(a, b); mesh.position.copy(pos); this.scene.add(mesh);
    this.boxes.push({ name, tier, xp, items, revealed: 0, t: 0, pos: pos.clone().setY(pos.y + h / 2), mesh, light });
  }
  private clearRaid() {
    const drop = (o: THREE.Object3D) => { this.scene.remove(o); o.traverse(m => { if (m instanceof THREE.Mesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }); };
    this.enemies.forEach(e => e.dispose(this.scene)); this.boxes.forEach(b => drop(b.mesh)); this.extracts.forEach(e => drop(e.mesh));
    [...this.shots, ...this.nades].forEach(s => this.scene.remove(s.mesh));
    this.enemies = []; this.boxes = []; this.extracts = []; this.shots = []; this.nades = []; this.fx.clear(); this.panelOpen = false; this.openBox = null; this.choices = []; this.pending = 0; this.release();
  }
  finish(win: boolean, reason: string) {
    if (this.mode === 'result') return;
    this.mode = 'result';
    if (win) { save.stash.push(...this.bag); save.wins++; sfx.win(); } else sfx.lose();
    persist(); this.ui.result(win, reason, this.bag, this.kills, RAID.time - this.timeLeft); this.panelOpen = false; this.openBox = null; this.release(); this.ui.screen('result');
    if (this.locked) document.exitPointerLock();
  }

  // ---------- 背包与搜刮 ----------
  private nearBox() {
    const e = this.player.eye(), f = this.player.forward(); let best: LootBox | null = null, bs = 0.45;
    for (const b of this.boxes) {
      if (!b.items.length) continue;
      const d = b.pos.clone().sub(e), len = d.length(); if (len > 2.9) continue;
      const s = d.dot(f) / len; if (s > bs) { bs = s; best = b; }
    }
    return best;
  }
  private interact() { const b = this.nearBox(); if (b) this.openPanel(b); }
  openPanel(b: LootBox | null) {
    if (b && b.xp > 0) { if (this.augs.has('nose')) b.items.push(rollLoot(b.tier)[0]); this.gainXp(b.xp); b.xp = 0; }
    this.panelOpen = true; this.openBox = b; this.release(); this.ui.panel(); if (this.locked) document.exitPointerLock(); }
  closePanel() { this.panelOpen = false; this.openBox = null; this.ui.panel(); if (this.mode === 'play') this.lock(); }
  take(i: number) {
    const b = this.openBox; if (!b || i >= b.revealed) return false;
    const id = b.items[i];
    if (this.bagUsed + ITEMS[id].size > this.bagCap) { sfx.deny(); this.ui.toast('背包空间不足', '#ff8a7a'); return false; }
    b.items.splice(i, 1); b.revealed--; this.bag.push(id); sfx.pick(); this.ui.toast(`+ ${ITEMS[id].name}`, RARITY_COLOR[ITEMS[id].rarity]);
    if (!b.items.length) b.light.color.setHex(0x39424c);
    this.ui.panel(); return true;
  }
  private takeAll() { if (!this.openBox) return; for (let i = this.openBox.revealed - 1; i >= 0; i--) this.take(i); }
  useBagItem(i: number) {
    const id = this.bag[i]; if (!id) return; this.bag.splice(i, 1);
    const b = this.openBox;
    if (b) { b.items.splice(b.revealed, 0, id); b.revealed++; b.light.color.setHex(TIER_COLOR[0]); }
    else { const p = this.player.pos; this.addBox('丢弃的物资', [id], new THREE.Vector3(p.x, p.y, p.z), 0, true); }
    this.ui.panel();
  }
  private useMed() {
    if (this.player.medT > 0 || this.player.hp >= this.player.maxHp || !this.bag.includes('medkit')) { sfx.deny(); return; }
    this.player.medT = PLAYER.medTime; this.ui.toast('正在使用医疗包…');
  }

  // ---------- 战斗 ----------
  private select(i: number) { if (i === this.wi) return; this.wi = i; this.reloadT = 0; this.fireCd = 0.25; this.view.select(i); }
  private reload() { const d = WEAPONS[this.wi], a = this.weapon; if (this.reloadT > 0 || a.mag >= this.magOf(this.wi) || a.reserve <= 0) return; this.reloadT = this.reloadDur = d.reload * (this.augs.has('hands') ? 0.55 : 1); sfx.reload(); }
  private grenade() {
    const p = this.player; if (p.grenadeCd > 0) return; p.grenadeCd = PLAYER.grenadeCd; sfx.dash();
    for (const a of this.augs.has('trinade') ? [-0.14, 0, 0.14] : [0]) {
      const mesh = new THREE.Mesh(SHOT_GEO, NADE_MAT); mesh.scale.setScalar(1.8); this.scene.add(mesh);
      const vel = p.forward().applyAxisAngle(new THREE.Vector3(0, 1, 0), a).multiplyScalar(26); vel.y += 2.5;
      this.nades.push({ pos: p.eye(), vel, mesh, life: 3 });
    }
  }
  private ultimate() { const p = this.player; if (p.ult < 1 || p.ultT > 0) return; p.ult = 0; p.ultT = PLAYER.ultTime + (this.augs.has('surge') ? 3 : 0); this.reloadT = 0; sfx.ult(); this.ui.toast('过载启动：无限弹药 · 透视敌人', '#ffb020'); }
  private noise(r: number) { for (const e of this.enemies) if (e.pos.distanceTo(this.player.pos) < r) e.alert(this.player.pos); }
  private fire() {
    const d = WEAPONS[this.wi], a = this.weapon, p = this.player, ult = p.ultT > 0;
    if (!ult && a.mag <= 0) { this.reload(); return; }
    if (!ult) a.mag--;
    this.reloadT = 0; p.medT = 0; this.fireCd = 60 / d.rpm / (ult ? 1.5 : 1) / (this.galeT > 0 ? 1.4 : 1);
    this.wi === 0 ? sfx.rifle() : sfx.shotgun();
    const o = p.eye(), f = p.forward(), right = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize(), up = new THREE.Vector3().crossVectors(right, f), spread = this.spread(), muz = this.view.muzzle(this.camera, this.ads);
    const dmg = new Map<Enemy, { n: number; head: boolean }>();
    for (let i = 0; i < d.pellets * (this.augs.has('twin') ? 2 : 1); i++) {
      const r = Math.sqrt(Math.random()) * spread, th = Math.random() * Math.PI * 2;
      const dir = f.clone().addScaledVector(right, Math.cos(th) * r).addScaledVector(up, Math.sin(th) * r).normalize();
      const wall = this.world.ray(o, dir, d.range); let t = wall?.t ?? d.range, who: Enemy | null = null, head = false;
      for (const e of this.enemies) { const h = e.hit(o, dir); if (h && h.t < t) { t = h.t; who = e; head = h.head; } }
      const end = o.clone().addScaledVector(dir, t); this.fx.tracer(muz, end, ult ? 0xffb020 : 0x8df0ff);
      if (who) {
        const fall = t <= d.falloff ? 1 : Math.max(0.35, 1 - (t - d.falloff) / d.falloff), c = dmg.get(who) ?? { n: 0, head: false };
        c.n += d.damage * (this.augs.has('twin') ? 0.75 : 1) * fall * (head ? d.headMul : 1); c.head ||= head; dmg.set(who, c); this.fx.sparks(end, head ? 0xffe066 : 0xff8a4a, 3);
      } else if (wall) this.fx.sparks(end, 0xfff0c0, 2, 2);
    }
    for (const [e, c] of dmg) { const at = e.chest; this.hurtEnemy(e, c.n, c.head); if (c.head && this.augs.has('chain')) this.chain(e, at, c.n * 0.6); }
    this.bloom = Math.min(0.03, this.bloom + (this.wi === 0 ? 0.0025 : 0)); this.view.fire(this.wi === 0 ? 0.35 : 1.3);
    p.pitch = Math.min(1.54, p.pitch + d.recoil * (1 - this.ads * 0.4)); p.yaw += (Math.random() - 0.5) * d.recoil * 0.7; this.noise(26);
  }
  private chain(src: Enemy, at: THREE.Vector3, n: number) {
    const near = this.enemies.filter(e => e !== src && e.chest.distanceTo(at) < 12 && this.world.sees(at, e.chest)).sort((a, b) => a.chest.distanceTo(at) - b.chest.distanceTo(at)).slice(0, 2);
    for (const e of near) { this.fx.tracer(at, e.chest, 0xd9a8ff); this.fx.sparks(e.chest, 0xd9a8ff, 5); this.hurtEnemy(e, n, false); }
  }
  private hurtEnemy(e: Enemy, n: number, head: boolean) {
    if (e.hp <= 0) return;
    n *= this.damageMul(e);
    const p = this.player, dealt = Math.min(n, e.hp); if (p.ultT <= 0) p.ult = Math.min(1, p.ult + (dealt / PLAYER.ultCharge) * (this.augs.has('surge') ? 1.6 : 1));
    if (this.augs.has('leech')) p.hp = Math.min(p.maxHp, p.hp + dealt * 0.06);
    const dead = e.damage(n, p.pos); this.ui.hit(head, dead);
    if (!dead) { head ? sfx.head() : sfx.hit(); return; }
    this.kills++; sfx.kill(); this.ui.toast(`击毁 ${e.def.name}${head ? '（暴击）' : ''}`, '#ff9d7a');
    this.fx.sparks(e.chest, e.def.color, 22, 6); this.fx.blast(e.chest, 1.2, 0xffa050);
    e.dispose(this.scene); this.enemies = this.enemies.filter(x => x !== e);
    this.addBox(`${e.def.name}残骸`, rollLoot(Math.min(2, e.def.tier + Math.floor(this.threat / 2))).slice(0, 2 + e.def.tier), e.pos, e.def.tier, true);
    this.ammo.forEach((a, i) => { a.reserve = Math.min(WEAPONS[i].reserve, a.reserve + (i === 0 ? 20 : 4)); });
    this.gainXp(e.def.xp);
    if (this.augs.has('boom')) { const c = e.chest; this.fx.blast(c, 4.5, 0xff7a3a); sfx.boom(); for (const o of [...this.enemies]) if (o.chest.distanceTo(c) < 4.5 && this.world.sees(c, o.chest)) this.hurtEnemy(o, 60, false); }
  }
  private hurtPlayer(n: number, from: THREE.Vector3, by: string) {
    if (this.invul > 0) return;
    const p = this.player, d = from.clone().sub(p.pos); this.ui.hurt(p.yaw - Math.atan2(-d.x, -d.z)); sfx.hurt(); this.shake = 0.25; p.medT = 0;
    if (!p.damage(n)) return;
    if (this.augs.has('phoenix') && !this.phoenixUsed) { this.phoenixUsed = true; p.hp = p.maxHp * 0.6; this.invul = 1.5; this.fx.blast(p.pos, 5, 0xff9a3a); sfx.ult(); this.ui.toast('不死协议触发！', '#ffb020'); this.ui.build(); return; }
    this.finish(false, `被${by}击倒，背包物资全部丢失`);
  }
  private explode(p: THREE.Vector3) {
    this.fx.blast(p, PLAYER.grenadeRadius, 0x55e6ff); sfx.boom(); this.noise(35);
    for (const e of [...this.enemies]) { const d = e.chest.distanceTo(p); if (d < PLAYER.grenadeRadius && this.world.sees(p, e.chest)) this.hurtEnemy(e, PLAYER.grenadeDamage * (1 - (d / PLAYER.grenadeRadius) * 0.6), false); }
  }

  // ---------- 主循环 ----------
  update(dt: number) {
    if (this.mode === 'menu') { this.menuT += dt * 0.06; this.camera.position.set(Math.sin(this.menuT) * 46, 24, Math.cos(this.menuT) * 46); this.camera.lookAt(0, 2, 0); this.setFov(60); return; }
    if (this.mode !== 'play') return;
    const p = this.player, d = WEAPONS[this.wi], [mx, mz] = this.panelOpen ? [0, 0] : this.axes();
    const aim = this.aiming && !this.panelOpen && this.reloadT <= 0;
    this.ads += (+aim - this.ads) * (1 - Math.exp(-16 * dt)); p.update(dt, mx, mz, aim ? PLAYER.adsSpeed : 1);
    this.galeT -= dt; this.invul -= dt; this.fireCd -= dt; this.bloom *= Math.exp(-5 * dt);
    if (this.reloadT > 0 && (this.reloadT -= dt) <= 0) { const a = this.weapon, n = Math.min(this.magOf(this.wi) - a.mag, a.reserve); a.mag += n; a.reserve -= n; }
    if (!this.panelOpen && this.fireCd <= 0 && (this.fireEdge || (d.auto && this.firing))) this.fire();
    this.fireEdge = false;
    if (p.medT > 0 && (p.medT -= dt) <= 0) { const i = this.bag.indexOf('medkit'); if (i >= 0) { this.bag.splice(i, 1); p.hp = Math.min(p.maxHp, p.hp + PLAYER.medHeal); sfx.pick(); if (this.panelOpen) this.ui.panel(); } }

    const eye = p.eye();
    this.shake = Math.max(0, this.shake - dt); const s = this.shake * 0.04;
    this.camera.position.copy(eye); this.camera.rotation.set(p.pitch + (Math.random() - 0.5) * s, p.yaw + (Math.random() - 0.5) * s, 0);
    this.setFov(THREE.MathUtils.lerp(80, this.wi === 0 ? 50 : 65, this.ads) + (p.dashT > 0 ? 8 : 0)); this.camera.updateMatrixWorld();

    const ctx: EnemyCtx = { world: this.world, playerEye: eye, playerAlive: true, detect: 1 + this.greed * 0.8, shoot: (from, dir, def) => {
      const mesh = new THREE.Mesh(SHOT_GEO, SHOT_MAT); mesh.position.copy(from); this.scene.add(mesh); this.shots.push({ pos: from, dir, def, mesh, life: 2.5 }); sfx.enemy(from.distanceTo(eye));
    } };
    for (const e of this.enemies) { e.update(dt, ctx); e.reveal(p.ultT > 0); }
    this.updateShots(dt); if (this.mode !== 'play') return;
    this.updateNades(dt); this.updateLoot(dt); this.updateExtract(dt); if (this.mode !== 'play') return;
    if ((this.timeLeft -= dt) <= 0) { this.finish(false, '行动超时，未能及时撤离'); return; }
    if (this.threat < THREAT.max && RAID.time - this.timeLeft >= (this.threat + 1) * THREAT.step) this.raiseThreat();

    this.fx.update(dt); this.view.update(dt, p.grounded ? Math.hypot(p.vel.x, p.vel.z) : 0, this.ads, this.reloadT > 0 ? 1 - this.reloadT / this.reloadDur : 0);
    this.extracts.forEach((x, i) => this.ui.marker(i, new THREE.Vector3(x.p.x, 3, x.p.z), this.camera, `${x.name} ${Math.round(Math.hypot(x.p.x - p.pos.x, x.p.z - p.pos.z))}m`));
    const b = this.nearBox(); this.ui.update(dt, b ? `[F] 搜索 ${b.name}` : '');
  }
  private setFov(f: number) { if (Math.abs(this.camera.fov - f) > 0.01) { this.camera.fov = f; this.camera.updateProjectionMatrix(); } }
  private updateShots(dt: number) {
    const p = this.player, a = new THREE.Vector3(), b = new THREE.Vector3(), seg = new THREE.Line3(), hit = new THREE.Vector3();
    const keep: Shot[] = [];
    for (const s of this.shots) {
      const step = s.def.projSpeed * dt, wall = this.world.ray(s.pos, s.dir, step), len = wall?.t ?? step; s.life -= dt;
      // 弹道线段与玩家身体（竖直胶囊）的近似检测
      a.copy(s.pos); b.copy(s.pos).addScaledVector(s.dir, len); seg.set(a, b); hit.copy(p.pos).setY(THREE.MathUtils.clamp(s.pos.y, p.pos.y + 0.3, p.pos.y + EYE));
      const c = seg.closestPointToPoint(hit, true, new THREE.Vector3()), near = c.distanceTo(hit) < 0.45;
      if (near && this.mode === 'play') this.hurtPlayer(s.def.damage * (1 + this.threat * THREAT.damage), s.pos, s.def.name);
      if (near || wall || s.life <= 0) { if (wall && !near) this.fx.sparks(b, 0xff8a4a, 2, 2); this.scene.remove(s.mesh); continue; }
      s.pos.copy(b); s.mesh.position.copy(b); keep.push(s);
    }
    this.shots = keep;
  }
  private updateNades(dt: number) {
    this.nades = this.nades.filter(n => {
      n.vel.y -= 12 * dt; n.life -= dt; const len = n.vel.length() * dt, dir = n.vel.clone().normalize();
      const wall = this.world.ray(n.pos, dir, len); let t = wall?.t ?? Infinity;
      for (const e of this.enemies) { const h = e.hit(n.pos, dir); if (h && h.t <= len) t = Math.min(t, h.t); }
      if (t !== Infinity || n.life <= 0) { n.pos.addScaledVector(dir, Math.max(0, Math.min(t, len) - 0.1)); this.scene.remove(n.mesh); this.explode(n.pos); return false; }
      n.pos.addScaledVector(dir, len); n.mesh.position.copy(n.pos); return true;
    });
  }
  private updateLoot(dt: number) { const b = this.openBox; if (!b || b.revealed >= b.items.length) return; if ((b.t += dt) > (this.augs.has('nose') ? 0.22 : 0.45)) { b.t = 0; b.revealed++; sfx.tick(); } }
  private updateExtract(dt: number) {
    const p = this.player.pos, at = this.extracts.find(e => Math.hypot(e.p.x - p.x, e.p.z - p.z) < RAID.extractRadius), before = Math.ceil(this.extractT);
    if (!at) { this.extractT = Math.max(0, this.extractT - dt * 2); return; }
    this.extractT += dt; if (Math.ceil(this.extractT) !== before) sfx.tick();
    if (!this.alarmed) {
      this.alarmed = true; this.ui.toast('撤离信号已暴露，敌人正在赶来！', '#ff8a7a'); this.noise(55);
      for (let i = 0; i < 2; i++) { const q = this.world.nav.randomNear(p.x * 0.45, p.z * 0.45, 0, 5); if (q) this.spawnEnemy('rusher', q, at.p).alert(p); }
    }
    if (this.extractT >= this.extractHold) this.finish(true, `从${at.name} 安全撤离`);
  }
  render() {
    const r = this.renderer; r.clear(); r.render(this.scene, this.camera);
    if (this.mode === 'play' || this.mode === 'pause' || this.mode === 'choose') { r.clearDepth(); r.render(this.view.scene, this.view.camera); }
  }
}
