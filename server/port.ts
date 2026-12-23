import { get } from 'node:http';
import { connect } from 'node:net';

/** 端口上现在是谁：没人、别的程序，或者另一个雾港窗口 */
export type Holder = { k: 'free' } | { k: 'other' } | { k: 'game'; version: string; lan: boolean };
export const TAG = 'x-fog-harbor';
const taken = (host: string, port: number) => new Promise<boolean>(r => { const s = connect({ host, port, timeout: 1000 }); s.on('connect', () => { s.destroy(); r(true); }).on('timeout', () => { s.destroy(); r(true); }).on('error', () => r(false)); });
const ask = (host: string, port: number) => new Promise<Holder>(r => {
  const q = get({ host, port, path: '/healthz', timeout: 1500 }, res => {
    let s = ''; res.setEncoding('utf8').on('data', d => { if (s.length < 9) s += d; }).on('end', () => { const [version = '', mode = ''] = String(res.headers[TAG] ?? '').split(' '); r(s === 'ok' ? { k: 'game', version, lan: mode === 'lan' } : { k: 'other' }); }).on('error', () => r({ k: 'other' }));
  }); q.on('timeout', () => q.destroy()).on('error', () => r({ k: 'other' }));
});
/** 必须主动去连一下：Windows 上旧程序占着 127.0.0.1 时，新服务器监听 0.0.0.0 照样成功，但浏览器打开 localhost 连到的是旧程序 */
export async function holder(port: number): Promise<Holder> { for (const h of ['127.0.0.1', '::1']) if (await taken(h, port)) return ask(h, port); return { k: 'free' }; }
