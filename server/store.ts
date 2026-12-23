import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { newProfile, refund, sanitize, type Profile } from '../src/sim/profile';

/** 玩家存档。令牌只以哈希形式落盘，数据库泄露也无法冒充玩家登录 */
export class Store {
  private db: DatabaseSync; private live = new Map<string, Profile>();
  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL)');
  }
  static key(token: string) { return createHash('sha256').update(token).digest('hex'); }
  /** 同一玩家始终拿到同一个内存对象；新玩家在首次保存时才写入 */
  load(key: string): Profile {
    const hit = this.live.get(key); if (hit) return hit;
    const row = this.db.prepare('SELECT data FROM profiles WHERE id = ?').get(key) as { data: string } | undefined; let p = newProfile();
    if (row) { try { p = sanitize(JSON.parse(row.data)); } catch { console.error('Corrupted save was reset:', key.slice(0, 8)); } }
    if (p.escrow) { refund(p); this.save(key, p); } // 上次进图后服务器没有正常结算，退还装备
    this.live.set(key, p); return p;
  }
  save(key: string, p: Profile) { this.db.prepare('INSERT INTO profiles (id, data, updated) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated = excluded.updated').run(key, JSON.stringify(p), Date.now()); }
  release(key: string) { this.live.delete(key); }
  close() { this.db.close(); }
}
