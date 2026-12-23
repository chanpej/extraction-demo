import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { attachGameServer } from '../server/attach';
import { isLocal, lanUrls } from '../server/lan';
import { TAG, holder } from '../server/port';
import { Store } from '../server/store';
import { NO_NAME, applyOp, beginRaid, cleanName, endRaid, newProfile, sanitize } from '../src/sim/profile';
import type { C2S, S2C } from '../src/sim/protocol';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
describe('存档规则', () => {
  it('买卖、装备、卸下守恒', () => { const p = newProfile(); expect(applyOp(p, { k: 'buy', id: 'armor1' })).toBeNull(); expect(p.money).toBe(460); expect(applyOp(p, { k: 'buy', id: 'tome' })).toBeTruthy(); expect(applyOp(p, { k: 'buy', id: 'edge2' })).toBe('资金不足'); applyOp(p, { k: 'equip', i: p.stash.indexOf('armor1') }); expect(p.load.armor).toBe('armor1'); applyOp(p, { k: 'equip', i: p.stash.indexOf('edge0') }); expect(p.load.c[0]).toBe('edge0'); expect(p.stash).not.toContain('edge0'); applyOp(p, { k: 'unequip', slot: 'c0' }); expect(p.load.c[0]).toBeNull(); expect(p.stash).toContain('edge0'); });
  it('非法操作不改动存档', () => { const p = newProfile(), s = JSON.stringify(p); for (const op of [null, {}, { k: 'sell', i: -1 }, { k: 'sell', i: 1.5 }, { k: 'sell', i: '0' }, { k: 'equip', i: 99 }, { k: 'hero', id: 'toString' }, { k: 'buy', id: '__proto__' }, { k: 'talent', id: 'hp' }, { k: 'unequip', slot: 'x' }]) expect(applyOp(p, op as never), JSON.stringify(op)).toBeTruthy(); expect(JSON.stringify(p)).toBe(s); });
  it('阵亡失去携带物，撤离保留', () => { const p = newProfile(); applyOp(p, { k: 'equip', i: p.stash.indexOf('edge0') }); const l = beginRaid(p); expect(l.c[0]).toBe('edge0'); expect(p.escrow).not.toBeNull(); endRaid(p, { win: false, kills: 1, mons: 2, gear: { c: l.c, armor: null, pack: null, r: null }, bag: ['idol'], time: 100 }); expect(p.load.c[0]).toBeNull(); expect(p.stash).not.toContain('idol'); expect(p.escrow).toBeNull(); expect(p.xp).toBeGreaterThan(0); });
  it('损坏或被篡改的存档会被清洗', () => { const p = sanitize({ money: 'x', stash: ['idol', 'smg0', 5], load: { c: ['idol', 'wind1'], armor: 'wind1', bag: 'x' }, level: -3, talents: { hp: 99 }, hero: 'constructor', name: '<b>\u0000x' }); expect(p).toMatchObject({ money: 800, stash: ['idol'], level: 1, hero: 'warden', talents: {}, name: '<b>x' }); expect(p.load).toEqual({ c: [null, 'wind1'], armor: null, pack: null, bag: [], r: null }); });
  it('数据库持久化；异常中断后退还装备；令牌不落明文', () => { const dir = mkdtempSync(join(tmpdir(), 'hex-')), f = join(dir, 'a.db'), k = Store.key('a'.repeat(32)); expect(k).not.toContain('aaaa'); let s = new Store(f); const p = s.load(k); p.money = 5; applyOp(p, { k: 'equip', i: p.stash.indexOf('edge0') }); beginRaid(p); s.save(k, p); s.close(); s = new Store(f); const q = s.load(k); expect(q.money).toBe(5); expect(q.stash).toContain('edge0'); expect(q.escrow).toBeNull(); s.close(); rmSync(dir, { recursive: true }); });
});

describe('真实连接', () => {
  let http: Server, url: string, srv: Awaited<ReturnType<typeof attachGameServer>>;
  class C { ws: WebSocket; log: S2C[] = []; code = 0; constructor(token: string) { this.ws = new WebSocket(url); this.ws.on('open', () => this.tx({ t: 'hello', token })); this.ws.on('message', m => this.log.push(JSON.parse(String(m)))); this.ws.on('close', c => { this.code = c; }); } tx(m: C2S | string) { this.ws.send(typeof m === 'string' ? m : JSON.stringify(m)); } got<T extends S2C['t']>(t: T) { return this.log.filter((x): x is Extract<S2C, { t: T }> => x.t === t); } async until(t: S2C['t'], ms = 6000) { const e = Date.now() + ms; while (!this.got(t).length) { if (Date.now() > e) throw new Error(`等不到 ${t}`); await wait(10); } } }
  const tok = (c: string) => c.repeat(32);
  beforeAll(async () => { http = createServer(); srv = await attachGameServer(http, { db: ':memory:', exclusive: true }); await new Promise<void>(r => http.listen(0, '127.0.0.1', r)); url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`; });
  afterAll(() => { http.closeAllConnections(); http.close(); });
  it('单人行动、断线重连、离开', async () => { const a = new C(tok('1')); await a.until('profile'); a.tx({ t: 'solo', diff: 0 }); await a.until('s'); expect(a.got('start')[0].agents.length).toBe(7); a.ws.terminate(); await wait(100); const b = new C(tok('1')); await b.until('s'); expect(b.got('start')[0].id).toBe(a.got('start')[0].id); b.tx({ t: 'op', op: { k: 'buy', id: 'medkit' } }); await b.until('error'); b.tx({ t: 'leave' }); await b.until('left'); await wait(50); expect([...srv.rooms.values()].filter(r => r.kind === 'solo')).toHaveLength(0); expect(b.got('profile').at(-1)!.p.raids).toBe(1); b.ws.close(); }, 15000);
  it('私人房间：加入、非房主不能开局、规则设置', async () => { const a = new C(tok('2')), b = new C(tok('3')); await a.until('profile'); await b.until('profile'); a.tx({ t: 'create' }); await a.until('joined'); const code = a.got('joined')[0].code; b.tx('garbage'); b.tx('null'); b.tx({ t: 'join', code: 'ZZZZ' }); await b.until('error'); b.tx({ t: 'join', code: code.toLowerCase() }); await b.until('joined'); b.tx({ t: 'start' }); a.tx({ t: 'opts', o: { mode: 'coop', bots: 99, diff: -4 } }); await wait(80); expect(b.got('start')).toHaveLength(0); expect(b.got('lobby').at(-1)!.opts).toEqual({ mode: 'coop', bots: 11, diff: 0, open: true }); a.tx({ t: 'start' }); await b.until('start'); expect(b.got('start')[0].agents.filter(x => !x.bot)).toHaveLength(2); a.ws.close(); b.ws.close(); }, 15000);
  it('房间列表：能看到、能加入、能隐藏；关掉后仍可凭房间号进入', async () => {
    const a = new C(tok('a')), b = new C(tok('b')); await a.until('profile'); await b.until('profile'); a.tx({ t: 'create' }); await a.until('joined'); const code = a.got('joined')[0].code, list = async () => { b.log.length = 0; b.tx({ t: 'rooms' }); await b.until('rooms'); return b.got('rooms')[0]; };
    let r = await list(); expect(r.list.find(x => x.code === code)).toMatchObject({ n: 1, max: 6, mode: 'coop', playing: false }); expect(r.online).toBeGreaterThanOrEqual(2); expect(r.open).toBe(false); expect(r.lan).toEqual([]);
    a.tx({ t: 'opts', o: { mode: 'duo', bots: 3, diff: 0, open: false } }); await wait(60); r = await list(); expect(r.list.some(x => x.code === code)).toBe(false); b.tx({ t: 'join', code }); await b.until('joined');
    a.tx({ t: 'opts', o: { mode: 'duo', bots: 3, diff: 0, open: true } }); await wait(60); const c = new C(tok('c')); await c.until('profile'); c.tx({ t: 'join', code }); await c.until('lobby'); expect(c.got('lobby').at(-1)!.members.map(m => m.side)).toEqual([0, 0, 1]);
    b.tx({ t: 'side', n: 1 }); await wait(60); expect(c.got('lobby').at(-1)!.members.map(m => m.side)).toEqual([0, 1, 1]); a.tx({ t: 'side', n: 1 }); a.tx({ t: 'side', n: 9 }); a.tx({ t: 'side', n: 0.5 }); await wait(60); expect(c.got('lobby').at(-1)!.members.map(m => m.side)).toEqual([0, 1, 1]); // 满员或非法的队伍进不去
    a.tx({ t: 'start' }); await c.until('start'); const s = c.got('start')[0], team = (n: number) => s.agents.filter(x => x.team === n), me = s.agents.find(x => x.id === s.id)!; expect(team(me.team).filter(x => !x.bot)).toHaveLength(2); const lone = s.agents.find(x => !x.bot && x.team !== me.team)!; expect(team(lone.team).map(x => x.bot).sort()).toEqual([false, true]); // 落单的补一名 AI 队友
    for (const x of [a, b, c]) x.ws.close(); await wait(50);
  });
  it('局域网地址：只给真实内网地址，公网访客看不到', () => {
    const at = (address: string) => ({ address: () => ({ address, port: 8080, family: 'IPv4' }) }) as unknown as Server, ip = (address: string, internal = false) => ({ address, family: 'IPv4', internal }) as never, nets = { 'vEthernet (WSL)': [ip('172.20.0.1')], WLAN: [ip('192.168.31.5')], VPN: [ip('198.18.0.1')], 蓝牙: [ip('169.254.1.2')], lo: [ip('127.0.0.1', true)] };
    expect(lanUrls(at('0.0.0.0'), nets)).toEqual(['http://192.168.31.5:8080', 'http://172.20.0.1:8080']); expect(lanUrls(at('127.0.0.1'), nets)).toEqual([]);
    expect(lanUrls(at('0.0.0.0'), { 以太网: [ip('59.66.1.2')], VPN: [ip('198.18.0.1')], 蓝牙: [ip('169.254.1.2')] })).toEqual(['http://59.66.1.2:8080']); // 校园网
    const req = (remoteAddress: string, headers = {}) => ({ socket: { remoteAddress }, headers }) as never; expect(isLocal(req('::ffff:192.168.31.9'))).toBe(true); expect(isLocal(req('127.0.0.1'))).toBe(true); expect(isLocal(req('8.8.8.8'))).toBe(false); expect(isLocal(req('127.0.0.1', { 'x-forwarded-for': '8.8.8.8' }))).toBe(false);
  });
  it('启动前认得出端口上是谁：没人、别的程序、旧版或新版的游戏窗口', async () => {
    const on = async (f: Parameters<typeof createServer>[1]) => { const h = createServer(f as never); await new Promise<void>(r => h.listen(0, '127.0.0.1', r)); const p = (h.address() as AddressInfo).port, x = await holder(p); h.closeAllConnections(); await new Promise(r => h.close(r)); return [x, await holder(p)]; };
    expect(await on((_, r) => { r.end('hi'); })).toEqual([{ k: 'other' }, { k: 'free' }]); expect((await on((_, r) => { r.end('ok'); }))[0]).toEqual({ k: 'game', version: '', lan: false }); expect((await on((_, r) => { r.writeHead(200, { [TAG]: '3.2.1 lan' }).end('ok'); }))[0]).toEqual({ k: 'game', version: '3.2.1', lan: true });
  });
  it('起名：去掉看不见的字符、不切坏表情；同房间重名会加序号，改名立刻通知大家', async () => {
    expect(cleanName('  小\u200b明\n ')).toBe('小明'); expect(cleanName('\u3164\u3164')).toBe(NO_NAME); expect(cleanName('一二三四五六七八九十甲🐙乙')).toBe('一二三四五六七八九十甲🐙');
    const a = new C(tok('d')), b = new C(tok('e')); await a.until('profile'); await b.until('profile'); a.tx({ t: 'create' }); await a.until('joined'); b.tx({ t: 'join', code: a.got('joined')[0].code }); await b.until('lobby'); const names = () => a.got('lobby').at(-1)!.members.map(m => m.name); await wait(50); expect(names()).toEqual([NO_NAME, `${NO_NAME} 2`]);
    b.tx({ t: 'op', op: { k: 'name', name: '渡鸦' } }); await wait(60); expect(names()).toEqual([NO_NAME, '渡鸦']); a.tx({ t: 'opts', o: { mode: 'ffa', bots: 9, diff: 0, open: true } }); a.tx({ t: 'start' }); await a.until('start'); const all = a.got('start')[0].agents.map(x => x.name); expect(all).toContain('渡鸦'); expect(new Set(all).size).toBe(all.length); a.ws.close(); b.ws.close(); await wait(50);
  });
  it('快速匹配把两人放进同一房间', async () => { const a = new C(tok('4')), b = new C(tok('5')); await a.until('profile'); await b.until('profile'); a.tx({ t: 'quick' }); await a.until('joined'); b.tx({ t: 'quick' }); await b.until('joined'); expect(a.got('joined')[0].code).toBe(b.got('joined')[0].code); expect(b.got('lobby').at(-1)!.auto).toBeGreaterThan(0); a.ws.close(); b.ws.close(); });
  it('同一账号在别处登录会踢掉旧窗口；刷屏断开；伪造令牌无效', async () => { const a = new C(tok('6')); await a.until('profile'); const b = new C(tok('6')); await b.until('profile'); await wait(50); expect(a.code).toBe(4001); for (let i = 0; i < 700; i++) b.tx({ t: 'ping', c: i }); await wait(200); expect(b.code).toBe(1008); const c = new C('../../etc'); await wait(150); expect(c.got('profile')).toHaveLength(0); c.ws.close(); });
});
