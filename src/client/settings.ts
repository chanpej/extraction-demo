import type { Quality } from './post';
export interface Settings { sens: number; ads: number; fov: number; fx: number; music: number; quality: 'auto' | Quality; numbers: boolean; fps: boolean }
const KEY = 'hex-extraction-settings', BASE: Settings = { sens: 1, ads: 0.85, fov: 82, fx: 0.7, music: 0.45, quality: 'auto', numbers: true, fps: false };
function load(): Settings { try { const d = JSON.parse(localStorage.getItem(KEY) ?? '{}'), o = { ...BASE }; for (const k of ['sens', 'ads', 'fov', 'fx', 'music'] as const) if (Number.isFinite(d[k])) o[k] = d[k]; if (['auto', 'high', 'medium', 'low'].includes(d.quality)) o.quality = d.quality; for (const k of ['numbers', 'fps'] as const) if (typeof d[k] === 'boolean') o[k] = d[k]; return o; } catch { return { ...BASE }; } }
export const settings = load();
export function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* 隐私模式下不保存 */ } }
