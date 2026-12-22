import { ITEMS } from './config';
const KEY = 'extraction-demo-save-v1';
export interface Save { money: number; stash: string[]; raids: number; wins: number }
export const save: Save = load();

function load(): Save {
  const base: Save = { money: 500, stash: [], raids: 0, wins: 0 };
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    for (const k of ['money', 'raids', 'wins'] as const) if (Number.isFinite(d[k])) base[k] = d[k];
    if (Array.isArray(d.stash)) base.stash = d.stash.filter((i: unknown) => typeof i === 'string' && i in ITEMS);
  } catch { /* 存档损坏时使用初始存档 */ }
  return base;
}
export function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* 隐私模式下无法存档 */ }
}
export const valueOf = (ids: string[]) => ids.reduce((s, i) => s + ITEMS[i].value, 0);
