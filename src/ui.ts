import * as THREE from 'three';
import { TIER_NAME, augment, xpNeed } from './augments';
import { ITEMS, RARITY_COLOR, SHOP, WEAPONS, type ShopId } from './config';
import { save, valueOf } from './save';
import type { Game } from './game';
import type { Player } from './player';

const $ = (id: string) => document.getElementById(id)!;
const show = (id: string, v: boolean) => $(id).classList.toggle('hidden', !v);
const text = (id: string, v: string) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
export const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const itemHtml = (id: string, attr: string) => {
  const i = ITEMS[id];
  return `<button class="item" ${attr} style="--c:${RARITY_COLOR[i.rarity]}"><span class="ico">${i.icon}</span><span class="nm">${i.name}</span><span class="sub">${i.size} 格 · ¥${i.value}</span></button>`;
};

/** HUD 所需的数据与操作，单机和联机各实现一份 */
export interface HudView {
  readonly online: boolean; readonly status: string; readonly player: Player; readonly weapon: { mag: number; reserve: number }; readonly wi: number;
  readonly crossGap: number; readonly reloadT: number; readonly bag: string[]; readonly bagUsed: number; readonly bagCap: number;
  readonly level: number; readonly xp: number; readonly pending: number; readonly threat: number; readonly timeLeft: number;
  readonly extractT: number; readonly extractK: number; readonly panelOpen: boolean; readonly openBox: { name: string; items: string[]; revealed: number } | null;
  take(i: number): unknown; useBagItem(i: number): void; closePanel(): void; resume(): void; quit(): void; leaveResult(): void;
}

export class UI {
  readonly picked = new Set<ShopId>();
  private hitT = 0; private hurtT = 0; private markers: HTMLElement[] = [];
  private g: HudView;
  constructor(private solo: Game) {
    this.g = solo; const g = solo;
    $('start').onclick = () => g.startRaid();
    $('again').onclick = () => this.g.leaveResult();
    $('resume').onclick = () => this.g.resume();
    $('quit').onclick = () => this.g.quit();
    $('sell').onclick = () => g.sellAll();
    $('closeBag').onclick = () => this.g.closePanel();
    $('reroll').onclick = () => g.reroll();
    $('cards').onclick = e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-aug]'); if (b) g.pick(+b.dataset.aug!); };
    $('shop').onclick = e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-shop]'); if (!b) return;
      const id = b.dataset.shop as ShopId; this.picked.has(id) ? this.picked.delete(id) : this.picked.add(id); this.menu();
    };
    $('panel').onclick = e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-take],[data-bag]'); if (!b) return;
      if (b.dataset.take) this.g.take(+b.dataset.take); else this.g.useBagItem(+b.dataset.bag!);
    };
  }
  bind(v: HudView) {
    this.g = v; $('hud').classList.toggle('online', v.online);
    text('pauseTitle', v.online ? '菜单（对局仍在进行）' : '已暂停'); text('again', v.online ? '返回房间' : '返回基地');
    $('pauseBuild').innerHTML = $('resBuild').innerHTML = $('augRow').innerHTML = '';
  }
  screen(name: 'menu' | 'hud' | 'result' | 'online') { for (const s of ['menu', 'result', 'online']) show(s, s === name); show('hud', name === 'hud'); show('pause', false); show('panel', false); show('choose', false); }
  choose(v: boolean) {
    show('choose', v); if (!v) return;
    const g = this.solo;
    $('cards').innerHTML = g.choices.map((id, i) => { const a = augment(id); return `<button class="aug ${a.tier}" data-aug="${i}"><em>${TIER_NAME[a.tier]}</em><span class="big">${a.icon}</span><b>${a.name}</b><span>${a.desc}</span><kbd>${i + 1}</kbd></button>`; }).join('');
    ($('reroll') as HTMLButtonElement).disabled = g.rerolls <= 0; text('reroll', `[R] 刷新（剩 ${g.rerolls} 次）`);
  }
  /** 当前构筑：HUD 上显示图标，暂停和结算界面显示说明 */
  build() {
    const list = [...this.solo.augs].map(augment);
    $('augRow').innerHTML = list.map(a => `<i class="${a.tier}">${a.icon}</i>`).join('');
    const full = list.map(a => `<div class="item ${a.tier}"><span class="ico">${a.icon}</span><span class="nm">${a.name}</span><span class="sub">${a.desc}</span></div>`).join('');
    $('pauseBuild').innerHTML = full; $('resBuild').innerHTML = full;
  }
  pause(v: boolean) { show('pause', v); }
  cost() { return SHOP.filter(s => this.picked.has(s.id)).reduce((a, s) => a + s.price, 0); }
  menu() {
    text('money', `¥${save.money}`); text('record', `行动 ${save.raids} 次 · 成功撤离 ${save.wins} 次`);
    const counts = new Map<string, number>(); save.stash.forEach(i => counts.set(i, (counts.get(i) ?? 0) + 1));
    $('stash').innerHTML = [...counts].map(([id, n]) => `<div class="item" style="--c:${RARITY_COLOR[ITEMS[id].rarity]}"><span class="ico">${ITEMS[id].icon}</span><span class="nm">${ITEMS[id].name} ×${n}</span><span class="sub">¥${ITEMS[id].value * n}</span></div>`).join('') || '<p class="dim">仓库是空的。活着撤离才能把物资带回来。</p>';
    ($('sell') as HTMLButtonElement).disabled = !save.stash.length; text('sell', `全部出售 ¥${valueOf(save.stash)}`);
    $('shop').innerHTML = SHOP.map(s => `<button class="buy ${this.picked.has(s.id) ? 'on' : ''}" data-shop="${s.id}"><b>${s.name}</b><span>${s.desc}</span><em>¥${s.price}</em></button>`).join('');
    const c = this.cost(), ok = c <= save.money;
    ($('start') as HTMLButtonElement).disabled = !ok; text('start', ok ? (c ? `开始行动（花费 ¥${c}）` : '开始行动') : '资金不足');
  }
  result(win: boolean, reason: string, items: string[], kills: number, time: number) {
    $('result').classList.toggle('win', win); text('resTitle', win ? '撤离成功' : '行动失败'); text('resReason', reason);
    text('resStats', `${this.g.online ? '' : `等级 ${this.g.level} · `}击杀 ${kills} · 用时 ${clock(time)} · ${win ? '带出' : '损失'}物资 ¥${valueOf(items)}`);
    $('resItems').innerHTML = items.map(i => itemHtml(i, 'disabled')).join('') || '<p class="dim">没有物资</p>';
  }
  panel() {
    const g = this.g, box = g.openBox; show('panel', g.panelOpen); if (!g.panelOpen) return;
    show('boxCol', !!box); text('boxName', box?.name ?? '');
    if (box) {
      $('boxItems').innerHTML = box.items.map((id, i) => i < box.revealed ? itemHtml(id, `data-take="${i}"`) : '<div class="item unk"><span class="ico">❔</span><span class="nm">搜索中…</span></div>').join('') || '<p class="dim">已搜空</p>';
    }
    text('bagName', `背包 ${g.bagUsed}/${g.bagCap} 格 · ¥${valueOf(g.bag)}`);
    $('bagItems').innerHTML = g.bag.map((id, i) => itemHtml(id, `data-bag="${i}"`)).join('') || '<p class="dim">背包是空的</p>';
    text('bagTip', box ? '点击左侧拿取，点击右侧放回 · F 全部拿取 · Tab 关闭' : '点击物品丢弃 · H 使用医疗包 · Tab 关闭');
  }
  toast(msg: string, color = '#fff') {
    const d = document.createElement('div'); d.textContent = msg; d.style.color = color; $('toasts').prepend(d); setTimeout(() => d.remove(), 3200);
    while ($('toasts').children.length > 5) $('toasts').lastChild!.remove();
  }
  hit(head: boolean, kill: boolean) { this.hitT = 0.16; $('hitmark').className = kill ? 'kill' : head ? 'head' : ''; }
  hurt(angle: number) { this.hurtT = 0.9; $('hurtdir').style.transform = `rotate(${angle}rad)`; }

  setMarkers(n: number) {
    this.markers.forEach(m => m.remove());
    this.markers = Array.from({ length: n }, () => { const d = document.createElement('div'); d.className = 'marker'; $('hud').append(d); return d; });
  }
  marker(i: number, p: THREE.Vector3, cam: THREE.PerspectiveCamera, label: string) {
    const v = p.clone().applyMatrix4(cam.matrixWorldInverse), behind = v.z > 0;
    v.applyMatrix4(cam.projectionMatrix);
    let x = behind ? -v.x : v.x, y = behind ? -0.45 : v.y;
    if (behind) x = Math.sign(x || 1) * 0.88;
    x = Math.max(-0.88, Math.min(0.88, x)); y = Math.max(-0.45, Math.min(0.82, y));
    const m = this.markers[i]; m.style.left = `${(x * 50 + 50).toFixed(2)}%`; m.style.top = `${(50 - y * 50).toFixed(2)}%`;
    if (m.textContent !== label) m.textContent = label;
  }
  update(dt: number, prompt: string) {
    const g = this.g, p = g.player, w = g.weapon, d = WEAPONS[g.wi];
    this.hitT -= dt; this.hurtT -= dt;
    $('hitmark').style.opacity = this.hitT > 0 ? '1' : '0'; $('hurtdir').style.opacity = String(Math.max(0, this.hurtT)); 
    $('vignette').style.opacity = String(Math.max(this.hurtT * 0.6, p.hp < p.maxHp / 3 ? 0.55 : 0));
    const total = p.maxHp + p.maxShield + Math.max(p.armor, 0), bar = (id: string, v: number) => ($(id).style.width = `${(v / total) * 100}%`);
    bar('barHp', p.hp); bar('barArmor', p.armor); bar('barShield', p.shield); text('hpText', `${Math.ceil(p.hp + p.armor + p.shield)}`);
    text('hpMax', `/ ${Math.ceil(total)}`);
    text('ammo', p.ultT > 0 ? '∞' : String(w.mag)); text('reserve', `/ ${w.reserve}`); text('gunName', `${d.name}${g.reloadT > 0 ? ' · 换弹中' : ''}`);
    const cd = (id: string, ready: boolean, label: string) => { $(id).classList.toggle('ready', ready); text(`${id}T`, label); };
    cd('skDash', p.dashes > 0, p.dashes > 0 ? `×${p.dashes}` : p.dashCd.toFixed(1));
    cd('skNade', p.grenadeCd <= 0, p.grenadeCd > 0 ? p.grenadeCd.toFixed(1) : 'E');
    const meds = g.bag.filter(i => i === 'medkit').length; cd('skMed', meds > 0, p.medT > 0 ? p.medT.toFixed(1) : `×${meds}`);
    cd('skUlt', p.ult >= 1 || p.ultT > 0, p.ultT > 0 ? p.ultT.toFixed(1) : `${Math.floor(p.ult * 100)}%`);
    text('lvl', `Lv ${g.level}`); $('xpBar').style.width = `${(g.xp / xpNeed(g.level)) * 100}%`;
    show('pending', g.pending > 0); text('pending', `按 C 选择海克斯 ×${g.pending}`); text('threat', g.threat ? `威胁等级 ${g.threat}` : '');
    text('timer', clock(g.timeLeft)); $('timer').classList.toggle('low', g.timeLeft < 60);
    text('bagInfo', `背包 ${g.bagUsed}/${g.bagCap} · ¥${valueOf(g.bag)}`); text('killInfo', g.status);
    show('prompt', !!prompt && !g.panelOpen); text('prompt', prompt);
    show('extract', g.extractT > 0); $('extractBar').style.width = `${g.extractK * 100}%`;
    $('cross').style.setProperty('--gap', `${(g.crossGap).toFixed(1)}px`); show('cross', !g.panelOpen);
    if (g.openBox) this.panelTick();
  }
  private lastKey = '';
  private panelTick() { const b = this.g.openBox!, k = `${b.revealed}/${b.items.length}`; if (k !== this.lastKey) { this.lastKey = k; this.panel(); } }
}
