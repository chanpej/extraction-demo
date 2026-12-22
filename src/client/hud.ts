import * as THREE from 'three';
import { TIER_NAME, augment, type AugId } from '../sim/build';
import { AGENTS, MATCH, type AgentId } from '../sim/config';
import type { Fighter } from '../sim/fighter';
import { ITEMS, RARITY_COLOR, isFree, valueOf } from '../sim/items';
import type { Item, S2C, SelfState } from '../sim/protocol';
import { HALF } from '../sim/world';
import { settings } from './settings';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const show = (id: string, v: boolean) => $(id).classList.toggle('hidden', !v);
export const text = (id: string, v: string) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
export const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
let icons: Record<string, string> = {}; export const setIcons = (i: Record<string, string>) => { icons = i; };
export const icon = (id: string) => (icons[id] ? `<img src="${icons[id]}" alt="">` : `<span class="emo">${ITEMS[id].icon}</span>`);
/** 统一的物品格子 */
export const cell = (id: string, attr = '', extra = '') => { const d = ITEMS[id]; return `<button class="cell k-${d.kind}" style="--c:${RARITY_COLOR[d.rarity]}" ${attr} title="${esc(`${d.name}\n${d.desc}\n占 ${d.size} 格 · 价值 ¥${d.value}`)}">${icon(id)}<b>${d.name}</b><small>${extra || (isFree(id) ? '标配' : `¥${d.value}`)}</small></button>`; };

export interface HudState { me: SelfState | null; f: Fighter; agent: AgentId; left: number; threat: number; ping: number; prompt: string; pending: number; cross: number; scoped: boolean; bag: Item[]; cap: number; objective: string; open: boolean }
interface Num { el: HTMLElement; p: THREE.Vector3; t: number; dx: number }
export interface Blip { x: number; z: number; c: string; s?: number; edge?: boolean; label?: string }

export class Hud {
  private hitT = 0; private hurtT = 0; private nums: Num[] = []; private tags = new Map<string, HTMLElement>(); private used = new Set<string>(); private map = $<HTMLCanvasElement>('minimap').getContext('2d')!; private bigMap = false; private bannerT = 0; private lastHp = 0; private beatT = 0; hurtK = 0; heartbeat: () => void = () => {};
  reset(agent: AgentId) {
    const a = AGENTS[agent]; $('skillIco').textContent = a.icon; $('ultIco').textContent = a.ultIcon; text('skillName', a.skill); text('ultName', a.ult); this.tags.forEach(t => t.remove()); this.tags.clear(); this.nums.forEach(n => n.el.remove()); this.nums = []; $('feed').innerHTML = $('notes').innerHTML = $('augRow').innerHTML = ''; this.hitT = this.hurtT = this.bannerT = 0; $('banner').classList.remove('on'); this.toggleMap(false);
  }
  toggleMap(v = !this.bigMap) { this.bigMap = v; $('mapBox').classList.toggle('big', v); const c = $<HTMLCanvasElement>('minimap'); c.width = c.height = v ? 900 : 220; }
  note(m: string, c = '#fff') { if (($('notes').firstChild as HTMLElement | null)?.textContent === m) return; const d = document.createElement('div'); d.textContent = m; d.style.color = c; $('notes').prepend(d); setTimeout(() => d.remove(), 3600); while ($('notes').children.length > 5) $('notes').lastChild!.remove(); }
  loot(id: string) { const d = ITEMS[id]; this.note(`+ ${d.name}`, RARITY_COLOR[d.rarity]); }
  banner(m: string, sub = '', c = '#fff') { text('bannerT', m); text('bannerS', sub); $('bannerT').style.color = c; $('banner').classList.add('on'); this.bannerT = 2.4; }
  kill(a: string, b: string, g: string, mine: boolean) { const d = document.createElement('div'); if (mine) d.className = 'mine'; const s = (t: string) => { const e = document.createElement('span'); e.textContent = t; return e; }; if (a) { d.append(s(a)); const w = document.createElement('i'); w.innerHTML = g ? icon(g) : '⚔️'; d.append(w); } d.append(s(b)); $('feed').prepend(d); setTimeout(() => d.remove(), 6000); while ($('feed').children.length > 5) $('feed').lastChild!.remove(); }
  hit(k: number) { this.hitT = 0.18; $('hitmark').className = ['', 'head', 'kill', 'block'][k]; }
  hurt(angle: number) { this.hurtT = 1; $('hurtdir').style.transform = `rotate(${angle}rad)`; }
  number(p: THREE.Vector3, n: number, k: number) { if (!settings.numbers || n < 1) return; const el = document.createElement('div'); el.className = `num n${k}`; el.textContent = String(n); $('world').append(el); this.nums.push({ el, p: p.clone().add(new THREE.Vector3(0, 0.25, 0)), t: 0, dx: (Math.random() - 0.5) * 40 }); if (this.nums.length > 26) this.nums.shift()!.el.remove(); }

  project(p: THREE.Vector3, cam: THREE.PerspectiveCamera) { const v = p.clone().applyMatrix4(cam.matrixWorldInverse), behind = v.z > 0; v.applyMatrix4(cam.projectionMatrix); return { x: v.x, y: v.y, behind }; }
  /** 世界坐标上的标签；clampEdge 时贴在屏幕边缘 */
  tag(key: string, p: THREE.Vector3, cam: THREE.PerspectiveCamera, cls: string, html: string, clampEdge = false) {
    let { x, y, behind } = this.project(p, cam); this.used.add(key); let el = this.tags.get(key); if (!el) { el = document.createElement('div'); $('world').append(el); this.tags.set(key, el); }
    if (clampEdge) { if (behind) { x = -x; y = -0.5; if (Math.abs(x) < 0.86) x = Math.sign(x || 1) * 0.86; } x = Math.max(-0.88, Math.min(0.88, x)); y = Math.max(-0.5, Math.min(0.74, y)); } else if (behind || Math.abs(x) > 1.1 || Math.abs(y) > 1.1) { el.style.display = 'none'; return; }
    el.style.display = ''; if (el.className !== `tag ${cls}`) el.className = `tag ${cls}`; if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; } el.style.transform = `translate(-50%,-50%) translate(${((x * 0.5 + 0.5) * innerWidth).toFixed(1)}px,${((0.5 - y * 0.5) * innerHeight).toFixed(1)}px)`;
  }
  augments(own: AugId[]) { $('augRow').innerHTML = own.map(i => { const a = augment(i); return `<i class="${a.tier}">${a.icon}</i>`; }).join(''); }
  choices(m: Extract<S2C, { t: 'aug' }> | null, solo: boolean) {
    show('choose', !!m); if (!m) return; $('choose').classList.toggle('live', !solo); $('cards').innerHTML = m.choices.map((id, i) => { const a = augment(id); return `<button class="aug ${a.tier}" data-act="pick" data-i="${i}"><em>${TIER_NAME[a.tier]}</em><span class="big">${a.icon}</span><b>${a.name}</b><p>${a.desc}</p><kbd>${i + 1}</kbd></button>`; }).join(''); const b = $<HTMLButtonElement>('reroll'); b.disabled = m.rerolls <= 0; b.textContent = `[R] 刷新（剩 ${m.rerolls} 次）`; text('chooseTip', solo ? '游戏已暂停 · 按 1 / 2 / 3 或点击选择' : '对局仍在进行！按 1 / 2 / 3 选择，C 收起');
  }
  bag(s: { gear: { w: [string, string]; armor: string | null; pack: string | null }; bag: Item[]; cap: number; armor: number; box: { name: string; items: Item[]; hidden: number } | null; open: boolean; wi: number }) {
    show('panel', s.open); if (!s.open) return; const b = s.box; show('boxCol', !!b);
    if (b) { text('boxName', b.name); $('boxItems').innerHTML = b.items.map(i => cell(i[1], `data-act="take" data-u="${i[0]}"`)).join('') + Array(b.hidden).fill('<div class="cell unk"><span class="emo">❔</span><b>搜索中…</b><small></small></div>').join('') || '<p class="dim">已经搜空了</p>'; }
    const slot = (id: string | null, name: string, on = false) => `<div class="slot ${on ? 'on' : ''}"><label>${name}</label>${id ? cell(id, 'disabled') : '<div class="cell none"><small>空</small></div>'}</div>`; $('gearRow').innerHTML = slot(s.gear.w[0], '主武器 [1]', s.wi === 0) + slot(s.gear.w[1], '副武器 [2]', s.wi === 1) + slot(s.gear.armor, '护甲') + slot(s.gear.pack, '背包');
    text('bagName', `背包 ${s.bag.reduce((a, i) => a + ITEMS[i[1]].size, 0)} / ${s.cap} 格 · ¥${valueOf(s.bag.map(i => i[1]))}`); $('bagItems').innerHTML = s.bag.map(i => cell(i[1], `data-act="bagItem" data-u="${i[0]}"`, i[2] === undefined ? '' : `耐久 ${i[2]}`)).join('') || '<p class="dim">背包是空的</p>';
  }

  minimap(src: HTMLCanvasElement, x: number, z: number, yaw: number, blips: Blip[], places: readonly { n: string; x: number; z: number }[]) {
    const g = this.map, S = g.canvas.width, k = src.width / (HALF * 2), zoom = this.bigMap ? S / src.width : (S / 2 / 46) / k, rot = this.bigMap ? 0 : yaw; g.save(); g.clearRect(0, 0, S, S); if (!this.bigMap) { g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 2, 0, 7); g.clip(); } g.fillStyle = '#17212bd0'; g.fillRect(0, 0, S, S); g.translate(S / 2, S / 2); g.rotate(rot); g.scale(zoom, zoom); if (!this.bigMap) g.translate(-(x + HALF) * k, -(z + HALF) * k); else g.translate(-src.width / 2, -src.width / 2); g.drawImage(src, 0, 0); g.restore();
    const at = (bx: number, bz: number) => { if (this.bigMap) return { x: (bx + HALF) * k * zoom, y: (bz + HALF) * k * zoom, far: false }; const dx = (bx - x) * k * zoom, dz = (bz - z) * k * zoom, c = Math.cos(rot), s = Math.sin(rot); let px = dx * c - dz * s, py = dx * s + dz * c; const l = Math.hypot(px, py), m = S / 2 - 12, far = l > m; if (far) { px *= m / l; py *= m / l; } return { x: px + S / 2, y: py + S / 2, far }; };
    for (const b of blips) { const p = at(b.x, b.z); if (p.far && !b.edge) continue; const r = (b.s ?? 4) * (this.bigMap ? 1.6 : 1); g.fillStyle = b.c; g.strokeStyle = '#0008'; g.lineWidth = 1.5; g.beginPath(); g.arc(p.x, p.y, r, 0, 7); g.fill(); g.stroke(); if (b.label) { g.fillStyle = '#10202c'; g.font = `700 ${r * 1.5}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(b.label, p.x, p.y + 0.5); } }
    if (this.bigMap) { g.font = '700 17px "Microsoft YaHei",sans-serif'; g.textAlign = 'center'; g.fillStyle = '#e8f1f8'; g.strokeStyle = '#000b'; g.lineWidth = 4; for (const q of places) { const c = at(q.x, q.z); g.strokeText(q.n, c.x, c.y); g.fillText(q.n, c.x, c.y); } }
    const p = this.bigMap ? at(x, z) : { x: S / 2, y: S / 2 }; g.save(); g.translate(p.x, p.y); g.rotate(this.bigMap ? -yaw : 0); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -8); g.lineTo(6, 7); g.lineTo(0, 3.5); g.lineTo(-6, 7); g.fill(); g.restore(); if (!this.bigMap) { g.strokeStyle = '#ffffff50'; g.lineWidth = 2; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 2, 0, 7); g.stroke(); }
  }

  update(dt: number, s: HudState, cam: THREE.PerspectiveCamera) {
    const f = s.f, me = s.me, style = (id: string, k: string, v: string) => $(id).style.setProperty(k, v); this.hitT -= dt; this.hurtT = Math.max(0, this.hurtT - dt * 1.3); $('hitmark').style.opacity = this.hitT > 0 ? '1' : '0'; $('hurtdir').style.opacity = String(this.hurtT); if (this.bannerT > 0 && (this.bannerT -= dt) <= 0) $('banner').classList.remove('on');
    for (const [k, el] of this.tags) if (!this.used.has(k)) { el.remove(); this.tags.delete(k); } this.used.clear();
    this.nums = this.nums.filter(n => { n.t += dt; if (n.t > 0.75) { n.el.remove(); return false; } const p = this.project(n.p, cam), k = n.t / 0.75; n.el.style.opacity = p.behind ? '0' : String(1 - k * k); n.el.style.transform = `translate(-50%,-50%) translate(${(p.x * 0.5 + 0.5) * innerWidth + n.dx * k}px,${(0.5 - p.y * 0.5) * innerHeight - 46 * k}px) scale(${1 + 0.5 * Math.max(0, 1 - k * 6)})`; return true; });
    if (me) {
      const [hp, sh, ar] = me.hp, [mh, ms, ma] = me.mx, total = mh + ms + ma; style('barHp', 'width', `${(hp / total) * 100}%`); style('barArmor', 'width', `${(ar / total) * 100}%`); style('barShield', 'width', `${(sh / total) * 100}%`); style('bar', '--seg', `${(25 / total) * 100}%`); text('hpText', String(Math.ceil(hp + sh + ar))); text('hpMax', `/ ${Math.round(total)}`); const low = hp / mh < 0.35; $('health').classList.toggle('low', low);
      if (hp + sh + ar < this.lastHp - 1) { $('bar').classList.remove('shake'); void $('bar').offsetWidth; $('bar').classList.add('shake'); } this.lastHp = hp + sh + ar; this.hurtK = Math.max(this.hurtT * 0.6, low ? 0.45 + Math.sin(performance.now() / 180) * 0.12 : 0); if (low && (this.beatT -= dt) <= 0) { this.beatT = 0.95; this.heartbeat(); }
      text('lvl', `Lv ${me.lv}`); style('xpBar', 'width', `${me.xp * 100}%`); show('casting', me.med[0] > 0); if (me.med[0] > 0) style('castBar', 'width', `${(1 - me.med[0] / me.med[1]) * 100}%`); show('extract', me.ex[0] > 0.05); if (me.ex[0] > 0.05) { style('extractBar', 'width', `${(me.ex[0] / me.ex[1]) * 100}%`); text('extractT', `正在撤离  ${Math.max(0, me.ex[1] - me.ex[0]).toFixed(1)}`); }
      text('status', `击杀 ${me.k} · ${Math.round(s.ping)} ms`);
    }
    const d = f.gun(), a = f.ammo[f.wi]; text('ammo', f.overload ? '∞' : String(a.mag)); text('reserve', `/ ${a.reserve}`); $('ammo').classList.toggle('low', !f.overload && a.mag <= f.magOf(f.wi) * 0.25); const gi = $('gunIco'); if (gi.dataset.id !== f.slots.join() + f.wi) { gi.dataset.id = f.slots.join() + f.wi; gi.innerHTML = [0, 1].map(i => `<div class="${i === f.wi ? 'on' : ''}" style="--c:${RARITY_COLOR[ITEMS[f.slots[i]].rarity]}">${icon(f.slots[i])}<span>${i + 1}</span></div>`).join(''); } text('gunName', f.reloadT > 0 ? '换弹中…' : d.name);
    const sk = (id: string, n: number, cd: number, max: number, many: boolean) => { const e = $(id); e.classList.toggle('ready', n > 0); e.style.setProperty('--cd', String(n > 0 && !cd ? 0 : cd / max)); text(`${id}T`, n > 0 ? (many ? `×${n}` : '') : cd.toFixed(cd < 3 ? 1 : 0)); }; sk('skDash', f.dashes, f.dashes < f.mods.dashMax ? f.dashCd : 0, f.mods.dashCd, true); sk('skSkill', f.skill, f.skill < f.mods.skillMax ? f.skillCd : 0, f.mods.skillCd, f.mods.skillMax > 1);
    const count = (k: string) => s.bag.filter(i => ITEMS[i[1]].kind === k).length, meds = count('med'), cells = count('cell'); $('skMed').classList.toggle('ready', meds > 0); text('skMedT', `×${meds}`); $('skCell').classList.toggle('ready', cells > 0); text('skCellT', `×${cells}`);
    const ut = AGENTS[s.agent].ultTime + f.mods.ultBonus, uk = f.ultT > 0 ? f.ultT / ut : f.ult; style('ult', '--k', String(uk)); $('ult').classList.toggle('ready', f.ult >= 1); $('ult').classList.toggle('active', f.ultT > 0); text('ultT', f.ultT > 0 ? f.ultT.toFixed(1) : f.ult >= 1 ? 'Q' : `${Math.floor(f.ult * 100)}%`);
    text('timer', clock(s.left)); $('timer').classList.toggle('low', s.left < 90); $('threat').innerHTML === '' && ($('threat').innerHTML = '<i></i>'.repeat(MATCH.threatMax)); [...$('threat').children].forEach((e, i) => e.classList.toggle('on', i < s.threat)); show('prompt', !!s.prompt && !s.open); text('prompt', s.prompt); show('pending', s.pending > 0); text('pending', `按 C 选择海克斯 ×${s.pending}`); text('objective', s.objective); text('bagInfo', `背包 ${s.bag.reduce((x, i) => x + ITEMS[i[1]].size, 0)}/${s.cap} · ¥${valueOf(s.bag.map(i => i[1]))}`);
    style('cross', '--gap', `${s.cross.toFixed(1)}px`); show('cross', !s.open && !s.scoped && !!me); $('cross').className = `${$('cross').classList.contains('hidden') ? 'hidden ' : ''}x-${d.type}`; show('scope', s.scoped); $('hud').classList.toggle('dead', !me); $('cloak').style.opacity = f.cloakT > 0 ? '1' : '0'; $('ultGlow').style.opacity = f.ultT > 0.6 ? '1' : '0'; $('ultGlow').style.setProperty('--c', `#${AGENTS[s.agent].color.toString(16).padStart(6, '0')}`);
  }
}
