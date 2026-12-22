import RAPIER from '@dimforge/rapier3d-compat';
import './style.css';
import { Game } from './game';
import { Online } from './net/online';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

async function boot() {
  await RAPIER.init();
  const game = new Game($<HTMLCanvasElement>('view'));
  let online: Online | null = null;
  $('loading').remove();

  const showJoin = (msg = '') => { game.toMenu(); game.ui.screen('online'); $('joinBox').classList.remove('hidden'); $('lobby').classList.add('hidden'); $('netMsg').textContent = msg; };
  const nick = $<HTMLInputElement>('nick'), code = $<HTMLInputElement>('code');
  try { nick.value = localStorage.getItem('extraction-demo-nick') ?? ''; } catch { /* 无法读取时留空 */ }
  $('goOnline').onclick = () => showJoin();
  $('joinBox').onsubmit = e => {
    e.preventDefault(); if (online) return;
    try { localStorage.setItem('extraction-demo-nick', nick.value); } catch { /* 无法保存时忽略 */ }
    online = new Online(game, nick.value, code.value, msg => { online = null; showJoin(msg); });
    expose();
  };
  $('startMatch').onclick = () => online?.startMatch();
  $('copyLink').onclick = async () => {
    const url = online ? location.origin + online.link() : ''; if (!url) return;
    try { await navigator.clipboard.writeText(url); $('netMsg').textContent = '链接已复制'; } catch { $('netMsg').textContent = url; } // 局域网 http 下浏览器不允许写剪贴板，直接显示
  };
  $('leaveOnline').onclick = () => { if (online) online.leave(); history.replaceState(null, '', location.pathname); game.toMenu(); };

  const expose = () => { if (import.meta.env.DEV) Object.assign(window, { __game: game, __online: online }); }; // 仅开发模式，用于调试
  expose();
  const room = new URLSearchParams(location.search).get('room');
  if (room) { code.value = room; showJoin(); }

  let last = performance.now();
  const loop = (now: number) => {
    const dt = Math.max(0, (now - last) / 1000); last = now;
    if (online) online.frame(dt); else { game.update(Math.min(0.05, dt)); game.render(); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
boot().catch(e => { const l = document.getElementById('loading'); if (l) l.textContent = `启动失败：${e instanceof Error ? e.message : e}`; console.error(e); });
