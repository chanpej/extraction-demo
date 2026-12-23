import { GROUPS, GROUP_IDS, ITEMS, RARITY_COLOR, RARITY_NAME, SLOT, brief, groupOf, versus, type Group, type Worn } from '../sim/items';
import { FACS, sellPrice, wantedBy } from '../sim/office';
import type { Profile } from '../sim/profile';

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), $ = (id: string) => document.getElementById(id)!;
/** 悬浮说明要用到的背景：身上穿的、存档。对局里和事务所里各设一次 */
const now: { worn: Worn | null; p: Profile | null } = { worn: null, p: null };
export const setWorn = (w: Worn | null) => { now.worn = w; };
export const setOwner = (p: Profile | null) => { now.p = p; };
export const owner = () => now.p;

const VS = { new: ['＋', '可装备'], up: ['▲', '更好'], same: ['＝', '同级'], down: ['▼', '更差'] } as const;
export interface Show { attr?: string; /** 数量 */ n?: number; /** 最后一行，默认是效果或价值 */ line?: string; /** 护甲剩余耐久 */ dur?: number; /** 和身上穿的比一比 */ vs?: boolean; /** 鼠标悬停时说明能做什么 */ hint?: string; cls?: string }
/** 统一的物品格子。装备是蓝色的方格，写着部位和效果；补给是绿色；财物是金色圆角，只写价钱 */
export function cell(id: string, o: Show = {}): string {
  const d = ITEMS[id], g = groupOf(id), v = o.vs && now.worn ? versus(id, now.worn) : null, need = g === 'loot' && now.p ? wantedBy(now.p, id).length : 0;
  return `<button class="cell g-${g} r${d.rarity} ${v ? `v-${v.k}` : ''} ${o.cls ?? ''}" style="--c:${RARITY_COLOR[d.rarity]}" data-item="${id}" ${o.hint ? `data-hint="${esc(o.hint)}"` : ''} ${o.dur === undefined ? '' : `data-dur="${o.dur}"`} ${o.attr ?? ''} aria-label="${esc(`${GROUPS[g].name} ${d.name}`)}"><i class="tag1">${need ? '🔧 升级要用' : SLOT[d.kind]}</i>${o.n && o.n > 1 ? `<i class="num1">×${o.n}</i>` : ''}<span class="emo">${d.icon}</span><b>${d.name}</b><small>${o.line ?? (g === 'loot' ? `<em>£${d.value.toLocaleString()}</em>` : o.dur !== undefined && o.dur < (d.power ?? 0) ? `耐久 ${o.dur} / ${d.power}` : brief(id))}</small>${v ? `<i class="vs">${VS[v.k][0]}${VS[v.k][1]}</i>` : ''}</button>`;
}
export const none = (label = '空') => `<div class="cell none"><small>${label}</small></div>`;
/** 身上的一个栏位 */
export const slot = (name: string, id: string | null, o: Show = {}) => `<div class="slot">${id ? cell(id, o) : none(name)}</div>`;
/** 装备栏五格 */
export const wornRow = (w: Worn, o: (slot: string) => Show = () => ({ attr: 'disabled' }), dur?: number) => slot('护符', w.c[0], o('c0')) + slot('护符', w.c[1], o('c1')) + slot('护甲', w.armor, { ...o('armor'), dur }) + slot('背包', w.pack, o('pack')) + slot('遗物 [T]', w.r, o('r'));

export interface Zone { id: string; html: string; /** 件数 */ n?: number }
/** 按 装备 / 补给 / 财物 分成三块；顺序和位置固定，东西再多也不会混在一起 */
export function zones(list: Zone[], tips: Record<Group, string>, o: { always?: boolean; right?: Partial<Record<Group, string>>; empty?: Partial<Record<Group, string>> } = {}): string {
  const rank: Record<string, number> = { relic: 0, charm: 1, armor: 2, pack: 3, med: 4, tonic: 5, loot: 6 };
  return GROUP_IDS.map(g => { const l = list.filter(x => groupOf(x.id) === g).sort((a, b) => rank[ITEMS[a.id].kind] - rank[ITEMS[b.id].kind] || ITEMS[b.id].value - ITEMS[a.id].value); if (!l.length && !o.always) return ''; return `<div class="zone z-${g} ${l.length ? '' : 'bare'}"><h4><span>${GROUPS[g].icon} ${GROUPS[g].name}</span><b>${l.reduce((s, x) => s + (x.n ?? 1), 0)}</b><small>${tips[g]}</small>${o.right?.[g] ?? ''}</h4><div class="grid">${l.map(x => x.html).join('') || `<p class="dim">${o.empty?.[g] ?? '没有'}</p>`}</div></div>`; }).join('');
}
/** 相同的东西叠成一格，记住第一件的位置 */
export function stacks(ids: readonly string[]): { id: string; i: number; n: number }[] { const m = new Map<string, { id: string; i: number; n: number }>(); ids.forEach((id, i) => { const s = m.get(id); if (s) s.n++; else m.set(id, { id, i, n: 1 }); }); return [...m.values()]; }

/** 悬浮说明 */
function tip(id: string, hint = '', dur?: string): string {
  const d = ITEMS[id], g = groupOf(id), v = now.worn ? versus(id, now.worn) : null, p = now.p, line = (a: string, b: string) => `<div><span>${a}</span><b>${b}</b></div>`;
  const can = g === 'gear' ? `<p class="can">✔ 可以装备 · ${SLOT[d.kind]}栏</p>` : g === 'use' ? `<p class="can use">✔ 可以使用 · 按 ${d.kind === 'med' ? 'H' : 'G'}</p>` : '<p class="can no">✖ 不能装备，带出去卖钱或升级设施</p>';
  const cmp = v?.old ? `<p class="cmp v-${v.k}"><span>${VS[v.k][0]}</span>身上是 <b>${ITEMS[v.old].name}</b>（${brief(v.old)}）</p>` : v ? '<p class="cmp v-new">这个栏位还空着</p>' : '';
  const facs = g === 'loot' && p ? wantedBy(p, id) : [];
  return `<header><span class="emo">${d.icon}</span><div><b style="color:${RARITY_COLOR[d.rarity]}">${d.name}</b><small>${RARITY_NAME[d.rarity]} · ${GROUPS[g].name} · ${SLOT[d.kind]}</small></div></header>${can}${d.kind === 'relic' ? `<p><em>得</em> ${d.gain}</p><p><i>失</i> ${d.curse}</p>` : `<p>${d.desc}</p>`}${cmp}${facs.length ? `<p class="fac">🔧 升级${facs.map(f => FACS[f].name).join('、')}要用</p>` : ''}<div class="facts">${line('占用', `${d.size} 格`)}${line('售价', `£${(p ? sellPrice(p, id) : d.value).toLocaleString()}`)}${dur ? line('耐久', `${dur} / ${d.power}`) : ''}${d.mad ? line('理智流失', `${d.mad} / 分钟`) : ''}</div>${hint ? `<footer>${hint}</footer>` : ''}`;
}
/** 鼠标移到任何物品格子上都会显示说明 */
export function watchTips() {
  const box = $('tip'); let at: HTMLElement | null = null; const hide = () => { at = null; box.classList.add('hidden'); };
  addEventListener('mouseover', e => {
    const c = (e.target as HTMLElement).closest?.<HTMLElement>('[data-item]') ?? null; if (c === at) return; if (!c) { hide(); return; } at = c; box.innerHTML = tip(c.dataset.item!, c.dataset.hint, c.dataset.dur); box.classList.remove('hidden');
    const r = c.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, x = r.right + 10 + w < innerWidth ? r.right + 10 : r.left - 10 - w; box.style.transform = `translate(${Math.max(8, x)}px,${Math.max(8, Math.min(innerHeight - h - 8, r.top - 6))}px)`;
  });
  addEventListener('mousedown', hide); addEventListener('wheel', hide, { passive: true }); addEventListener('keydown', hide); setInterval(() => { if (at && !at.isConnected) hide(); }, 250);
}
