import type { C2S, S2C } from '../sim/protocol';

const KEY = 'hex-extraction-token';
/** 玩家身份：浏览器本地生成的随机令牌。换浏览器即换账号 */
function token() {
  const make = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  try { // ?as=xxx 仅用于开发时在一台电脑上开多个账号
    const as = import.meta.env.DEV ? new URLSearchParams(location.search).get('as') : null, k = as ? `${KEY}-${as}` : KEY; let t = localStorage.getItem(k); if (!t || !/^[0-9a-f]{32}$/.test(t)) { t = make(); localStorage.setItem(k, t); } return t;
  } catch { return make(); }
}
export class Conn {
  private ws: WebSocket | null = null; private tries = 0; private stopped = false; private id = token(); readonly lag = import.meta.env.DEV ? Math.max(0, Number(new URLSearchParams(location.search).get('lag')) || 0) : 0; online = false; rtt = 0;
  constructor(private on: (m: S2C) => void, private state: (online: boolean, msg: string) => void) { this.open(); setInterval(() => this.send({ t: 'ping', c: performance.now() }), 1000); }
  private open() {
    const ws = (this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`));
    ws.onopen = () => { this.tries = 0; this.online = true; this.state(true, ''); this.send({ t: 'hello', token: this.id }); };
    ws.onmessage = e => { const m = JSON.parse(e.data) as S2C, go = () => { if (m.t === 'pong') { const d = performance.now() - m.c; this.rtt = this.rtt ? this.rtt * 0.8 + d * 0.2 : d; } else this.on(m); }; if (this.lag) setTimeout(go, this.lag); else go(); };
    ws.onclose = e => { if (this.ws !== ws) return; this.online = false; if (e.code === 4001) { this.stopped = true; this.state(false, '账号已在另一个窗口登录，本窗口已断开'); return; } this.state(false, '连接中断，正在重连…'); if (!this.stopped) setTimeout(() => this.open(), Math.min(5000, 400 * 2 ** this.tries++)); };
  }
  send(m: C2S) { const go = () => { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }; if (this.lag) setTimeout(go, this.lag); else go(); }
}
