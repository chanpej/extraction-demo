import { AUGMENTS, GROW, MARK, NATIVE, REACTS, REACT_IDS, SCHOOLS, SCHOOL_IDS, SET, TALENTS, TIER_NAME, augment, levelNeed, reactOf, type Augment } from '../sim/build';
import { DIFF_NAME, HEROES, type HeroId, HERO_IDS, JOBS, MODE_NAME, MONSTERS, type Ability, type Mode } from '../sim/config';
import { ITEMS, RELICS, SHOP_ITEMS, buyPrice, valueOf } from '../sim/items';
import { BRING_MAX, STASH_MAX, pointsLeft, type Profile } from '../sim/profile';
import type { S2C } from '../sim/protocol';
import { $, cell, clock, esc } from './hud';
import { settings } from './settings';

export type LobbyMsg = Extract<S2C, { t: 'lobby' }>;
export type Tab = 'play' | 'stash' | 'shop' | 'talent' | 'help' | 'set';
const TABS: [Tab, string][] = [['play', '启程'], ['stash', '储藏室'], ['shop', '黑市'], ['talent', '学识'], ['help', '手记'], ['set', '设置']];
const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const btn = (act: string, label: string, cls = '', extra = '') => `<button class="${cls}" data-act="${act}" ${extra}>${label}</button>`;
/** 把一段 HTML 写入容器；内容没变就不动，避免滚动位置和输入焦点丢失 */
const put = (id: string, html: string) => { const e = $(id); if (e.dataset.h === html) return; e.dataset.h = html; const top = e.scrollTop, inner = [...e.querySelectorAll('[data-keep]')].map(x => x.scrollTop); e.innerHTML = html; e.scrollTop = top; e.querySelectorAll('[data-keep]').forEach((x, i) => (x.scrollTop = inner[i] ?? 0)); };

export class Menu {
  /** 单人局的搭档；空字符串表示独自行动 */ mate: HeroId | '' = 'lantern'; tab: Tab = 'play'; diff = 0; p: Profile | null = null; lobby: LobbyMsg | null = null; room: { code: string; kind: string } | null = null;
  constructor() { try { const d = Number(localStorage.getItem('fog-harbor-diff')); if (d === 1 || d === 2) this.diff = d; const m = localStorage.getItem('fog-harbor-mate'); if (m === '' || (m && Object.hasOwn(HEROES, m))) this.mate = m as HeroId | ''; } catch { /* 使用默认难度 */ } }
  setDiff(d: number) { this.diff = d; try { localStorage.setItem('fog-harbor-diff', String(d)); } catch { /* 无法保存时忽略 */ } }
  setMate(m: HeroId | '') { this.mate = m; try { localStorage.setItem('fog-harbor-mate', m); } catch { /* 无法保存时忽略 */ } }
  /** 选搭档：同时告诉你们俩的印记会碰出什么 */
  private mates(p: Profile) { const m = this.mate, k = m && m !== p.hero ? REACTS[reactOf(NATIVE[p.hero], NATIVE[m])] : null; return `<div class="mates"><span>搭档</span>${(['', ...HERO_IDS] as const).map(h => btn('mate', h ? HEROES[h].prim.icon : '独行', h === m ? 'on' : '', `data-i="${h}" title="${h ? HEROES[h].name : '独自行动'}" ${h ? `style="--c:${css(HEROES[h].color)}"` : ''}`)).join('')}</div><p class="pair">${!m ? '独自行动：所有战利品和风险都归你' : k ? `<b style="color:${css(k.color)}">⚡ ${k.name}</b> ${HEROES[p.hero].name} + ${HEROES[m].name}：${k.desc}` : `同职业搭档印记相同，不会触发反应，但叠层更快`}</p>`; }
  render() {
    const p = this.p; if (!p) return; const pts = pointsLeft(p);
    put('tabs', TABS.map(([k, n]) => `<button class="${k === this.tab ? 'on' : ''}" data-act="tab" data-i="${k}">${n}${k === 'talent' && pts > 0 ? `<i>${pts}</i>` : ''}</button>`).join(''));
    put('who', `<button data-act="rename" title="修改昵称"><b>${esc(p.name)}</b> ✎</button><span class="lvl">Lv ${p.level}<s style="--k:${(p.xp / levelNeed(p.level)) * 100}%"></s></span><span class="money">£${p.money.toLocaleString()}</span>`);
    put('page', this.tab === 'play' && this.room ? this.lobbyHtml() : { play: () => this.play(p), stash: () => this.stash(p), shop: () => this.shop(p), talent: () => this.talent(p), help: () => this.help(), set: () => this.set() }[this.tab]());
    const a = HEROES[p.hero], line = (k: string, b: Ability & { cd?: number }) => `<p><b><kbd>${k}</kbd>${b.icon} ${b.name}${b.cd ? `<small>${b.cd} 秒</small>` : ''}</b>${b.desc}</p>`; put('agentCard', this.tab === 'play' ? `<h2 style="color:${css(a.color)}">${a.name}<small>${a.role}</small></h2><em>${a.line}</em><div class="stat"><span>生命 ${a.hp}</span><span>护盾 ${a.shield}</span><span>移速 ${a.speed}</span></div>${line('左键', a.prim)}${line('右键', a.sec)}${line('Q', a.shift)}${line(`E · ${GROW.skillAt}级`, a.skill)}${line(`R · ${GROW.ultAt}级`, a.ult)}<p class="nat" style="color:${css(SCHOOLS[NATIVE[p.hero]].color)}">${SCHOOLS[NATIVE[p.hero]].icon} 攻击自带<b>${SCHOOLS[NATIVE[p.hero]].mark}</b>：${SCHOOLS[NATIVE[p.hero]].does}</p>` : ''); $('agentCard').classList.toggle('hidden', this.tab !== 'play');
    put('go', this.tab !== 'play' || this.room ? '' : `<div class="seg">${DIFF_NAME.map((n, i) => btn('diff', n, i === this.diff ? 'on' : '', `data-i="${i}"`)).join('')}</div>${this.mates(p)}${btn('solo', this.mate ? '结伴启程' : '独自启程', 'main big')}<div class="row trio">${btn('quick', '快速匹配')}${btn('create', '创建房间')}${btn('drill', '训练场', '', 'title="试流派、练弹反：不会死，也不会丢东西"')}</div><form id="joinForm" class="row"><input id="joinCode" maxlength="4" placeholder="房间号" aria-label="房间号" autocomplete="off"><button>加入</button></form>`);
  }
  private loadout(p: Profile) {
    const l = p.load, s = (id: string | null, slot: string, name: string, i = 0) => `<div class="slot"><label>${name}</label>${id ? cell(id, `data-act="unequip" data-slot="${slot}" data-i="${i}"`) : `<div class="cell none"><small>空</small></div>`}</div>`;
    return `<div class="load">${s(l.c[0], 'c0', '护符')}${s(l.c[1], 'c1', '护符')}${s(l.r, 'r', '禁忌遗物')}${s(l.armor, 'armor', '护甲')}${s(l.pack, 'pack', '背包')}${Array.from({ length: BRING_MAX }, (_, i) => s(l.bag[i] ?? null, 'bag', `补给 ${i + 1}`, i)).join('')}</div>`;
  }
  private agents(p: Profile) { return `<section><h3>选择调查员</h3><div class="agents">${HERO_IDS.map(id => { const a = HEROES[id]; return `<button class="agent ${p.hero === id ? 'on' : ''}" style="--c:${css(a.color)}" data-act="hero" data-i="${id}"><span>${a.prim.icon}</span><b>${a.name}</b><small>${a.role}</small></button>`; }).join('')}</div></section>`; }
  private play(p: Profile) {
    const v = valueOf([...p.load.c.filter(x => x !== null), ...(p.load.armor ? [p.load.armor] : []), ...(p.load.pack ? [p.load.pack] : []), ...(p.load.r ? [p.load.r] : []), ...p.load.bag]);
    return `${this.agents(p)}
      <section><h3>本次携带 <small>${v ? `价值 £${v}，死亡会全部丢失` : '空手也能启程，没什么可失去的'}</small></h3>${this.loadout(p)}<div class="row">${btn('tab', '整理行装', '', 'data-i="stash"')}${btn('tab', '去黑市', '', 'data-i="shop"')}</div></section>
      <section class="rec"><div><b>${p.raids}</b>启程</div><div><b>${p.raids ? Math.round((p.wins / p.raids) * 100) : 0}%</b>撤离率</div><div><b>${p.kills}</b>击倒对手</div><div><b>£${p.best.toLocaleString()}</b>单局最高</div></section>`;
  }
  private stash(p: Profile) {
    const loot = p.stash.filter(i => ITEMS[i].kind === 'loot'), order = { relic: 0, charm: 1, armor: 2, pack: 3, med: 4, tonic: 5, loot: 6 }, list = p.stash.map((id, i) => ({ id, i })).sort((a, b) => order[ITEMS[a.id].kind] - order[ITEMS[b.id].kind] || ITEMS[b.id].value - ITEMS[a.id].value);
    return `<section><h3>本次携带 <small>点击卸下</small></h3>${this.loadout(p)}</section><section class="fill"><h3>储藏室 ${p.stash.length} / ${STASH_MAX} <small>左键装备，右键出售</small>${btn('sellLoot', `变卖全部遗物 £${valueOf(loot).toLocaleString()}`, 'gold', loot.length ? '' : 'disabled')}</h3><div class="grid" data-keep>${list.map(x => cell(x.id, `data-act="stash" data-i="${x.i}"`)).join('') || '<p class="dim">空荡荡的架子。活着回来，把它填满。</p>'}</div></section>`;
  }
  private shop(p: Profile) { return `<section class="fill"><h3>黑市 <small>不问来路，概不退换</small></h3><div class="grid" data-keep>${SHOP_ITEMS.map(id => cell(id, `data-act="buy" data-i="${id}" ${p.money < buyPrice(id) ? 'disabled' : ''}`, `<em>£${buyPrice(id).toLocaleString()}</em>`)).join('')}</div></section>`; }
  private talent(p: Profile) {
    const pts = pointsLeft(p); return `<section class="fill"><h3>学识 <small>剩余 ${pts} 点 · 每升一级获得 1 点</small>${btn('respec', '重置', '', p.level > 1 ? '' : 'disabled')}</h3><div class="talents">${['猎杀', '求生', '搜刮'].map(b => `<div><h4>${b}</h4>${TALENTS.filter(t => t.branch === b).map(t => { const n = p.talents[t.id] ?? 0; return `<button data-act="talent" data-i="${t.id}" class="${n ? 'has' : ''}" ${pts > 0 && n < t.max ? '' : 'disabled'}><b>${t.name}</b><span>${t.desc}</span><i>${'●'.repeat(n)}${'○'.repeat(t.max - n)}</i></button>`; }).join('')}</div>`).join('')}</div><p class="dim">这些加成刻意保持较小：老手有优势，但出手时机和判断更重要。</p></section>`;
  }
  private help() {
    return `<section class="fill"><div class="scroll" data-keep><h3>雾港生存手记</h3><p>潜入被雾吞没的港城，搜刮禁忌遗物，与其他调查员和海里来的东西周旋。<b>4 分钟后三个撤离点开放</b>，站进绿色光圈读完条，就能带走一切。死亡则失去全部携带物；击倒对手可以取走对方的遗物。</p>
      <h3>理智 ◉</h3><p>黑暗、怪物和禁忌遗物都会消耗理智；<b>站在灯光下</b>、镇定剂、提灯人的圣光区可以恢复。理智越低，<b>你的伤害越高</b>（最多 +40%），但你会开始听见不存在的脚步、看见不存在的敌人。归零后会持续失血。</p>
      <h3>近战与法术</h3><p>近战威力大、能打断怪物抬手，但要靠近；法术安全，却会被齿轮力场挡下，或被守夜人在最后一刻<b>弹反</b>回去。怪物出手前会抬手并发出低吼——那是闪避的时机；守夜人还会看到<b>寒光一闪</b>，这时按右键就能弹反。想先练手感，去<b>训练场</b>。墙是武器：铆钉的冲拳把敌人撞上墙会造成重创。</p>
      <h3>印记与反应 <small>构建的核心</small></h3><p>每个职业的攻击自带一种<b>印记</b>，命中会叠层。<b>两种不同的印记</b>碰在同一个敌人身上，就会触发反应并造成额外伤害。选了某个流派的第一张契约，你每第 ${SET.every} 次命中就会带上那种印记；集齐 <b>${SET.two} 张</b>，每次命中都带；集齐 <b>${SET.four} 张</b>，威力翻倍。敌人死亡时，身上的印记会传给旁边的敌人。和搭档或队友接力触发叫<b>合击</b>，伤害 ×${MARK.combo}。</p><div class="duty">${SCHOOL_IDS.map(s => `<div style="border-color:${css(SCHOOLS[s].color)}"><b>${SCHOOLS[s].icon} ${SCHOOLS[s].name} · ${SCHOOLS[s].mark}</b><p>${SCHOOLS[s].does} · ${HERO_IDS.filter(h => NATIVE[h] === s).map(h => HEROES[h].name).join()}自带</p></div>`).join('')}${REACT_IDS.map(k => `<div style="border-color:${css(REACTS[k].color)}"><b style="color:${css(REACTS[k].color)}">⚡ ${REACTS[k].name}</b> <small class="dim">${REACTS[k].of.map(s => SCHOOLS[s].mark).join(' + ')}</small><p>${REACTS[k].desc}</p></div>`).join('')}</div>
      <h3>声纹</h3><p>附近的敌人一出声，准星周围就会出现波形，<b>箭头指向它的位置</b>：圆环上方是正前方，左右是两侧，下方是背后。越近波形越高，8 米内变红，×3 表示同一方向有三个。图标是声音种类。潜行的玩家没有声音，伪装成街灯的怪物也没有。</p>
      <h3>潜行与暗杀</h3><p>按 X 潜行会<b>蹲低</b>，躲在矮墙后面谁也看不见你；怪物的察觉距离减半，脚步也不再惊动它们。对没发现你的怪物出手算<b>暗杀</b>，近战 2.6 倍伤害。奔跑会引来附近的东西。</p>
      <h3>操作</h3><dl><dt>WASD / 空格</dt><dd>移动 / 跳跃</dd><dt>Shift</dt><dd>按住疾跑（只能向前，动静很大）</dd><dt>左键 / 右键</dt><dd>普攻 / 副技能</dd><dt>Q / E / R</dt><dd>位移 / 技能（${GROW.skillAt} 级解锁）/ 大招（${GROW.ultAt} 级解锁）</dd><dt>X</dt><dd>潜行。远程角色停手片刻会自动凝聚法力</dd><dt>T</dt><dd>使用禁忌遗物</dd><dt>F / Tab / M</dt><dd>搜索 / 背包 / 地图</dd><dt>H / G / C</dt><dd>急救包 / 镇定剂 / 缔结契约</dd></dl>
      <h3>禁忌遗物 <small>同时只能执掌一件；多在封印圣匣、降临祭品和首领身上</small></h3><div class="duty">${Object.values(RELICS).map(d => `<div><b>${d.icon} ${d.name}</b>${d.cd > 1 ? ` <small class="dim">按 T · ${d.cd} 秒</small>` : d.cd ? ' <small class="dim">按 T · 一次性</small>' : ''}<p><em>得</em> ${d.gain}</p><p><i>失</i> ${d.curse}</p></div>`).join('')}</div>
      <h3>委托 <small>每局随机两条，完成并活着撤离才有赏金</small></h3><div class="duty">${Object.values(JOBS).map(d => `<div><b>${d.name}</b><p>${d.desc} · <em>£${d.money}</em></p></div>`).join('')}</div>
      <h3>海里来的东西</h3><table><tr><th>名称</th><th>生命</th><th>伤害</th><th>习性</th></tr>${[['fry', '单只很弱，但总是一群一群地来'], ['deep', '先在暗处跟踪，被盯住就躲开。蓄力扑击，扑空后会露出破绽'], ['cult', '远处吟唱，连发三枚咒火'], ['brute', '沉重的砸击会击飞你'], ['lure', '假扮成街灯。它的灯光不会让你平静'], ['shog', '盘踞教堂。尖啸会把人拖向它，并重创理智']].map(([k, t]) => { const m = MONSTERS[k as 'deep']; return `<tr><td>${m.name}</td><td>${m.hp}</td><td>${m.damage}</td><td>${t}</td></tr>`; }).join('')}</table>
      <h3>禁忌契约 <small>共 ${AUGMENTS.length} 种，升级时三选一，只在本局有效</small></h3><div class="augs">${(AUGMENTS as readonly Augment[]).map(a => `<div class="${a.tier}"${a.school ? ` style="border-color:${css(SCHOOLS[a.school].color)}"` : ''}><span>${a.icon}</span><b>${a.name}</b><small>${a.hero ? `${HEROES[a.hero].name}觉醒` : TIER_NAME[a.tier]}${a.school ? ` · ${SCHOOLS[a.school].name}` : ''}</small><p>${a.desc}</p></div>`).join('')}</div></div></section>`;
  }
  set() {
    const r = (k: string, n: string, min: number, max: number, step: number, v: number, f: (x: number) => string) => `<label>${n}<input type="range" data-set="${k}" min="${min}" max="${max}" step="${step}" value="${v}"><output>${f(v)}</output></label>`;
    return `<section class="settings"><h3>设置</h3>${r('sens', '鼠标灵敏度', 0.2, 3, 0.05, settings.sens, x => x.toFixed(2))}${r('fov', '视野（水平）', 80, 115, 1, settings.fov, x => `${x}°`)}${r('fx', '音效', 0, 1, 0.05, settings.fx, x => `${Math.round(x * 100)}%`)}${r('music', '音乐', 0, 1, 0.05, settings.music, x => `${Math.round(x * 100)}%`)}<label>画质<select data-set="quality">${[['auto', '自动'], ['high', '高'], ['medium', '中'], ['low', '低（最流畅）']].map(([v, n]) => `<option value="${v}" ${settings.quality === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label><label>显示声纹<input type="checkbox" data-set="ears" ${settings.ears ? 'checked' : ''}></label><label>跑步镜头起伏<input type="checkbox" data-set="bob" ${settings.bob ? 'checked' : ''}></label><label>显示伤害数字<input type="checkbox" data-set="numbers" ${settings.numbers ? 'checked' : ''}></label><label>显示帧率<input type="checkbox" data-set="fps" ${settings.fps ? 'checked' : ''}></label></section>`;
  }
  private lobbyHtml() {
    const l = this.lobby, r = this.room!; if (!l) return ''; const me = l.members.find(m => m.you), host = !!me?.host, state = { lobby: '准备中', alive: '行动中', dead: '已丧命', out: '已撤离' };
    const opts = r.kind !== 'private' ? '' : `<h3>规则 ${host ? '' : '<small>由房主设置</small>'}</h3><div class="opts"><span>模式</span><div class="seg">${(Object.keys(MODE_NAME) as Mode[]).map(m => btn('mode', MODE_NAME[m], l.opts.mode === m ? 'on' : '', `data-i="${m}" ${host ? '' : 'disabled'}`)).join('')}</div><span>AI 对手</span><div class="seg">${[0, 3, 6, 9, 11].map(n => btn('bots', String(n), l.opts.bots === n ? 'on' : '', `data-i="${n}" ${host ? '' : 'disabled'}`)).join('')}</div><span>AI 难度</span><div class="seg">${DIFF_NAME.map((n, i) => btn('rdiff', n, l.opts.diff === i ? 'on' : '', `data-i="${i}" ${host ? '' : 'disabled'}`)).join('')}</div></div>`;
    return `<section><h3>${r.kind === 'quick' ? '快速匹配' : '私人房间'} <span class="code">${r.code}</span>${btn('copy', '复制邀请链接')}</h3><ul class="members">${l.members.map(m => `<li style="--c:${css(HEROES[m.hero].color)}"><b>${esc(m.name)}${m.you ? '（你）' : ''}</b><span>${HEROES[m.hero].name} · Lv ${m.level}</span><i>${m.host ? '房主 · ' : ''}${state[m.state]}</i></li>`).join('')}</ul>${opts}</section>${l.playing ? '' : this.agents(this.p!)}
      ${l.last.length ? `<section class="fill"><h3>上一局</h3>${board(l.last)}</section>` : ''}<section class="row">${l.playing ? '<p>对局进行中，结束后可以开始下一局</p>' : l.auto > 0 ? `<p class="auto">${l.auto} 秒后自动开始，空位由 AI 调查员补上</p>` : ''}${!l.playing && host ? btn('start', l.auto > 0 ? '立即开始' : '启程', 'main') : ''}${!l.playing && !host && !l.auto ? '<p>等待房主开始…</p>' : ''}${btn('leave', '离开房间')}</section>`;
  }
  result(m: Extract<S2C, { t: 'over' }>, solo: boolean, canWatch: boolean) {
    const p = this.p!, s = m.settle; $('result').className = `screen ${m.win ? 'win' : 'lose'}`;
    $('result').innerHTML = `<div class="sheet"><h1>${m.win ? '走出雾港' : '葬身雾中'}</h1><p>${esc(m.reason)}${m.win ? '' : '，携带的一切都留在了雾里'}</p><div class="rec"><div><b>${m.kills}</b>击倒对手</div><div><b>${m.mons}</b>放逐怪物</div><div><b>${clock(m.time)}</b>存活</div><div><b>£${valueOf(m.items).toLocaleString()}</b>${m.win ? '带出' : '损失'}</div></div>
      ${s ? `<div class="xp"><span>经验 +${s.xp}</span><div class="track"><div style="width:${(p.xp / levelNeed(p.level)) * 100}%"></div></div><span>Lv ${s.level}${s.levels ? ` <em>升级！获得 ${s.levels} 点学识</em>` : ''}</span></div>` : ''}
      ${s?.jobs.length ? `<div>${s.jobs.map(j => `<div class="jobline ${j.ok && m.win ? 'ok' : ''}"><span>${j.ok ? '✓' : '✗'} ${JOBS[j.id].name}</span><span>${j.ok && m.win ? `+£${JOBS[j.id].money}` : j.ok ? '没能活着领赏' : '未完成'}</span></div>`).join('')}</div>` : ''}
      ${m.items.length ? `<h3>${m.win ? '带回的遗物' : '失去的遗物'}</h3><div class="grid">${m.items.map(i => cell(i, 'disabled')).join('')}</div>` : ''}${m.augs.length ? `<h3>缔结的契约</h3><div class="build">${m.augs.map(i => { const a = augment(i); return `<span class="${a.tier}" title="${a.desc}">${a.icon} ${a.name}</span>`; }).join('')}</div>` : ''}
      <div class="row">${btn('back', solo ? '返回事务所' : '返回房间', 'main')}${solo ? btn('again', '再来一局') : ''}${canWatch ? btn('watch', '观战') : ''}</div></div>`;
  }
}
function board(l: LobbyMsg['last']) { return `<table class="board"><tr><th></th><th>调查员</th><th>结局</th><th>带出</th><th>击倒</th></tr>${l.slice(0, 10).map((s, i) => `<tr class="${s.you ? 'you' : ''}"><td>${i + 1}</td><td>${esc(s.name)}${s.bot ? ' <small>AI</small>' : ''}</td><td>${s.out ? '撤离' : '未撤离'}</td><td>£${s.value.toLocaleString()}</td><td>${s.kills}</td></tr>`).join('')}</table>`; }
