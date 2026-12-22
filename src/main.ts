import RAPIER from '@dimforge/rapier3d-compat';
import './style.css';
import { Game } from './game';

async function boot() {
  await RAPIER.init();
  const game = new Game(document.getElementById('view') as HTMLCanvasElement);
  document.getElementById('loading')!.remove();
  if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game; // 仅开发模式，用于调试
  let last = performance.now();
  const loop = (now: number) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
    game.update(dt); game.render(); requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
boot().catch(e => { document.getElementById('loading')!.textContent = `启动失败：${e instanceof Error ? e.message : e}`; console.error(e); });
