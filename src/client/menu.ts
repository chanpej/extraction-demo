import { AUGMENTS, TALENTS, TIER_NAME, augment, levelNeed } from '../sim/build';
import { AGENTS, AGENT_IDS, DIFF_NAME, MODE_NAME, type Mode } from '../sim/config';
import { ITEMS, SHOP_ITEMS, WEAPONS, buyPrice, gun, isFree, valueOf, type WeaponId } from '../sim/items';
import { BRING_MAX, STASH_MAX, pointsLeft, type Profile } from '../sim/profile';
import type { S2C } from '../sim/protocol';
import { $, cell, clock, esc } from './hud';
import { settings } from './settings';

export type LobbyMsg = Extract<S2C, { t: 'lobby' }>;
export type Tab = 'play' | 'stash' | 'shop' | 'talent' | 'help' | 'set';
const TABS: [Tab, string][] = [['play', '出击'], ['stash', '仓库'], ['shop', '商店'], ['talent', '天赋'], ['help', '图鉴'], ['set', '设置']];
const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const btn = (act: string, label: string, cls = '', extra = '') => `<button class="${cls}" data-act="${act}" ${extra}>${label}</button>`;
/** 把一段 HTML 写入容器；内容没变就不动，避免滚动位置和输入焦点丢失 */
const put = (id: string, html: string) => { const e = $(id); if (e.dataset.h === html) return; e.dataset.h = html; const top = e.scrollTop, inner = [...e.querySelectorAll('[data-keep]')].map(x => x.scrollTop); e.innerHTML = html; e.scrollTop = top; e.querySelectorAll('[data-keep]').forEach((x, i) => (x.scrollTop = inner[i] ?? 0)); };

export class Menu {
  tab: Tab = 'play'; diff = 0; p: Profile | null = null; lobby: LobbyMsg | null = null; room: { code: string; kind: string } | null = null;
  constructor() { try { const d = Number(localStorage.getItem('hex-extraction-diff')); if (d === 1 || d === 2) this.diff = d; } catch { /* 使用默认难度 */ } }
  setDiff(d: number) { this.diff = d; try { localStorage.setItem('hex-extraction-diff', String(d)); } catch { /* 无法保存时忽略 */ } }
  render() {
    const p = this.p; if (!p) return; const pts = pointsLeft(p);
    put('tabs', TABS.map(([k, n]) => `<button class="${k === this.tab ? 'on' : ''}" data-act="tab" data-i="${k}">${n}${k === 'talent' && pts > 0 ? `<i>${pts}</i>` : ''}</button>`).join(''));
    put('who', `<button data-act="rename" title="修改昵称"><b>${esc(p.name)}</b> ✎</button><span class="lvl">Lv ${p.level}<s style="--k:${(p.xp / levelNeed(p.level)) * 100}%"></s></span><span class="money">¥${p.money.toLocaleString()}</span>`);
    put('page', this.tab === 'play' && this.room ? this.lobbyHtml() : { play: () => this.play(p), stash: () => this.stash(p), shop: () => this.shop(p), talent: () => this.talent(p), help: () => this.help(), set: () => this.set() }[this.tab]());
    const a = AGENTS[p.agent]; put('agentCard', this.tab === 'play' ? `<h2 style="color:${css(a.color)}">${a.name}<small>${a.role}</small></h2><div class="stat"><span>生命 ${a.hp}</span><span>护盾 ${a.shield}</span><span>移速 ${a.speed}</span><span>冲刺 ×${a.dash}</span></div><p><b>E ${a.icon} ${a.skill}</b>${a.skillDesc}，冷却 ${a.skillCd} 秒</p><p><b>Q ${a.ultIcon} ${a.ult}</b>${a.ultDesc}</p>` : ''); $('agentCard').classList.toggle('hidden', this.tab !== 'play');
    put('go', this.tab !== 'play' || this.room ? '' : `<div class="seg">${DIFF_NAME.map((n, i) => btn('diff', n, i === this.diff ? 'on' : '', `data-i="${i}"`)).join('')}</div>${btn('solo', '单人行动', 'main big')}<div class="row">${btn('quick', '快速匹配')}${btn('create', '创建房间')}</div><form id="joinForm" class="row"><input id="joinCode" maxlength="4" placeholder="房间号" aria-label="房间号" autocomplete="off"><button>加入</button></form>`);
  }
  private loadout(p: Profile) {
    const l = p.load, s = (id: string | null, slot: string, name: string, i = 0) => `<div class="slot"><label>${name}</label>${id ? cell(id, isFree(id) ? 'disabled' : `data-act="unequip" data-slot="${slot}" data-i="${i}"`) : `<div class="cell none"><small>空</small></div>`}</div>`;
    return `<div class="load">${s(l.w[0], 'w0', '主武器')}${s(l.w[1], 'w1', '副武器')}${s(l.armor, 'armor', '护甲')}${s(l.pack, 'pack', '背包')}${Array.from({ length: BRING_MAX }, (_, i) => s(l.bag[i] ?? null, 'bag', `补给 ${i + 1}`, i)).join('')}</div>`;
  }
  private agents(p: Profile) { return `<section><h3>选择特工</h3><div class="agents">${AGENT_IDS.map(id => { const a = AGENTS[id]; return `<button class="agent ${p.agent === id ? 'on' : ''}" style="--c:${css(a.color)}" data-act="agent" data-i="${id}"><span>${a.ultIcon}</span><b>${a.name}</b><small>${a.role}</small></button>`; }).join('')}</div></section>`; }
  private play(p: Profile) {
    const v = valueOf([...p.load.w, ...(p.load.armor ? [p.load.armor] : []), ...(p.load.pack ? [p.load.pack] : []), ...p.load.bag]);
    return `${this.agents(p)}
      <section><h3>本次携带 <small>${v ? `价值 ¥${v}，阵亡会全部丢失` : '标配免费，放心去闯'}</small></h3>${this.loadout(p)}<div class="row">${btn('tab', '去仓库换装', '', 'data-i="stash"')}${btn('tab', '去商店', '', 'data-i="shop"')}</div></section>
      <section class="rec"><div><b>${p.raids}</b>行动</div><div><b>${p.raids ? Math.round((p.wins / p.raids) * 100) : 0}%</b>撤离率</div><div><b>${p.kills}</b>击倒特工</div><div><b>¥${p.best.toLocaleString()}</b>单局最高</div></section>`;
  }
  private stash(p: Profile) {
    const loot = p.stash.filter(i => ITEMS[i].kind === 'loot'), order = { weapon: 0, armor: 1, pack: 2, med: 3, cell: 4, loot: 5 }, list = p.stash.map((id, i) => ({ id, i })).sort((a, b) => order[ITEMS[a.id].kind] - order[ITEMS[b.id].kind] || ITEMS[b.id].value - ITEMS[a.id].value);
    return `<section><h3>本次携带 <small>点击卸下</small></h3>${this.loadout(p)}</section><section class="fill"><h3>仓库 ${p.stash.length} / ${STASH_MAX} <small>左键装备，右键出售</small>${btn('sellLoot', `出售全部物资 ¥${valueOf(loot).toLocaleString()}`, 'gold', loot.length ? '' : 'disabled')}</h3><div class="grid" data-keep>${list.map(x => cell(x.id, `data-act="stash" data-i="${x.i}"`)).join('') || '<p class="dim">仓库是空的。活着撤离，把东西带回来。</p>'}</div></section>`;
  }
  private shop(p: Profile) { return `<section class="fill"><h3>军需商店 <small>买到的物品会放进仓库</small></h3><div class="grid" data-keep>${SHOP_ITEMS.map(id => cell(id, `data-act="buy" data-i="${id}" ${p.money < buyPrice(id) ? 'disabled' : ''}`, `<em>¥${buyPrice(id).toLocaleString()}</em>`)).join('')}</div></section>`; }
  private talent(p: Profile) {
    const pts = pointsLeft(p); return `<section class="fill"><h3>天赋 <small>剩余 ${pts} 点 · 每升一级获得 1 点</small>${btn('respec', '重置', '', p.level > 1 ? '' : 'disabled')}</h3><div class="talents">${['突击', '生存', '搜刮'].map(b => `<div><h4>${b}</h4>${TALENTS.filter(t => t.branch === b).map(t => { const n = p.talents[t.id] ?? 0; return `<button data-act="talent" data-i="${t.id}" class="${n ? 'has' : ''}" ${pts > 0 && n < t.max ? '' : 'disabled'}><b>${t.name}</b><span>${t.desc}</span><i>${'●'.repeat(n)}${'○'.repeat(t.max - n)}</i></button>`; }).join('')}</div>`).join('')}</div><p class="dim">天赋加成刻意保持较小：等级高有优势，但枪法和判断更重要。</p></section>`;
  }
  private help() {
    const g = (w: WeaponId) => { const d = gun(`${w}0`); return `<tr><td>${WEAPONS[w].name}</td><td>${Math.round(d.damage)}${d.pellets > 1 ? `×${d.pellets}` : ''}</td><td>×${d.head}</td><td>${d.rpm}</td><td>${d.mag}</td><td>${WEAPONS[w].desc}</td></tr>`; };
    return `<section class="fill"><div class="scroll" data-keep><h3>怎么玩</h3><p>进图搜刮物资，和其他特工、机兵交战，<b>4 分 30 秒后三个撤离点开放</b>，站进绿色光圈读完条就能带走一切。阵亡则丢掉全部携带的装备和物资。击倒特工可以抢走对方的背包。</p><p>开箱和击杀会升级，每级从三个<b>海克斯</b>里选一个，只在本局有效。每 140 秒威胁等级上升：追兵更强，未开的箱子物资也更好。留意空投和中央反应堆的守护者。</p>
      <h3>操作</h3><dl><dt>WASD / 空格</dt><dd>移动 / 跳跃</dd><dt>左键 / 右键</dt><dd>射击 / 瞄准</dd><dt>1 2 / 滚轮 / R</dt><dd>切枪 / 换弹</dd><dt>Shift / E / Q</dt><dd>冲刺 / 技能 / 大招</dd><dt>F / Tab / M</dt><dd>搜索 / 背包 / 大地图</dd><dt>H / G / C</dt><dd>医疗包 / 护盾电池 / 选海克斯</dd></dl>
      <h3>武器 <small>普通品质的数值</small></h3><table><tr><th>名称</th><th>伤害</th><th>爆头</th><th>射速</th><th>弹匣</th><th>特点</th></tr>${(Object.keys(WEAPONS) as WeaponId[]).map(g).join('')}</table>
      <h3>海克斯 <small>共 ${AUGMENTS.length} 个</small></h3><div class="augs">${AUGMENTS.map(a => `<div class="${a.tier}"><span>${a.icon}</span><b>${a.name}</b><small>${TIER_NAME[a.tier]}</small><p>${a.desc}</p></div>`).join('')}</div></div></section>`;
  }
  set() {
    const r = (k: string, n: string, min: number, max: number, step: number, v: number, f: (x: number) => string) => `<label>${n}<input type="range" data-set="${k}" min="${min}" max="${max}" step="${step}" value="${v}"><output>${f(v)}</output></label>`;
    return `<section class="settings"><h3>设置</h3>${r('sens', '鼠标灵敏度', 0.2, 3, 0.05, settings.sens, x => x.toFixed(2))}${r('ads', '开镜灵敏度', 0.3, 1.6, 0.05, settings.ads, x => x.toFixed(2))}${r('fov', '视野', 65, 105, 1, settings.fov, x => `${x}°`)}${r('fx', '音效', 0, 1, 0.05, settings.fx, x => `${Math.round(x * 100)}%`)}${r('music', '音乐', 0, 1, 0.05, settings.music, x => `${Math.round(x * 100)}%`)}<label>画质<select data-set="quality">${[['auto', '自动'], ['high', '高'], ['medium', '中'], ['low', '低（最流畅）']].map(([v, n]) => `<option value="${v}" ${settings.quality === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label><label>显示伤害数字<input type="checkbox" data-set="numbers" ${settings.numbers ? 'checked' : ''}></label><label>显示帧率<input type="checkbox" data-set="fps" ${settings.fps ? 'checked' : ''}></label></section>`;
  }
  private lobbyHtml() {
    const l = this.lobby, r = this.room!; if (!l) return ''; const me = l.members.find(m => m.you), host = !!me?.host, state = { lobby: '准备中', alive: '行动中', dead: '已阵亡', out: '已撤离' };
    const opts = r.kind !== 'private' ? '' : `<h3>规则 ${host ? '' : '<small>由房主设置</small>'}</h3><div class="opts"><span>模式</span><div class="seg">${(Object.keys(MODE_NAME) as Mode[]).map(m => btn('mode', MODE_NAME[m], l.opts.mode === m ? 'on' : '', `data-i="${m}" ${host ? '' : 'disabled'}`)).join('')}</div><span>AI 特工</span><div class="seg">${[0, 3, 6, 9, 11].map(n => btn('bots', String(n), l.opts.bots === n ? 'on' : '', `data-i="${n}" ${host ? '' : 'disabled'}`)).join('')}</div><span>AI 难度</span><div class="seg">${DIFF_NAME.map((n, i) => btn('rdiff', n, l.opts.diff === i ? 'on' : '', `data-i="${i}" ${host ? '' : 'disabled'}`)).join('')}</div></div>`;
    return `<section><h3>${r.kind === 'quick' ? '快速匹配' : '私人房间'} <span class="code">${r.code}</span>${btn('copy', '复制邀请链接')}</h3><ul class="members">${l.members.map(m => `<li style="--c:${css(AGENTS[m.agent].color)}"><b>${esc(m.name)}${m.you ? '（你）' : ''}</b><span>${AGENTS[m.agent].name} · Lv ${m.level}</span><i>${m.host ? '房主 · ' : ''}${state[m.state]}</i></li>`).join('')}</ul>${opts}</section>${l.playing ? '' : this.agents(this.p!)}
      ${l.last.length ? `<section class="fill"><h3>上一局</h3>${board(l.last)}</section>` : ''}<section class="row">${l.playing ? '<p>对局进行中，结束后可以开始下一局</p>' : l.auto > 0 ? `<p class="auto">${l.auto} 秒后自动开始，空位由 AI 特工补上</p>` : ''}${!l.playing && host ? btn('start', l.auto > 0 ? '立即开始' : '开始行动', 'main') : ''}${!l.playing && !host && !l.auto ? '<p>等待房主开始…</p>' : ''}${btn('leave', '离开房间')}</section>`;
  }
  result(m: Extract<S2C, { t: 'over' }>, solo: boolean, canWatch: boolean) {
    const p = this.p!, s = m.settle; $('result').className = `screen ${m.win ? 'win' : 'lose'}`;
    $('result').innerHTML = `<div class="sheet"><h1>${m.win ? '撤离成功' : '行动失败'}</h1><p>${esc(m.reason)}${m.win ? '' : '，携带的装备与物资全部丢失'}</p><div class="rec"><div><b>${m.kills}</b>击倒特工</div><div><b>${m.mechs}</b>摧毁机兵</div><div><b>${clock(m.time)}</b>存活</div><div><b>¥${valueOf(m.items).toLocaleString()}</b>${m.win ? '带出' : '损失'}</div></div>
      ${s ? `<div class="xp"><span>经验 +${s.xp}</span><div class="track"><div style="width:${(p.xp / levelNeed(p.level)) * 100}%"></div></div><span>Lv ${s.level}${s.levels ? ` <em>升级！获得 ${s.levels} 个天赋点</em>` : ''}</span></div>` : ''}
      ${m.items.length ? `<h3>${m.win ? '带回的物资' : '丢失的物资'}</h3><div class="grid">${m.items.map(i => cell(i, 'disabled')).join('')}</div>` : ''}${m.augs.length ? `<h3>本局构筑</h3><div class="build">${m.augs.map(i => { const a = augment(i); return `<span class="${a.tier}" title="${a.desc}">${a.icon} ${a.name}</span>`; }).join('')}</div>` : ''}
      <div class="row">${btn('back', solo ? '返回基地' : '返回房间', 'main')}${solo ? btn('again', '再来一局') : ''}${canWatch ? btn('watch', '观战') : ''}</div></div>`;
  }
}
function board(l: LobbyMsg['last']) { return `<table class="board"><tr><th></th><th>特工</th><th>结局</th><th>带出</th><th>击倒</th></tr>${l.slice(0, 10).map((s, i) => `<tr class="${s.you ? 'you' : ''}"><td>${i + 1}</td><td>${esc(s.name)}${s.bot ? ' <small>AI</small>' : ''}</td><td>${s.out ? '撤离' : '未撤离'}</td><td>¥${s.value.toLocaleString()}</td><td>${s.kills}</td></tr>`).join('')}</table>`; }
