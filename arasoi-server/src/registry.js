// 部屋数の上限を守るための台帳。全体で1つの DO。部屋コードと、部屋が必ず消えている時刻だけを持つ。
import { DurableObject } from 'cloudflare:workers';
import { readLimits } from './config.js';

export class Registry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.maxRooms = readLimits(env).MAX_ROOMS;
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)');
  }

  // 使えないときだけエラー名を返す
  reserve(code, expiresAt) {
    const { sql } = this.ctx.storage;
    // 部屋からの返却が届かなかった分も、ここで枠が空く
    sql.exec('DELETE FROM rooms WHERE expires_at <= ?', Date.now());
    if (sql.exec('SELECT COUNT(*) AS n FROM rooms').one().n >= this.maxRooms) return 'rooms_full';
    if (sql.exec('SELECT 1 FROM rooms WHERE code = ?', code).toArray().length) return 'code_taken';
    sql.exec('INSERT INTO rooms (code, expires_at) VALUES (?, ?)', code, expiresAt);
    return null;
  }

  // 再戦で部屋の寿命が延びたとき。延ばさないと、使用中の部屋が数から漏れる
  extend(code, expiresAt) {
    this.ctx.storage.sql.exec('UPDATE rooms SET expires_at = ? WHERE code = ?', expiresAt, code);
  }

  release(code) {
    this.ctx.storage.sql.exec('DELETE FROM rooms WHERE code = ?', code);
  }
}
