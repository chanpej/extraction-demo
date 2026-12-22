import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { fingerprint, readHead, unpackBodies } from '../src/client/pack';

const file = readFileSync('public/assets/bodies.bin'), buf = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
it('角色造型的烘焙文件是最新的（改了造型要运行 npm run bodies）', () => { expect(readHead(buf).head.hash).toBe(fingerprint(['looks', 'sculpt', 'lod'].map(f => readFileSync(`src/client/${f}.ts`, 'utf8')))); });
it('每个角色有三级精度，逐级减少，颜色与权重正常', () => {
  const { shapes, bones } = unpackBodies(buf); for (const id of ['warden', 'rivet', 'binder', 'lantern', 'deep', 'brute', 'cult', 'lure', 'shog']) { const n = shapes[id].map(g => g.index!.count / 3); expect(n, id).toHaveLength(3); expect(n[1]).toBeLessThan(n[0] * 0.5); expect(n[2]).toBeLessThan(n[1] * 0.5); expect(n[0], id).toBeLessThan(33000); }
  const g = shapes.warden[1], c = g.attributes.color, w = g.attributes.skinWeight, s = g.attributes.skinIndex; for (let i = 0; i < c.count; i += 37) { expect(c.getX(i)).toBeLessThan(4); expect(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i)).toBeCloseTo(1, 1); expect(s.getX(i)).toBeLessThan(bones.length); }
});
