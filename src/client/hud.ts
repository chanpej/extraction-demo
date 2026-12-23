import * as THREE from 'three';
import { GROW, REACTS, SCHOOLS, SCHOOL_IDS, SET, NATIVE, TIER_NAME, augment, countSchools, reactOf, setText, type AugId, type Gear, type School } from '../sim/build';
import { HEROES, HERO_IDS, JOBS, MATCH, SPELL, type HeroId } from '../sim/config';
import type { Fighter } from '../sim/fighter';
import { unpackMarks } from '../sim/marks';
import { GROUPS, ITEMS, RARITY_COLOR, RELICS, brief, groupOf, relicOf, valueOf } from '../sim/items';
import { safeRoom, salvage } from '../sim/office';
import type { Item, JobState, S2C, SelfState } from '../sim/protocol';
import { HALF } from '../sim/world';
import { cell, owner, setWorn, wornRow, zones } from './item';
import { settings } from './settings';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const show = (id: string, v: boolean) => $(id).classList.toggle('hidden', !v);
export const text = (id: string, v: string) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
export const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
export const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
export interface HudState { me: SelfState | null; f: Fighter; hero: HeroId; left: number; threat: number; ping: number; prompt: string; pending: number; bag: Item[]; cap: number; objective: string; open: boolean; lit: boolean; curse: number; sneak: boolean; watched: boolean; relic: string | null; lv: number }
interface Num { el: HTMLElement; p: THREE.Vector3; t: number; dx: number }
export interface Blip { x: number; z: number; c: string; s?: number; edge?: boolean; label?: string; /** 大地图上写在旁边的名字 */ name?: string; /** 撤离点：用专门的徽记画在最上层，note 只在大地图上显示 */ exit?: { open: boolean; note: string } }

export class Hud {
  private buff = ''; private selfMk = ''; private styles = new Map<string, string>(); private hitT = 0; private hurtT = 0; private nums: Num[] = []; private tags = new Map<string, HTMLElement>(); private used = new Set<string>(); private map = $<HTMLCanvasElement>('minimap').getContext('2d')!; private bigMap = false; private bannerT = 0; private lastHp = 0; private beatT = 0; hurtK = 0; heartbeat: () => void = () => {};
  reset(hero: HeroId) {
    const a = HEROES[hero]; for (const [k, b] of [['alt', a.sec], ['shift', a.shift], ['skill', a.skill], ['ult', a.ult]] as const) { $(`${k}Ico`).textContent = b.icon; text(`${k}Name`, b.name); } $('heroIco').textContent = a.prim.icon; for (const i of ['skAlt', 'skShift', 'skSkill']) $(i).style.setProperty('--a', hex(a.color)); this.up.clear(); $('cross').className = `x-${hero}`; $('hud').style.setProperty('--hero', `#${a.color.toString(16).padStart(6, '0')}`); this.tags.forEach(t => t.remove()); this.tags.clear(); this.nums.forEach(n => n.el.remove()); this.nums = []; $('feed').innerHTML = $('notes').innerHTML = $('augRow').innerHTML = ''; this.hitT = this.hurtT = this.bannerT = 0; $('banner').classList.remove('on'); this.toggleMap(false);
  }
  private up = new Map<string, boolean>();
  private flash(id: string, cls: string) { const e = $(id); e.classList.remove('press', 'nope', 'pop'); void e.offsetWidth; e.classList.add(cls); }
  /** 按键反馈：用出去了往下一沉，用不了则红框晃动 */
  press(id: 'skAlt' | 'skShift' | 'skSkill' | 'skMed' | 'skTonic' | 'skRelic' | 'ult', ok: boolean) { this.flash(id, ok ? 'press' : 'nope'); }
  /** 冷却转好的瞬间弹一下 */
  private ready(id: string, v: boolean) { const old = this.up.get(id); if (old === v) return; this.up.set(id, v); $(id).classList.toggle('ready', v); if (v && old === false) this.flash(id, 'pop'); }
  toggleMap(v = !this.bigMap) { this.bigMap = v; $('mapBox').classList.toggle('big', v); const c = $<HTMLCanvasElement>('minimap'); c.width = c.height = v ? 900 : 220; }
  note(m: string, c = '#fff') { if (($('notes').firstChild as HTMLElement | null)?.textContent === m) return; const d = document.createElement('div'); d.textContent = m; d.style.color = c; $('notes').prepend(d); setTimeout(() => d.remove(), 3600); while ($('notes').children.length > 5) $('notes').lastChild!.remove(); }
  loot(id: string) { const d = ITEMS[id]; const g = groupOf(id); this.note(`${GROUPS[g].icon} ${d.name}　${g === 'loot' ? `£${d.value}` : `${GROUPS[g].name} · ${brief(id)}`}`, RARITY_COLOR[d.rarity]); }
  banner(m: string, sub = '', c = '#fff', hold = 2.4) { text('bannerT', m); text('bannerS', sub); $('bannerT').style.color = c; $('banner').classList.add('on'); this.bannerT = hold; }
  kill(a: string, b: string, g: string, mine: boolean) { const d = document.createElement('div'); if (mine) d.className = 'mine'; const s = (t: string) => { const e = document.createElement('span'); e.textContent = t; return e; }; if (a) { d.append(s(a)); const w = document.createElement('i'); w.textContent = HERO_IDS.includes(g as HeroId) ? HEROES[g as HeroId].prim.icon : '⚔️'; d.append(w); } d.append(s(b)); $('feed').prepend(d); setTimeout(() => d.remove(), 6000); while ($('feed').children.length > 5) $('feed').lastChild!.remove(); }
  hit(k: number) { this.hitT = 0.18; $('hitmark').className = ['', 'head', 'kill', 'block'][k] ?? ''; }
  jobs(j: JobState[]) { $('jobs').innerHTML = j.map(x => { const d = JOBS[x.id]; return `<div class="${x.done ? 'done' : ''}"><b>${x.done ? '✓ ' : ''}${d.name}</b>${d.desc}${d.need > 1 && d.need < 100 && !x.done ? `（${x.n}/${d.need}）` : ''}</div>`; }).join(''); }
  /** 屏幕中央弹出的短词 */
  word(m: string, c: string) { const el = $('word'); el.textContent = m; el.style.color = c; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); }
  hurt(angle: number) { this.hurtT = 1; $('hurtdir').style.transform = `rotate(${angle}rad)`; }
  number(p: THREE.Vector3, n: number, k: number, color = '') { if (!settings.numbers || n < 1) return; const el = document.createElement('div'); el.className = `num n${k}`; if (color) el.style.color = color; el.textContent = k === 4 ? `+${n}` : k === 3 ? '格挡' : String(n); $('world').append(el); this.nums.push({ el, p: p.clone().add(new THREE.Vector3(0, 0.25, 0)), t: 0, dx: (Math.random() - 0.5) * 40 }); if (this.nums.length > 26) this.nums.shift()!.el.remove(); }

  project(p: THREE.Vector3, cam: THREE.PerspectiveCamera) { const v = p.clone().applyMatrix4(cam.matrixWorldInverse), behind = v.z > 0; v.applyMatrix4(cam.projectionMatrix); return { x: v.x, y: v.y, behind }; }
  /** 世界坐标上的标签；clampEdge 时贴在屏幕边缘 */
  tag(key: string, p: THREE.Vector3, cam: THREE.PerspectiveCamera, cls: string, html: string, clampEdge = false) {
    let { x, y, behind } = this.project(p, cam); this.used.add(key); let el = this.tags.get(key); if (!el) { el = document.createElement('div'); $('world').append(el); this.tags.set(key, el); }
    if (clampEdge) { if (behind) { x = -x; y = -0.5; if (Math.abs(x) < 0.86) x = Math.sign(x || 1) * 0.86; } x = Math.max(-0.88, Math.min(0.88, x)); y = Math.max(-0.5, Math.min(0.74, y)); if (key === 'rumor' && (behind || Math.abs(x) > 0.87)) y += 0.17; } else if (behind || Math.abs(x) > 1.1 || Math.abs(y) > 1.1) { el.style.display = 'none'; return; }
    el.style.display = ''; if (el.className !== `tag ${cls}`) el.className = `tag ${cls}`; if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; } el.style.transform = `translate(-50%,-50%) translate(${((x * 0.5 + 0.5) * innerWidth).toFixed(1)}px,${((0.5 - y * 0.5) * innerHeight).toFixed(1)}px)`;
  }
  /** 头顶的印记：图标加层数 */
  marks(m: Record<School, number>) { return SCHOOL_IDS.some(k => m[k]) ? `<u class="mk">${SCHOOL_IDS.filter(k => m[k]).map(k => `<i style="--t:${hex(SCHOOLS[k].color)}">${SCHOOLS[k].icon}${m[k]}</i>`).join('')}</u>` : ''; }
  setLine(s: School, hero: HeroId, n: number) { return setText(s, hero)[n >= SET.four ? 2 : n >= SET.two ? 1 : 0]; }
  /** 左下角的构建一览：每个流派集了几张，激活到哪一档 */
  augments(own: AugId[], hero: HeroId) {
    const n = countSchools(own), plain = own.filter(i => !augment(i).school), chip = (i: AugId) => { const a = augment(i); return `<i class="${a.tier}" title="${esc(`${a.name}\n${a.desc}`)}">${a.icon}</i>`; };
    $('augRow').innerHTML = SCHOOL_IDS.filter(k => n[k] || NATIVE[hero] === k).map(k => { const d = SCHOOLS[k]; return `<div class="set ${n[k] >= SET.four ? 'four' : n[k] >= SET.two ? 'two' : ''}" style="--s:${hex(d.color)}"><b>${d.icon} ${d.name}<em>${[1, 2, 3, 4].map(x => `<s class="${x <= n[k] ? 'on' : ''}"></s>`).join('')}</em></b>${own.filter(i => augment(i).school === k).map(chip).join('')}</div>`; }).join('') + (plain.length ? `<div class="set">${plain.map(chip).join('')}</div>` : '');
  }
  /** 一张卡选下去会带来什么：集齐进度、新解锁的反应 */
  private synergy(id: AugId, own: AugId[], hero: HeroId): string {
    const a = augment(id), s = a.school; if (!s) return '<div class="syn none">不属于任何流派</div>'; const n = countSchools(own), d = SCHOOLS[s], next = n[s] + 1, dots = [1, 2, 3, 4].map(x => `<s class="${x < next ? 'on' : x === next ? 'new' : ''}"></s>`).join(''), carry = (n2: Record<School, number>) => SCHOOL_IDS.filter(k => NATIVE[hero] === k || n2[k]), before = carry(n), after = carry({ ...n, [s]: next }), fresh = after.filter(k => !before.includes(k)).flatMap(k => before.map(o => REACTS[reactOf(k, o)]));
    const line = next === SET.one ? `<strong>${this.setLine(s, hero, 1)}</strong><br>再选 1 张：${this.setLine(s, hero, 2)}` : next === SET.two || next === SET.four ? `<strong>${next} 件：${this.setLine(s, hero, next)}</strong>` : next < SET.four ? `再选 ${SET.four - next} 张：${this.setLine(s, hero, 4)}` : '流派已成形';
    return `<div class="syn" style="--s:${hex(d.color)}"><span>${d.icon} ${d.name}<em>${dots}</em></span><p>${line}</p>${fresh.map(f => `<p class="re" style="color:${hex(f.color)}">⚡ 解锁反应「${f.name}」：${f.desc}</p>`).join('')}</div>`;
  }
  /** 卡片刚发出来的一小段时间不接受选择，免得连点误选 */
  dealt() { $('choose').classList.remove('wait'); }
  choices(m: Extract<S2C, { t: 'aug' }> | null, solo: boolean, hero: HeroId = 'warden') {
    show('choose', !!m); if (!m) return; const wake = m.choices.every(i => augment(i).hero); text('chooseT', wake ? '觉醒' : '缔结契约'); $('choose').classList.toggle('live', !solo); $('cards').innerHTML = m.choices.map((id, i) => { const a = augment(id); return `<button class="aug ${a.tier}" data-act="pick" data-i="${i}" style="${a.school ? `--s:${hex(SCHOOLS[a.school].color)}` : ''}"><em>${a.hero ? '觉醒' : TIER_NAME[a.tier]}</em><span class="big">${a.icon}</span><b>${a.name}</b><p>${a.desc}</p>${this.synergy(id, m.own, hero)}<kbd class="cap">${i + 1}</kbd></button>`; }).join(''); $('choose').classList.add('wait'); const b = $<HTMLButtonElement>('reroll'); show('reroll', !wake); b.disabled = m.rerolls <= 0; b.innerHTML = `<kbd class="cap">Z</kbd>换一批（剩 ${m.rerolls} 次）`; text('chooseTip', wake ? '第一份契约决定这一局的打法 · 按 1 / 2 / 3 或点击选择' : solo ? '时间静止了 · 按 1 / 2 / 3 或点击选择' : '对局仍在进行！按 1 / 2 / 3 选择，C 收起');
  }
  bag(s: { gear: Gear; bag: Item[]; cap: number; armor: number; box: { name: string; items: Item[]; hidden: number } | null; open: boolean }) {
    setWorn(s.gear); show('panel', s.open); if (!s.open) return; const b = s.box, ids = s.bag.map(i => i[1]), used = ids.reduce((a, i) => a + ITEMS[i].size, 0), p = owner(), safe = salvage(p ? safeRoom(p) : 0, ids); show('boxCol', !!b);
    if (b) { text('boxName', b.name); text('boxLeft', b.hidden ? `正在翻找，还有 ${b.hidden} 件…` : b.items.length ? '已经翻完' : '已经搜空了'); $('boxItems').innerHTML = zones(b.items.map(i => ({ id: i[1], html: cell(i[1], { vs: true, dur: i[2], attr: `data-act="take" data-u="${i[0]}"`, hint: '点击拿走' }) })), { gear: '能穿戴，有空位会直接穿上', use: '能使用', loot: '不能装备，卖钱用' }, { always: true, empty: { gear: '—', use: '—', loot: '—' } }); }
    $('gearRow').innerHTML = wornRow(s.gear, () => ({ attr: 'disabled' }), s.gear.armor ? Math.round(s.armor) : undefined);
    $('bagName').innerHTML = `背包 <small>${used} / ${s.cap} 格</small><span class="cap2"><div class="track ${used >= s.cap ? 'hot' : ''}"><div style="width:${Math.min(100, (used / s.cap) * 100)}%"></div></div></span><small>共 £${valueOf(ids).toLocaleString()}</small>`;
    // 一样的东西叠成一格；有耐久的护甲、保险匣会保住的单独放
    const piles = new Map<string, { i: Item; n: number; keep: boolean }>(); for (const i of s.bag) { const k = safe.indexOf(i[1]), keep = k >= 0; if (keep) safe.splice(k, 1); const key = i[2] === undefined ? i[1] + keep : String(i[0]), old = piles.get(key); if (old) old.n++; else piles.set(key, { i, n: 1, keep }); }
    $('bagItems').innerHTML = zones([...piles.values()].map(({ i, n, keep }) => { const g = groupOf(i[1]); return { id: i[1], n, html: cell(i[1], { n, vs: true, dur: i[2], cls: keep ? 'kept' : '', attr: `data-act="bagItem" data-u="${i[0]}"`, hint: `${g === 'gear' ? '左键换上' : g === 'use' ? '左键使用' : b ? '左键放回箱子' : keep ? '保险匣会保住它' : '带出去卖钱'} · 右键按两次丢弃` }) }; }), { gear: '左键换上', use: '左键使用', loot: '不能装备，活着带出去' }, { always: true, empty: { gear: '没有多余的装备', use: '没有补给', loot: '还没有财物' } });
  }

  minimap(src: HTMLCanvasElement, x: number, z: number, yaw: number, blips: Blip[], places: readonly { n: string; x: number; z: number }[]) {
    const g = this.map, S = g.canvas.width, k = src.width / (HALF * 2), zoom = this.bigMap ? S / src.width : (S / 2 / 46) / k, rot = this.bigMap ? 0 : yaw; g.save(); g.clearRect(0, 0, S, S); if (!this.bigMap) { g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 2, 0, 7); g.clip(); } g.fillStyle = '#1a1510e0'; g.fillRect(0, 0, S, S); g.translate(S / 2, S / 2); g.rotate(rot); g.scale(zoom, zoom); if (!this.bigMap) g.translate(-(x + HALF) * k, -(z + HALF) * k); else g.translate(-src.width / 2, -src.width / 2); g.drawImage(src, 0, 0); g.restore();
    const at = (bx: number, bz: number) => { if (this.bigMap) return { x: (bx + HALF) * k * zoom, y: (bz + HALF) * k * zoom, far: false }; const dx = (bx - x) * k * zoom, dz = (bz - z) * k * zoom, c = Math.cos(rot), s = Math.sin(rot); let px = dx * c - dz * s, py = dx * s + dz * c; const l = Math.hypot(px, py), m = S / 2 - 12, far = l > m; if (far) { px *= m / l; py *= m / l; } return { x: px + S / 2, y: py + S / 2, far }; };
    const lines: { x: number; y: number }[] = []; for (const b of blips) { if (b.exit) continue; const p = at(b.x, b.z); if (p.far && !b.edge) continue; const r = (b.s ?? 4) * (this.bigMap ? 1.6 : 1); g.fillStyle = b.c; g.strokeStyle = '#0008'; g.lineWidth = 1.5; g.beginPath(); g.arc(p.x, p.y, r, 0, 7); g.fill(); g.stroke(); if (b.label) { g.fillStyle = '#1a1208'; g.font = `700 ${r * 1.5}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(b.label, p.x, p.y + 0.5); } if (b.name && this.bigMap) { g.font = '700 19px "Microsoft YaHei",sans-serif'; g.textAlign = p.x > S * 0.8 ? 'right' : 'left'; g.textBaseline = 'middle'; g.strokeStyle = '#000d'; g.lineWidth = 5; g.fillStyle = '#c8ecfa'; const nx = p.x + (p.x > S * 0.8 ? -1 : 1) * (r + 12); let ny = p.y; for (let i = 0; i < 6 && lines.some(l => Math.abs(l.y - ny) < 23 && Math.abs(l.x - nx) < 230); i++) ny += 23; /* 站在一起时名字往下错开 */ lines.push({ x: nx, y: ny }); g.strokeText(b.name, nx, ny); g.fillText(b.name, nx, ny); g.textBaseline = 'alphabetic'; } }
    if (this.bigMap) { g.font = '700 18px "Noto Serif SC","Songti SC",SimSun,serif'; g.textAlign = 'center'; g.fillStyle = '#f0e4c8'; g.strokeStyle = '#000b'; g.lineWidth = 4; for (const q of places) { const c = at(q.x, q.z); g.strokeText(q.n, c.x, c.y); g.fillText(q.n, c.x, c.y); } }
    for (const b of blips) if (b.exit) this.exit(b, at(b.x, b.z), S);
    const p = this.bigMap ? at(x, z) : { x: S / 2, y: S / 2 }; g.save(); g.translate(p.x, p.y); g.rotate(this.bigMap ? -yaw : 0); if (this.bigMap) { g.scale(1.7, 1.7); g.strokeStyle = '#000c'; g.lineWidth = 3; } g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -8); g.lineTo(6, 7); g.lineTo(0, 3.5); g.lineTo(-6, 7); g.closePath(); if (this.bigMap) g.stroke(); g.fill(); g.restore(); if (!this.bigMap) { g.strokeStyle = '#a8895870'; g.lineWidth = 2; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 2, 0, 7); g.stroke(); }
  }

  /** 撤离点徽记：没开放是深底绿圈，开放后整个变亮绿并向外扩散；超出小地图时用尖角指出方向 */
  private exit(b: Blip, p: { x: number; y: number; far: boolean }, S: number) {
    const g = this.map, big = this.bigMap, { open, note } = b.exit!, r = big ? 19 : 12, green = open ? '#5cf0a0' : '#62b88a'; g.save(); g.translate(p.x, p.y);
    if (open) { const k = (performance.now() / 1400) % 1; g.globalAlpha = 1 - k; g.strokeStyle = green; g.lineWidth = big ? 4 : 2.5; g.beginPath(); g.arc(0, 0, r * (1 + k * 0.9), 0, 7); g.stroke(); g.globalAlpha = 1; }
    if (p.far) { g.save(); g.rotate(Math.atan2(p.y - S / 2, p.x - S / 2)); g.fillStyle = green; g.beginPath(); g.moveTo(r + 6, 0); g.lineTo(r - 2, -6); g.lineTo(r - 2, 6); g.fill(); g.restore(); }
    g.beginPath(); g.arc(0, 0, r, 0, 7); g.strokeStyle = '#000c'; g.lineWidth = big ? 8 : 5; g.stroke(); g.fillStyle = open ? green : '#0c2419'; g.fill(); g.strokeStyle = open ? '#eafff2' : green; g.lineWidth = big ? 3.5 : 2.5; g.stroke();
    g.fillStyle = open ? '#06281a' : '#b8f5d2'; g.font = `800 ${r * 1.3}px "Segoe UI",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(b.label ?? '', 0, 1);
    if (big) { const side = p.x > S / 2 ? -1 : 1, name = `撤离点 ${b.label}`, x = side * (r + 10); g.font = '700 21px "Microsoft YaHei",sans-serif'; const w = g.measureText(name).width; g.font = '600 17px "Microsoft YaHei",sans-serif'; const W = Math.max(w, g.measureText(note).width) + 18; g.fillStyle = '#07140ee0'; g.fillRect(side > 0 ? x : x - W, -27, W, 54); g.fillStyle = green; g.fillRect(side > 0 ? x : x - 3, -27, 3, 54); g.textAlign = side > 0 ? 'left' : 'right'; g.fillText(note, x + side * 10, 14); g.fillStyle = '#eafff2'; g.font = '700 21px "Microsoft YaHei",sans-serif'; g.fillText(name, x + side * 10, -11); }
    g.restore();
  }

  private htmls = new Map<string, string>();
  private html(id: string, v: string) { if (this.htmls.get(id) === v) return; this.htmls.set(id, v); $(id).innerHTML = v; }
  /** 一次性遗物的长按进度 */
  hold(k: number) { const e = $('skRelic'), v = k.toFixed(2); if (e.style.getPropertyValue('--hold') !== v) e.style.setProperty('--hold', v); }
  update(dt: number, s: HudState, cam: THREE.PerspectiveCamera) {
    const f = s.f, me = s.me, style = (id: string, k: string, v: string) => { const n = parseFloat(v), s = Number.isFinite(n) && v.endsWith('%') ? `${n.toFixed(1)}%` : Number.isFinite(n) && k.startsWith('--') ? n.toFixed(3) : v, key = id + k; if (this.styles.get(key) === s) return; this.styles.set(key, s); $(id).style.setProperty(k, s); }; // 数值没变就不碰样式，省下整页的重新排版
    this.hitT -= dt; this.hurtT = Math.max(0, this.hurtT - dt * 1.3); $('hitmark').style.opacity = this.hitT > 0 ? '1' : '0'; $('hurtdir').style.opacity = String(this.hurtT); if (this.bannerT > 0 && (this.bannerT -= dt) <= 0) $('banner').classList.remove('on');
    for (const [k, el] of this.tags) if (!this.used.has(k)) { el.remove(); this.tags.delete(k); } this.used.clear();
    this.nums = this.nums.filter(n => { n.t += dt; if (n.t > 0.75) { n.el.remove(); return false; } const p = this.project(n.p, cam), k = n.t / 0.75; n.el.style.opacity = p.behind ? '0' : String(1 - k * k); n.el.style.transform = `translate(-50%,-50%) translate(${(p.x * 0.5 + 0.5) * innerWidth + n.dx * k}px,${(0.5 - p.y * 0.5) * innerHeight - 46 * k}px) scale(${1 + 0.5 * Math.max(0, 1 - k * 6)})`; return true; });
    if (me) {
      const [hp, sh, ar] = me.hp, [mh, ms, ma] = me.mx, total = mh + ms + ma; style('barHp', 'width', `${(hp / total) * 100}%`); style('barArmor', 'width', `${(ar / total) * 100}%`); style('barShield', 'width', `${(sh / total) * 100}%`); style('barLag', 'width', `${((hp + ar + sh) / total) * 100}%`); style('bar', '--seg', `${(25 / total) * 100}%`); text('hpText', String(Math.ceil(hp + sh + ar))); text('hpMax', `/ ${Math.round(total)}`); const low = hp / mh < 0.35; $('health').classList.toggle('low', low);
      if (hp + sh + ar < this.lastHp - 1) { $('bar').classList.remove('shake'); void $('bar').offsetWidth; $('bar').classList.add('shake'); } this.lastHp = hp + sh + ar; this.hurtK = Math.max(this.hurtT * 0.6, low ? 0.45 + Math.sin(performance.now() / 180) * 0.12 : 0); if (low && (this.beatT -= dt) <= 0) { this.beatT = 0.95; this.heartbeat(); }
      text('lvl', `Lv ${me.lv}`); style('medal', '--xp', String(me.xp)); show('casting', me.med[0] > 0); if (me.med[0] > 0) style('castBar', 'width', `${(1 - me.med[0] / me.med[1]) * 100}%`); show('extract', me.ex[0] > 0.05); if (me.ex[0] > 0.05) { style('extractBar', 'width', `${(me.ex[0] / me.ex[1]) * 100}%`); text('extractT', `正在撤离  ${Math.max(0, me.ex[1] - me.ex[0]).toFixed(1)}`); }
      const bf = `${me.bf & 1 ? '<i class="b1">⚔️ 以血还血</i>' : ''}${me.bf & 2 ? '<i class="b2">🌑 影袭</i>' : ''}${me.bf & 4 ? '<i class="b4">🧨 高压</i>' : ''}${f.fury ? `<i class="b1">🐺 ×${f.fury}</i>` : ''}`; if (this.buff !== bf) { this.buff = bf; $('buffs').innerHTML = bf; } const own = this.marks(unpackMarks(me.mk)); if (this.selfMk !== own) { this.selfMk = own; $('selfMk').innerHTML = own; }
      text('status', `击杀 ${me.k} · ${Math.round(s.ping)} ms`);
      const rid = relicOf(s.relic), rs = $('skRelic'); rs.classList.toggle('has', !!rid); rs.classList.toggle('passive', !!rid && !RELICS[rid].cd); text('relicIco', rid ? RELICS[rid].icon : '◇'); rs.style.setProperty('--cd', String(rid && me.rl[1] > 1 ? Math.min(1, me.rl[0] / me.rl[1]) : 0)); text('skRelicT', rid && me.rl[0] > 0.1 && me.rl[1] ? me.rl[0].toFixed(0) : ''); show('gate', me.rl[2] > 0); if (me.rl[2] > 0) style('gateBar', 'width', `${me.rl[2] * 100}%`);
      const san = me.san, e = $('sanity'); style('barSan', 'width', `${san}%`); text('sanText', String(Math.ceil(san))); e.classList.toggle('low', san < 35); e.classList.toggle('gain', s.lit && san < 100 && me.dread < 0.3); style('sanEye', '--o', String(0.25 + (san / 100) * 0.75)); text('sanWhy', me.dread > 0.4 ? '恐惧侵蚀' : s.lit ? '灯光庇护' : s.curse ? `遗物低语 -${s.curse}/分` : '黑暗之中');
    }
    const h = HEROES[s.hero], mag = f.mods.mag; show('magBox', mag > 0); if (mag) { text('mag', f.reloadT > 0 ? '…' : String(f.mag)); text('magMax', f.reloadT > 0 ? '重新凝聚' : `/ ${mag}`); $('mag').classList.toggle('low', f.mag <= mag * 0.25); }
    const sk = (id: string, n: number, cd: number, max: number, many: boolean) => { this.ready(id, n > 0); style(id, '--cd', String(n > 0 ? 0 : cd / max)); text(`${id}T`, n > 0 ? '' : cd.toFixed(cd < 3 ? 1 : 0)); text(`${id}N`, many ? String(n) : ''); }; sk('skShift', f.shift, f.shift < f.mods.shiftMax ? f.shiftCd : 0, f.mods.shiftCd, f.mods.shiftMax > 1); if (f.mods.skillMax) sk('skSkill', f.skill, f.skill < f.mods.skillMax ? f.skillCd : 0, f.mods.skillCd, f.mods.skillMax > 1); $('skSkill').classList.toggle('locked', !f.mods.skillMax); if (!f.mods.skillMax) text('skSkillT', `${GROW.skillAt}级`); $('ult').classList.toggle('locked', !f.mods.ultOn); const ac = s.hero === 'rivet' ? 4.5 : SPELL.whisper.cd; sk('skAlt', f.altCd > 0 ? 0 : 1, f.altCd, ac, false); show('chargeBox', (s.hero === 'rivet' && f.altT > 0) || (s.hero === 'binder' && f.altT > 0)); style('chargeBar', 'width', `${(s.hero === 'rivet' ? f.altT : f.altT / SPELL.whisper.charge) * 100}%`);
    const count = (k: string) => s.bag.filter(i => ITEMS[i[1]].kind === k).length, meds = count('med'), cells = count('tonic'); $('skMed').classList.toggle('ready', meds > 0); text('skMedN', meds ? String(meds) : ''); $('skTonic').classList.toggle('ready', cells > 0); text('skTonicN', cells ? String(cells) : '');
    const ut = h.ult.time, uk = f.ultT > 0 ? f.ultT / ut : f.ult; style('ult', '--k', String(uk)); this.ready('ult', f.ult >= 1 && f.mods.ultOn); $('ult').classList.toggle('active', f.ultT > 0); text('ultT', !f.mods.ultOn ? `${GROW.ultAt}级` : f.ultT > 0 ? f.ultT.toFixed(1) : f.ult >= 1 ? '就绪' : `${Math.floor(f.ult * 100)}%`);
    text('timer', clock(s.left)); $('timer').classList.toggle('low', s.left < 90); $('threat').innerHTML === '' && ($('threat').innerHTML = '<i></i>'.repeat(MATCH.threatMax)); [...$('threat').children].forEach((e, i) => e.classList.toggle('on', i < s.threat)); show('prompt', !!s.prompt && !s.open); this.html('prompt', s.prompt); show('pending', s.pending > 0); this.html('pending', `<kbd class="cap">C</kbd>缔结契约${s.pending > 1 ? ` ×${s.pending}` : ''}`); text('objective', s.objective); const load = s.bag.reduce((x, i) => x + ITEMS[i[1]].size, 0); this.html('bagInfo', `<kbd class="cap">Tab</kbd>背包 ${load}/${s.cap}<s style="--k:${Math.min(100, (load / s.cap) * 100).toFixed(0)}%;--c:${load >= s.cap ? '#e05a40' : '#c89a4a'}"></s><em>£${valueOf(s.bag.map(i => i[1])).toLocaleString()}</em>`);
    show('stance', s.sneak || s.watched); text('stance', s.watched ? '◉ 有东西在盯着你' : '潜行中'); $('stance').classList.toggle('hot', s.watched);
    show('cross', !s.open && !!me); $('hud').classList.toggle('dead', !me); $('cloak').style.opacity = f.cloakT > 0 ? '1' : '0'; $('ultGlow').style.opacity = f.ultT > 0.6 || f.rageT > 0 ? '1' : '0';
  }
}
