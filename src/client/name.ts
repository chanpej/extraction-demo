import { NAME_MAX, NO_NAME, cleanName } from '../sim/profile';
import { $, show, text } from './hud';

const FIRST = ['守灯', '黑帆', '铜钟', '盐港', '渡鸦', '深井', '苦艾', '锈锚', '长烛', '灰潮', '夜航', '白蜡'], LAST = ['水手', '抄写员', '药剂师', '记者', '掘墓人', '领航员', '钟匠', '侦探', '捕鲸人', '守夜人', '教授', '信使'];
const any = (a: string[]) => a[Math.floor(Math.random() * a.length)];
/** 起名窗口。没起过名的人第一次联机时会先弹出来，之后不再打扰 */
export class NameBox {
  on = false; private next: (() => void) | null = null; private in = $<HTMLInputElement>('nameIn');
  constructor(private save: (name: string) => void, private deny: (m: string) => void) { this.in.addEventListener('input', () => this.check()); }
  /** 联机前先确认有名字，再继续原来要做的事 */
  first(now: string | undefined, next: () => void) { let asked = false; try { asked = !!sessionStorage.getItem('fog-harbor-asked'); sessionStorage.setItem('fog-harbor-asked', '1'); } catch { /* 无法保存时每次都问 */ } if (now !== NO_NAME || asked) next(); else this.open(now, next); }
  open(now = NO_NAME, next: (() => void) | null = null) { this.next = next; this.on = true; text('nameSkip', next ? '以后再说' : '取消'); show('nameBox', true); if (now === NO_NAME) this.dice(); else { this.in.value = now; this.check(); } this.in.focus(); this.in.select(); }
  dice() { this.in.value = any(FIRST) + any(LAST); this.check(); this.in.select(); }
  /** 返回能用的名字；不能用时返回空字符串 */
  private check() { const raw = this.in.value, s = cleanName(raw), ok = s !== NO_NAME, n = [...raw.trim()].length; text('nameNote', !raw.trim() ? '' : !ok ? '换一个名字吧' : n > NAME_MAX ? `太长了，会显示成“${s}”` : `${n} / ${NAME_MAX} 个字`); $('nameNote').classList.toggle('bad', !!raw.trim() && (!ok || n > NAME_MAX)); return ok ? s : ''; }
  submit() { const s = this.check(); if (!s) { this.deny('先写一个名字，或者点“随机”'); this.in.focus(); return; } const next = this.next; this.close(); this.save(s); next?.(); }
  skip() { const next = this.next; this.close(); next?.(); }
  close() { if (!this.on) return; this.on = false; this.next = null; this.in.blur(); show('nameBox', false); }
}
