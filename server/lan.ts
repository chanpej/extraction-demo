import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';

const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/, VIRTUAL = /vethernet|vmware|virtualbox|vbox|wsl|hyper-v|docker|loopback|tap|tun\b|zerotier|tailscale/i;
/** 服务器是否接受别的电脑连接 */
export function isOpen(http: Server) { const a = http.address() as AddressInfo | string | null; return !!a && typeof a === 'object' && !/^(127\.|::1$)/.test(a.address); }
/** 同一局域网的朋友可以打开的网址；真实网卡排在虚拟网卡前面 */
export function lanUrls(http: Server, nets = networkInterfaces()): string[] {
  if (!isOpen(http)) return []; const { port } = http.address() as AddressInfo, list = Object.entries(nets).flatMap(([name, l]) => (l ?? []).filter(i => i.family === 'IPv4' && !i.internal && PRIVATE.test(i.address)).map(i => ({ ip: i.address, k: +VIRTUAL.test(name) * 10 + +!i.address.startsWith('192.168.') })));
  return list.sort((a, b) => a.k - b.k).slice(0, 3).map(x => `http://${x.ip}:${port}`);
}
/** 只有本机和局域网里的人才需要知道内网地址；经反向代理来的公网访客不给 */
export function isLocal(req: IncomingMessage) { const ip = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, ''); return !req.headers['x-forwarded-for'] && !req.headers.forwarded && (/^127\./.test(ip) || ip === '::1' || PRIVATE.test(ip)); }
