import { BRANCHES, TALENTS, TIER_NEED, below, buildMods, unlocked } from '../sim/build';
import { HEROES, HERO_IDS, type HeroId } from '../sim/config';
import { ITEMS, SHOP_ITEMS, brief, buyPrice, groupOf, valueOf } from '../sim/items';
import { FACS, FAC_IDS, FIND, GOALS, GOAL_GIFT, GOAL_IDS, MASTER_GIFT, MASTER_MAX, RECIPES, canPay, countOf, deals, goalReady, master, nextCost, sellAll, spare, stashMax, supplies, titleOf, type Cost } from '../sim/office';
import { BRING_MAX, pointsLeft, type Profile } from '../sim/profile';
import { cell, slot, stacks, wornRow, zones } from './item';

const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`, pound = (n: number) => `£${Math.round(n).toLocaleString()}`;
const btn = (act: string, label: string, cls = '', extra = '') => `<button class="${cls}" data-act="${act}" ${extra}>${label}</button>`;
const bar = (k: number, cls = '') => `<div class="track ${cls}"><div style="width:${(Math.min(1, Math.max(0, k)) * 100).toFixed(1)}%"></div></div>`;
const pips = (n: number, max: number) => `<span class="pips">${Array.from({ length: max }, (_, i) => `<s class="${i < n ? 'on' : ''}"></s>`).join('')}</span>`;
export const worth = (p: Profile) => valueOf([...p.load.c.filter(x => x !== null), ...(p.load.armor ? [p.load.armor] : []), ...(p.load.pack ? [p.load.pack] : []), ...(p.load.r ? [p.load.r] : []), ...p.load.bag]);
/** 各页面右上角的提醒数字 */
export const badges = (p: Profile) => ({ talent: pointsLeft(p), office: FAC_IDS.filter(f => { const c = nextCost(p, f); return c && canPay(p, c); }).length, dossier: GOAL_IDS.filter(g => goalReady(p, g)).length });

// ---------- 携带 ----------
export function loadout(p: Profile): string {
  const l = p.load, free = supplies(p);
  return `<div class="worn"><h5>穿戴</h5><div class="load">${wornRow(l, s => ({ attr: `data-act="unequip" data-slot="${s}"`, hint: '点击卸下' }))}</div><h5>补给 <small>最多 ${BRING_MAX} 件${free.length ? `，医务室另外免费配发 ${free.length} 件` : ''}</small></h5><div class="load">${Array.from({ length: BRING_MAX }, (_, i) => slot(`补给 ${i + 1}`, l.bag[i] ?? null, { attr: `data-act="unequip" data-slot="bag" data-i="${i}"`, hint: '点击放回储藏室' })).join('')}${free.length ? `<div class="slot free"><div class="cell none"><span class="emo">${free.map(i => ITEMS[i].icon).join('')}</span><small>免费配发</small></div></div>` : ''}</div></div>`;
}

/** 现在这身打扮进图时的属性；括号里是装备、学识和专精一共加了多少 */
function stats(p: Profile): string {
  const h = p.hero, lv = master(p.mast[h]).lv, m = buildMods(h, new Set(), p.talents, p.load, 99, lv), z = buildMods(h, new Set(), {}, { c: [null, null], pack: null }, 99, 1), pct = (a: number) => `${a > 0 ? '+' : ''}${Math.round(a * 100)}%`, row = (n: string, v: string, d = '') => `<div><span>${n}</span><b>${v}</b>${d ? `<em>${d}</em>` : ''}</div>`, more = (a: number, u = '') => (a ? `+${a}${u}` : '');
  return `<div class="stats"><h5>${HEROES[h].name}现在的属性 <small>装备 + 学识 + 专精</small></h5><div>${row('生命', String(m.hp), more(m.hp - z.hp))}${row('护盾', String(m.shield))}${row('护甲', String(p.load.armor ? ITEMS[p.load.armor].power : 0))}${row('伤害', pct(m.dmg - 1))}${row('移速', m.speed.toFixed(2), m.speed > z.speed ? pct(m.speed / z.speed - 1) : '')}${row('背包', `${m.bag} 格`, more(m.bag - z.bag))}${row('技能冷却', `${m.skillCd.toFixed(1)} 秒`, m.skillCd < z.skillCd ? pct(m.skillCd / z.skillCd - 1) : '')}${row('位移冷却', `${m.shiftCd.toFixed(1)} 秒`, m.shiftCd < z.shiftCd ? pct(m.shiftCd / z.shiftCd - 1) : '')}${row('理智流失', pct(m.calm - 1))}${row('搜索速度', pct(m.search - 1))}</div></div>`;
}

// ---------- 储藏室 ----------
export function stash(p: Profile): string {
  const max = stashMax(p), junk = spare(p).map(i => p.stash[i]), loot = p.stash.filter(i => groupOf(i) === 'loot'), sum = sellAll(p, junk), kept = loot.length - junk.length;
  const list = stacks(p.stash).map(s => ({ id: s.id, n: s.n, html: cell(s.id, { n: s.n, vs: true, attr: `data-act="stash" data-i="${s.i}"`, hint: groupOf(s.id) === 'loot' ? '右键按两次卖掉一件' : `左键${groupOf(s.id) === 'gear' ? '装备' : '带上'} · 右键按两次卖掉` }) }));
  return `<div class="cols c-stash"><section><h3>这次带什么 <small>${worth(p) ? `价值 ${pound(worth(p))}，死亡会全部丢失` : '空手也能启程'}</small></h3>${loadout(p)}<div class="row">${btn('auto', '一键配装', 'gold', 'title="空位补上最好的，更好的换掉差的，补给带满。遗物不会自动装"')}${btn('strip', '全部卸下', '', worth(p) ? '' : 'disabled')}</div>${stats(p)}</section>
  <section class="fill"><h3>储藏室 <small>${p.stash.length} / ${max} 件</small><span class="cap2">${bar(p.stash.length / max, p.stash.length > max * 0.9 ? 'hot' : '')}</span></h3><div class="scroll" data-keep>${list.length ? zones(list, { gear: '点击穿戴，▲ 表示比身上的好', use: '点击带上，局内按 H / G 使用', loot: '不能装备，用来卖钱和升级设施' }, { always: true, empty: { gear: '没有多余的装备', use: '没有补给，去黑市买一些', loot: '还没有带回财物' }, right: { loot: btn('sellLoot', junk.length ? `卖掉用不上的 ${junk.length} 件 ${pound(sum)}` : '没有可卖的', 'gold', `${junk.length ? '' : 'disabled'} title="${kept ? `会留下 ${kept} 件升级设施要用的` : ''}"`) } }) : '<p class="dim">空荡荡的架子。活着回来，把它填满。</p>'}</div></section></div>`;
}

// ---------- 黑市 ----------
export function shop(p: Profile): string {
  const full = p.stash.length >= stashMax(p), have = (id: string) => countOf(p, id), sale = deals(p), item = (id: string) => ({ id, html: cell(id, { vs: true, n: have(id), attr: `data-act="buy" data-i="${id}" ${p.money < buyPrice(id) || full ? 'disabled' : ''}`, line: `<span class="does">${brief(id)}</span><em>${pound(buyPrice(id))}</em>`, hint: `点击买下${have(id) ? `，储藏室已有 ${have(id)} 件` : ''}` }) });
  return `<section class="sale"><h3>这批特供 <small>${Math.round((sale[0]?.off ?? 0) * 100)}% 折扣 · 每次行动回来换一批</small>${p.fac.market < FACS.market.cost.length ? btn('tab', '升级黑市人脉，货更多', '', 'data-i="office"') : ''}</h3><div class="deals">${sale.map((d, i) => cell(d.id, { vs: true, cls: d.sold ? 'sold' : '', attr: `data-act="deal" data-i="${i}" ${d.sold || p.money < d.price || full ? 'disabled' : ''}`, line: d.sold ? '已买下' : `<span class="does">${brief(d.id)}</span><u>${pound(buyPrice(d.id))}</u> <em>${pound(d.price)}</em>`, hint: d.sold ? '' : '点击买下' })).join('')}</div></section>
  <section class="fill"><h3>常备货 <small>${full ? '储藏室满了，先卖掉一些' : '不问来路，概不退换'}</small></h3><div class="scroll" data-keep>${zones(SHOP_ITEMS.map(item), { gear: '买来放进储藏室，再去穿上', use: '启程前带上，最多 4 件', loot: '' })}</div></section>`;
}

// ---------- 事务所 ----------
const costs = (p: Profile, c: Cost) => `<div class="costs"><span class="${p.money >= c.money ? 'ok' : ''}">${pound(c.money)}</span>${Object.entries(c.mats).map(([id, n]) => { const h = countOf(p, id); return `<span class="${h >= n ? 'ok' : ''}" data-item="${id}" data-hint="储藏室里有 ${h} 件，需要 ${n} 件">${ITEMS[id].icon} ${ITEMS[id].name} ${Math.min(h, n)}/${n}</span>`; }).join('')}</div>`;
export function office(p: Profile): string {
  const fac = FAC_IDS.map(f => { const d = FACS[f], lv = p.fac[f], c = nextCost(p, f), ok = !!c && canPay(p, c); return `<div class="fac ${ok ? 'ready' : ''} ${c ? '' : 'max'}"><header><span class="emo">${d.icon}</span><div><b>${d.name}</b>${pips(lv, d.cost.length)}</div></header><p class="dim">${d.desc}</p><p class="fx"><span>现在</span>${d.fx[lv]}</p>${c ? `<p class="fx next"><span>下一级</span>${d.fx[lv + 1]}</p>${costs(p, c)}${btn('build', ok ? '升级' : p.money < c.money ? '资金不够' : '材料不够', ok ? 'gold' : '', `data-i="${f}" ${ok ? '' : 'disabled'}`)}` : '<p class="fx next done">已经是最高级</p>'}</div>`; }).join('');
  const craft = RECIPES.map(r => { const h = countOf(p, r.from), lock = p.fac.forge < r.lv, ok = !lock && h >= 2 && p.money >= r.money; return { r, h, lock, ok }; }).sort((a, b) => +b.ok - +a.ok || +a.lock - +b.lock || b.h - a.h || a.r.lv - b.r.lv);
  return `<section><h3>设施 <small>用钱和带回来的财物升级，永久生效</small></h3><div class="facs">${fac}</div></section>
  <section class="fill"><h3>工坊 <small>${p.fac.forge ? '两件同样的装备合成更好的一件，材料从储藏室里扣' : '先把上面的“工坊”升到 1 级'}</small></h3><div class="scroll recipes" data-keep>${craft.map(({ r, h, lock, ok }) => `<div class="recipe ${ok ? 'ready' : ''}"><span data-item="${r.from}">${ITEMS[r.from].icon}<b>${ITEMS[r.from].name}</b><small>${brief(r.from)} · 有 ${h} / 2</small></span><i>→</i><span data-item="${r.to}" class="to r${ITEMS[r.to].rarity}">${ITEMS[r.to].icon}<b>${ITEMS[r.to].name}</b><small>${brief(r.to)}</small></span>${btn('craft', lock ? `工坊 ${r.lv} 级` : pound(r.money), ok ? 'gold' : '', `data-i="${r.to}" ${ok ? '' : 'disabled'}`)}</div>`).join('')}</div></section>`;
}

// ---------- 学识与专精 ----------
export function talent(p: Profile): string {
  const pts = pointsLeft(p), t = p.talents, used = Object.values(t).reduce((a, b) => a + (b ?? 0), 0);
  const tree = BRANCHES.map(b => { const mine = TALENTS.filter(x => x.branch === b.id), sum = mine.reduce((s, x) => s + (t[x.id] ?? 0), 0); return `<div class="branch"><h4>${b.icon} ${b.id} <small>${b.desc}</small><i>${sum}</i></h4>${TIER_NEED.map((need, k) => { const row = mine.filter(x => x.tier === k), got = below(t, row[0].id), open = got >= need; return `<div class="tier ${open ? 'open' : ''}">${k ? `<div class="gate">${open ? '' : `🔒 前几层再投 ${need - got} 点`}</div>` : ''}<div class="nodes">${row.map(x => { const n = t[x.id] ?? 0; return `<button data-act="talent" data-i="${x.id}" class="node ${n ? 'has' : ''} ${n === x.max ? 'full' : ''} ${k === 3 ? 'key' : ''}" ${pts > 0 && n < x.max && unlocked(t, x.id) ? '' : 'disabled'}><span class="emo">${x.icon}</span><b>${x.name}</b><small>${x.desc}</small>${pips(n, x.max)}</button>`; }).join('')}</div></div>`; }).join('')}</div>`; }).join('');
  return `<div class="cols c-talent"><section class="fill"><h3>学识 <small>还有 <b class="pts">${pts}</b> 点 · 每升一级 1 点，达成长期目标也会给</small>${btn('respec', '全部退回', '', used ? 'title="不收费，点数全部退回"' : 'disabled')}</h3><div class="scroll" data-keep><div class="tree">${tree}</div></div></section>
  <section class="fill"><h3>职业专精 <small>用哪个职业行动就涨哪个</small></h3><div class="scroll" data-keep>${HERO_IDS.map(h => mastery(p, h)).join('')}</div></section></div>`;
}
function mastery(p: Profile, h: HeroId): string {
  const a = HEROES[h], m = master(p.mast[h]), next = MASTER_GIFT[m.lv + 1], title = titleOf(m.lv);
  return `<div class="mast ${p.hero === h ? 'on' : ''}" style="--c:${css(a.color)}"><header><span class="emo">${a.prim.icon}</span><div><b>${a.name}${title ? `<em>${title}</em>` : ''}</b>${bar(m.lv === MASTER_MAX ? 1 : m.have / m.need)}</div><strong>${m.lv}</strong></header><div class="gifts">${Object.entries(MASTER_GIFT).map(([lv, g]) => `<i class="${+lv <= m.lv ? 'got' : +lv === m.lv + 1 ? 'next' : ''}" title="${lv} 级：${g.text}">${g.icon}</i>`).join('')}</div><small>${next ? `下一级：${next.text}（还差 ${m.need - m.have} 经验）` : '已经登峰造极'}</small></div>`;
}

// ---------- 卷宗 ----------
export function dossier(p: Profile): string {
  const goals = GOAL_IDS.map(g => { const d = GOALS[g], k = p.got[g] ?? 0, v = d.at(p), need = d.need[Math.min(k, 3)], ready = goalReady(p, g), gift = GOAL_GIFT[k], f = (n: number) => (d.money ? pound(n) : String(n)); return { ready, done: k >= 4, html: `<div class="goal ${ready ? 'ready' : ''} ${k >= 4 ? 'max' : ''}"><span class="emo">${d.icon}</span><div><b>${d.name}${pips(k, 4)}</b><small>${d.desc}</small>${bar(k >= 4 ? 1 : v / need)}</div><div class="get"><small>${k >= 4 ? f(v) : `${f(Math.min(v, need))} / ${f(need)}`}</small>${k >= 4 ? '<em>全部达成</em>' : ready ? btn('claim', `领取 ${pound(gift.money)}${gift.point ? ' + 学识' : ''}`, 'gold', `data-i="${g}"`) : `<em>${pound(gift.money)}${gift.point ? ' + 1 学识' : ''}</em>`}</div></div>` }; }).sort((a, b) => +b.ready - +a.ready || +a.done - +b.done).map(x => x.html).join('');
  const all = Object.keys(ITEMS), book = all.map(id => ({ id, html: p.seen.includes(id) ? cell(id, { attr: 'disabled' }) : `<div class="cell none lost g-${groupOf(id)}"><span class="emo">${ITEMS[id].icon}</span><b>？？？</b><small>首次带出 ${pound(FIND[ITEMS[id].rarity])}</small></div>` }));
  return `<div class="cols c-dossier"><section class="fill"><h3>长期目标 <small>达成后来这里领赏</small></h3><div class="scroll goals" data-keep>${goals}</div></section><section class="fill"><h3>图鉴 <small>${p.seen.length} / ${all.length} · 第一次带出来的东西会有奖金</small></h3><div class="scroll book" data-keep>${zones(book, { gear: '能穿戴', use: '能使用', loot: '卖钱或升级设施' })}</div></section></div>`;
}
