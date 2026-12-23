import type { Quality } from './post';
export interface Settings { sens: number; fov: number; fx: number; music: number; quality: 'auto' | Quality; numbers: boolean; fps: boolean; /** 声纹、镜头起伏 */ ears: boolean; /** 走路时镜头起伏的强度 0–1 */ bob: number; /** 敌人红色描边的强度 0–1，0 为关闭 */ rim: number; v: number }
const KEY = 'fog-harbor-settings', BASE: Settings = { sens: 1, fov: 95, fx: 0.7, music: 0.45, quality: 'auto', numbers: true, fps: false, ears: true, bob: 0.3, rim: 0.4, v: 2 };
function load(): Settings { try { const d = JSON.parse(localStorage.getItem(KEY) ?? '{}'), o = { ...BASE }; for (const k of ['sens', 'fov', 'fx', 'music', 'bob', 'rim'] as const) if (Number.isFinite(d[k])) o[k] = d[k]; if (['auto', 'high', 'medium', 'low'].includes(d.quality)) o.quality = d.quality; if (d.v !== 2) o.fov = BASE.fov; /* 旧版的视野是竖直角度，数值不能沿用 */ for (const k of ['numbers', 'fps', 'ears'] as const) if (typeof d[k] === 'boolean') o[k] = d[k]; return o; } catch { return { ...BASE }; } }
export const settings = load();
export function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* 隐私模式下不保存 */ } }
