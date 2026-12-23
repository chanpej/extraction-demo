/** 防误触：危险的按钮要长按，或者再点一次才生效 */
export const HOLD = 1100;
let asked: HTMLElement | null = null, timer = 0;
const clear = () => { clearTimeout(timer); if (!asked) return; asked.classList.remove('ask'); if (asked.dataset.label) { asked.textContent = asked.dataset.label; delete asked.dataset.label; } delete asked.dataset.asking; asked = null; };
/** 第一次点只是询问，2.5 秒内再点同一个按钮才返回 true */
export function confirmed(b: HTMLElement, msg: string): boolean {
  if (asked === b) { clear(); return true; } clear(); asked = b; b.classList.add('ask'); if (b.classList.contains('cell')) b.dataset.asking = msg; else { b.dataset.label = b.textContent ?? ''; b.textContent = msg; } timer = window.setTimeout(clear, 2500); return false;
}
/** 按住按钮，进度走满才执行；中途松手、移开就取消 */
export function holdable(b: HTMLElement, run: () => void) {
  let t = 0; const stop = () => { clearTimeout(t); t = 0; b.classList.remove('holding'); }, begin = () => { if (t) return; b.classList.add('holding'); t = window.setTimeout(() => { stop(); run(); }, HOLD); }; b.style.setProperty('--time', `${HOLD}ms`);
  b.addEventListener('pointerdown', e => { if (e.button === 0) begin(); }); for (const k of ['pointerup', 'pointerleave', 'pointercancel', 'blur'] as const) b.addEventListener(k, stop);
  b.addEventListener('keydown', e => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); if (!e.repeat) begin(); } }); b.addEventListener('keyup', stop);
}
