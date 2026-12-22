/** 仅开发模式：固定机位截图、角色陈列、自动驾驶。生产构建不包含这个文件 */
import type * as THREE from 'three';
import type { HeroId, MonsterId } from '../sim/config';
import { ambientAt } from './gi';
import { FREE } from './moves';
import { makeBody, type Body } from './people';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any; const W = window as Any; let cast: { b: Body; m: Any }[] = [];
W.shot = async (p: number[], l: number[], fov = 70, ex?: number, lamp?: number[]) => {
  document.getElementById('menu')!.style.display = 'none'; const a = W.__app as Any; a._f ??= a.frame.bind(a); const cam = a.camera as THREE.PerspectiveCamera, r = a.renderer as THREE.WebGLRenderer;
  a.frame = (dt: number) => { a.t += Math.min(dt, 0.05); cam.position.set(p[0], p[1], p[2]); cam.lookAt(l[0], l[1], l[2]); cam.fov = fov; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); a.stage.update(dt, cam.position); a.fx.update(dt, innerHeight); for (const c of cast) c.b.update(Math.min(dt, 0.05), c.m); a.stage.torch.intensity = lamp?.[3] ?? 0; if (lamp) a.stage.torch.position.set(lamp[0], lamp[1], lamp[2]); a.post.time = a.t; a.post.exposure = ex ?? a.meter(ambientAt(cam.position).e); a.post.render(cam, () => r.render(a.stage.scene, cam), () => r.render(a.stage.glow, cam)); }; await new Promise(x => setTimeout(x, 700)); return a.post.exposure;
};
W.unshot = () => { const a = W.__app as Any; if (a._f) a.frame = a._f; W.lineup([]); document.getElementById('menu')!.style.display = ''; };
W.lineup = (ids: (HeroId | MonsterId)[], x0 = -3.6, dx = 1.25, z = 20, yaw = 0.25) => { const a = W.__app as Any; for (const c of cast) a.stage.scene.remove(c.b.root); cast = ids.map((id, i) => { const b = makeBody(id); b.root.position.set(x0 + i * dx, 0, z); a.stage.scene.add(b.root); return { b, m: { vx: 0, vz: 0, yaw, pitch: 0, air: false, hold: FREE } }; }); if (a.hero) a.hero.root.visible = !ids.length; W.cast = cast; };
/** 开始单人局并跳过选择；hero 可换角色 */
W.solo = async (hero?: HeroId, drill = false) => { const a = W.__app as Any, wait = (t: number) => new Promise(r => setTimeout(r, t)); if (a.match) { a.conn.send({ t: 'leave' }); a.endMatch(); await wait(300); } if (hero) { a.conn.send({ t: 'op', op: { k: 'hero', id: hero } }); await wait(250); } a.conn.send({ t: 'solo', diff: 0, drill }); for (let i = 0; i < 60 && a.match?.phase !== 'play'; i++) await wait(100); const m = a.match; while (m.aug?.pending) { m.choosing = true; m.pick(0); await wait(150); } m.free = true; m.pause(false); W.m = m; return m.f.pos.toArray(); };
/** 测量整帧耗时（毫秒）：读回一个像素迫使显卡完成绘制 */
W.bench = async (n = 24) => { const a = W.__app as Any, gl = (a.renderer as THREE.WebGLRenderer).getContext(), px = new Uint8Array(4), f = a.frame.bind(a), T: number[] = [], i = a.renderer.info; let c = 0, tr = 0; for (let k = 0; k < n + 4; k++) { i.autoReset = false; i.reset(); const t = performance.now(); f(0.016); const cpu = performance.now() - t; a.renderer.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (k > 3) { T.push(performance.now() - t); c += cpu / n; } tr = i.render.triangles; i.autoReset = true; } T.sort((x, y) => x - y); return [+T[n >> 2].toFixed(1), +T[n >> 1].toFixed(1), `cpu ${c.toFixed(1)}`, i.render.calls, tr, a.post.quality, +a.dprK.toFixed(2)].join(" "); };
/** 自动驾驶：走向目标点或最近的敌人并攻击，用于截图和联机压力测试 */
W.auto = (goal: { x: number; z: number } | null, o: { range?: number; fight?: boolean } = {}) => {
  clearInterval(W._auto); if (!goal && !o.fight) { W.m?.keys.clear(); if (W.m) W.m.firing = false; return; } let path: { x: number; z: number }[] = [], t = 0, dest = '';
  W._auto = setInterval(() => { const m = W.__app?.match as Any; if (!m || m.phase !== 'play') return; m.free = true; if (m.paused) m.pause(false); if (m.aug?.pending) { m.choosing = true; m.pick(0); } const f = m.f, nav = m.k.stage.world.nav; let foe: Any = null, bd = 26; if (o.fight) for (const u of m.units.values()) if (u.vis && !u.ally) { const d = Math.hypot(u.pos.x - f.pos.x, u.pos.z - f.pos.z); if (d < bd && m.k.stage.world.sees(f.eye(), u.pos.clone().setY(1.4))) { bd = d; foe = u; } } const R = o.range ?? 2.2; m.keys.clear();
    if (foe) { const tx = foe.pos.x, tz = foe.pos.z, a = Math.atan2(-(tx - f.pos.x), -(tz - f.pos.z)); m.yaw += Math.atan2(Math.sin(a - m.yaw), Math.cos(a - m.yaw)) * 0.5; m.pitch = Math.atan2(foe.pos.y + 1.1 * foe.body.scale - f.pos.y - 1.62, bd); m.firing = bd < R + 1; if (bd > R) m.keys.add('KeyW'); return; } m.firing = false; if (!goal) return;
    if (--t < 0 || dest !== `${goal.x},${goal.z}`) { t = 30; dest = `${goal.x},${goal.z}`; path = nav.path(f.pos, goal); } while (path.length && Math.hypot(path[0].x - f.pos.x, path[0].z - f.pos.z) < 0.7) path.shift(); if (!path.length) return; const a = Math.atan2(-(path[0].x - f.pos.x), -(path[0].z - f.pos.z)); m.yaw += Math.atan2(Math.sin(a - m.yaw), Math.cos(a - m.yaw)) * 0.4; m.pitch *= 0.8; m.keys.add('KeyW'); }, 33);
};
