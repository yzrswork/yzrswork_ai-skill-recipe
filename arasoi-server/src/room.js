// 1部屋 = 1 DO。ロビー、対局、時間切れ、後片付けをここで扱う。
// 部屋の状態はメモリに持たず、イベントのたびに SQLite から読む。休止や再起動の後も同じ動きになる。
// 状態を変える処理は「検証 → stepGame → 保存 → 座席別配信」を await なしで行い、途中に別の処理を割り込ませない。
import { DurableObject } from 'cloudflare:workers';
import { createHash, randomBytes } from 'node:crypto';
import { createGame, eventFor, stepGame, viewFor } from '../../arasoi/engine.js';
import { makeCpu } from '../../arasoi/cpu.js';
import { LOG_SIZE, MAX_MESSAGE_BYTES, MAX_SOCKETS, NAME_LENGTH, PROTOCOL_VERSION, STATE_VERSION, readLimits } from './config.js';

const CPU_NAMES = ['ヒガシ国', 'ニシ国', 'ミナミ国'];
const ALARM_RETRY_MS = 30_000;
const KEPT_ACTION_IDS = 20;
const ACTION_ID = /^[\w-]{8,64}$/;
const UNSAFE_NAME = /[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u; // 制御文字と、表示の向きを変える文字

const hashOf = token => createHash('sha256').update(token).digest('hex');
const randomUint32 = () => crypto.getRandomValues(new Uint32Array(1))[0];
const random = () => randomUint32() / 4294967296;
const cpu = makeCpu(random); // 局の乱数列とは別
const fail = (status, error) => ({ status, body: { error } });

function cleanName(value) {
  if (typeof value !== 'string') return null;
  const name = value.normalize('NFC').trim();
  const length = [...name].length;
  return length >= 1 && length <= NAME_LENGTH && !UNSAFE_NAME.test(name) ? name : null;
}

// goneAt は接続が無くなった時刻。つながっている間は null
// away はロビーにいない理由。'result' は前の対局から戻っていない、'left' は自分で出た。いるときは付けない
function newSeat(name, now) {
  const token = randomBytes(32).toString('base64url');
  return { token, seat: { name, cpu: false, hash: hashOf(token), goneAt: now, actionIds: [] } };
}

// ロビーを仕切る人。いる人のうち、席の番号が一番小さい人（全員いなければ座席0）
const hostOf = seats => Math.max(0, seats.findIndex(s => !s.cpu && !s.away));

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.limits = readLimits(env);
    // クライアントの生存確認。DO を起こさずに返事をする
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // ---- 入口 Worker から呼ばれる ----

  async create(code, input) {
    const name = cleanName(input?.name);
    if (!name) return fail(400, 'bad_name');
    const { LOBBY_MS, GAME_MS } = this.limits;
    const error = await this.#registry().reserve(code, Date.now() + LOBBY_MS + GAME_MS);
    if (error) return fail(503, error);

    const now = Date.now();
    const { token, seat } = newSeat(name, now);
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS room (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL)');
    this.#commit({
      version: STATE_VERSION, code, phase: 'lobby', total: 4, appeal: true, seats: [seat],
      game: null, decision: null, log: [], seq: 0, expiresAt: now + LOBBY_MS,
    }, now);
    return { status: 201, body: { v: PROTOCOL_VERSION, code, seat: 0, token } };
  }

  async join(input) {
    const name = cleanName(input?.name);
    if (!name) return fail(400, 'bad_name');
    const room = this.#load();
    if (!room) return fail(404, 'room_not_found');
    if (room.phase !== 'lobby') return fail(409, 'already_started');
    if (room.seats.length >= room.total) return fail(409, 'room_full');
    const now = Date.now();
    const { token, seat } = newSeat(name, now);
    room.seats.push(seat);
    this.#commit(room, now);
    return { status: 201, body: { v: PROTOCOL_VERSION, code: room.code, seat: room.seats.length - 1, token } };
  }

  async fetch() {
    if (this.#sockets().length >= MAX_SOCKETS) return Response.json({ error: 'too_many_connections' }, { status: 429 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    const room = this.#load();
    if (room) {
      const now = Date.now();
      server.serializeAttachment({ seat: null, authBy: now + this.limits.AUTH_MS, rateFrom: now, rateCount: 0 });
      this.#schedule(room);
    } else {
      // ブラウザからは接続前の HTTP エラーを読めないので、つないでから閉じる理由を伝える
      server.close(4404, 'room_not_found');
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---- WebSocket ----

  async webSocketMessage(ws, data) {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (typeof data !== 'string') return this.#drop(ws, 1003, 'text_only');
    if (Buffer.byteLength(data) > MAX_MESSAGE_BYTES) return this.#drop(ws, 1009, 'too_large');
    const now = Date.now();
    const conn = ws.deserializeAttachment();
    if (now - conn.rateFrom >= this.limits.RATE_MS) Object.assign(conn, { rateFrom: now, rateCount: 0 });
    conn.rateCount++;
    ws.serializeAttachment(conn);
    if (conn.rateCount > this.limits.RATE_COUNT) return this.#drop(ws, 4429, 'rate_limited');

    let msg;
    try { msg = JSON.parse(data); } catch { /* 下の形の検査で弾く */ }
    if (typeof msg?.type !== 'string') return this.#drop(ws, 4400, 'bad_message');
    if (msg.v !== PROTOCOL_VERSION) return this.#drop(ws, 4406, 'protocol_version');
    const room = this.#load();
    if (!room) return this.#drop(ws, 4404, 'room_not_found');

    if (conn.seat === null) return this.#authenticate(ws, conn, room, msg, now);
    // 座席は接続に紐づくものだけを使い、メッセージの申告は信用しない
    const error = this.#handle(room, conn.seat, msg, now);
    if (error) {
      const { actionId, decisionId } = msg;
      ws.send(JSON.stringify({ v: PROTOCOL_VERSION, type: 'error', error, actionId, decisionId }));
    }
  }

  async webSocketClose(ws, code, reason) {
    if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) ws.close(code, reason);
    else ws.close();
    this.#left();
  }

  async webSocketError(ws) {
    if (ws.readyState === WebSocket.OPEN) ws.close(1011);
    this.#left();
  }

  #authenticate(ws, conn, room, msg, now) {
    const hash = msg.type === 'auth' && typeof msg.token === 'string' ? hashOf(msg.token) : null;
    const seat = room.seats.findIndex(s => !s.cpu && s.hash === hash);
    if (hash === null || seat < 0) return ws.close(4401, 'auth_failed');
    for (const other of this.#sockets()) {
      if (other.deserializeAttachment().seat === seat) other.close(4409, 'replaced');
    }
    ws.serializeAttachment({ ...conn, seat, authBy: null });
    this.#commit(room, now, { snapshotFor: ws });
  }

  // 受け付けないときだけエラー名を返す
  #handle(room, seat, msg, now) {
    switch (msg.type) {
      case 'action': return this.#act(room, seat, msg, now);
      case 'config': {
        if (room.phase !== 'lobby') return 'already_started';
        if (seat !== hostOf(room.seats)) return 'host_only';
        const { total, appeal } = msg;
        if (!Number.isInteger(total) || total < 2 || total > 4 || typeof appeal !== 'boolean') return 'bad_config';
        if (total < room.seats.length) return 'too_many_players';
        Object.assign(room, { total, appeal });
        return this.#commit(room, now);
      }
      case 'start': {
        if (room.phase !== 'lobby') return 'already_started';
        if (seat !== hostOf(room.seats)) return 'host_only';
        return this.#start(room, now);
      }
      case 'again': return this.#again(room, seat, now);
      case 'leave': {
        if (room.phase !== 'lobby') return 'already_started';
        room.seats[seat].away = 'left';
        return this.#commit(room, now);
      }
      default: return 'unknown_type';
    }
  }

  #act(room, seat, msg, now) {
    if (typeof msg.actionId !== 'string' || !ACTION_ID.test(msg.actionId)) return 'bad_action_id';
    if (msg.seat !== undefined && msg.seat !== seat) return 'wrong_seat';
    const { actionIds } = room.seats[seat];
    if (actionIds.includes(msg.actionId)) return 'duplicate_action';
    const pending = room.game?.pending;
    if (!pending) return 'not_playing';
    if (msg.decisionId !== pending.decisionId) return 'stale_decision';
    if (pending.seat !== seat) return 'not_your_decision';
    // Alarm が遅れていても、期限を過ぎたら受け付けない。CPU に渡った判断も本人には戻さない
    if (room.decision.cpuAt !== null || now >= room.decision.deadline) return 'expired';
    room.seats[seat].actionIds = [...actionIds, msg.actionId].slice(-KEPT_ACTION_IDS);
    return this.#step(room, now, { decisionId: pending.decisionId, seat, answer: msg.action }, { seat, actionId: msg.actionId });
  }

  // ---- 対局 ----

  // 同じメンバーでもう一回。最初に押した人が部屋をロビーに戻し、続く人はそこに加わる。
  // 席の番号は変えない（人は必ず CPU より前にいるので、CPU を外してもずれない）。
  // 押す前に次の対局が始まっていたら何もしない。つながった時点で、自分の席に戻っている
  #again(room, seat, now) {
    if (room.phase === 'over') {
      const { LOBBY_MS, GAME_MS } = this.limits;
      Object.assign(room, {
        phase: 'lobby', seats: room.seats.filter(s => !s.cpu), last: room.log.findLast(e => e.type === 'end'), log: [],
        lastDecisionId: room.game.decisionId, game: null, expiresAt: now + LOBBY_MS,
      });
      for (const s of room.seats) s.away = 'result';
      this.ctx.waitUntil(this.#registry().extend(room.code, room.expiresAt + GAME_MS));
    }
    if (room.phase === 'lobby') delete room.seats[seat].away;
    return this.#commit(room, now);
  }

  #start(room, now) {
    // ロビーにいない人の番は、待たずに CPU が打つ。戻ってきたら本人に返る
    for (const s of room.seats) if (s.away && s.goneAt !== null) s.goneAt = Math.min(s.goneAt, now - this.limits.GRACE_MS);
    for (let i = 0; room.seats.length < room.total; i++) {
      room.seats.push({ name: CPU_NAMES[i], cpu: true, hash: null, goneAt: null, actionIds: [] });
    }
    room.phase = 'playing';
    room.expiresAt = now + this.limits.GAME_MS;
    room.game = createGame({
      names: room.seats.map(s => s.name), first: randomUint32() % room.total, appeal: room.appeal, seed: randomBytes(32).toString('hex'),
    });
    // 判断の番号は前の対局から続ける。遅れて届いた前の対局の操作が、同じ番号の判断に当たらないようにする
    room.game.decisionId = room.lastDecisionId ?? 0;
    return this.#step(room, now);
  }

  // 本人の操作も CPU も代打も、必ずここを通る。stepGame が断ったら何も保存しない
  #step(room, now, action, ack) {
    const step = stepGame(room.game, action);
    if (step.error) return step.error;
    room.game = step.state;
    if (step.pending) {
      const { seat, request } = step.pending;
      room.decision = this.#isAway(room.seats[seat], now) ? { deadline: null, cpuAt: this.#cpuTime(now) }
        : { deadline: now + (request.type === 'turn' ? this.limits.TURN_MS : this.limits.REACT_MS), cpuAt: null };
    } else {
      room.phase = 'over';
      room.decision = null;
      room.expiresAt = Math.min(room.expiresAt, now + this.limits.AFTER_MS);
    }
    return this.#commit(room, now, { events: step.events, ack });
  }

  #isAway(seat, now) {
    return seat.cpu || (seat.goneAt !== null && now >= seat.goneAt + this.limits.GRACE_MS);
  }

  #cpuTime(now) {
    const { CPU_MIN_MS, CPU_MAX_MS } = this.limits;
    return now + CPU_MIN_MS + Math.floor(random() * (CPU_MAX_MS - CPU_MIN_MS + 1));
  }

  // ---- 期限（Alarm は1部屋に1本。次に来る期限のうち一番早いものに合わせる） ----

  async alarm() {
    try {
      await this.#tick(Date.now());
    } catch (error) {
      // 自動の再試行は6回で終わる。部屋が消えずに残らないよう、自分で掛け直す
      console.error('alarm failed', error);
      await this.ctx.storage.setAlarm(Date.now() + ALARM_RETRY_MS);
    }
  }

  async #tick(now) {
    const room = this.#load();
    if (!room || now >= room.expiresAt) return this.#destroy();
    for (const ws of this.#sockets()) {
      const { seat, authBy } = ws.deserializeAttachment();
      if (seat === null && now >= authBy) ws.close(4408, 'auth_timeout');
    }
    // DO の再起動で接続が切れたときは webSocketClose が来ないので、ここでも確かめる
    let changed = this.#updatePresence(room, now);
    const { decision, game } = room;
    if (decision && decision.cpuAt !== null && now >= decision.cpuAt) {
      const { seat, decisionId, request } = game.pending;
      const answer = cpu.decide(viewFor(game, seat), structuredClone(request));
      const error = this.#step(room, now, { seat, decisionId, answer });
      if (error) throw new Error(`CPU の判断が通らない: ${error}`);
      return;
    }
    if (decision && decision.cpuAt === null
      && (now >= decision.deadline || this.#isAway(room.seats[game.pending.seat], now))) {
      room.decision = { deadline: null, cpuAt: this.#cpuTime(now) };
      changed = true;
    }
    if (changed) this.#commit(room, now);
    else this.#schedule(room);
  }

  #schedule(room) {
    const times = [room.expiresAt];
    for (const ws of this.#sockets()) {
      const { seat, authBy } = ws.deserializeAttachment();
      if (seat === null) times.push(authBy);
    }
    if (room.decision) {
      const { deadline, cpuAt } = room.decision;
      const { goneAt } = room.seats[room.game.pending.seat];
      if (cpuAt !== null) times.push(cpuAt);
      else times.push(deadline, ...(goneAt === null ? [] : [goneAt + this.limits.GRACE_MS]));
    }
    this.ctx.storage.setAlarm(Math.min(...times));
  }

  async #destroy() {
    const code = this.#read()?.code;
    for (const ws of this.ctx.getWebSockets()) ws.close(4410, 'room_expired');
    await this.ctx.storage.deleteAll(); // Alarm も一緒に消える（compatibility_date 2026-02-24 以降）
    if (code) await this.#registry().release(code);
  }

  // ---- 保存と配信 ----

  #registry() {
    return this.env.REGISTRY.getByName('main');
  }

  #read() {
    const { sql } = this.ctx.storage;
    // 存在しない部屋への問い合わせで、空の DB を作って残さない
    if (!sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'room'").toArray().length) return null;
    const [row] = sql.exec('SELECT data FROM room WHERE id = 1').toArray();
    return row ? JSON.parse(row.data) : null;
  }

  // 保存形式の版が違う部屋は、無いものとして扱う（次の Alarm で消える）
  #load() {
    const room = this.#read();
    return room?.version === STATE_VERSION ? room : null;
  }

  // 保存してから配信する。書き込みが確定するまで、送信は実行環境（output gate）が止めておく
  #commit(room, now, { events = [], ack, snapshotFor } = {}) {
    this.#updatePresence(room, now);
    room.seq++;
    room.log = [...room.log, ...events.map(e => eventFor(e, null))].slice(-LOG_SIZE);
    this.ctx.storage.sql.exec('INSERT OR REPLACE INTO room (id, data) VALUES (1, ?)', JSON.stringify(room));
    this.#schedule(room);

    for (const ws of this.#sockets()) {
      const { seat } = ws.deserializeAttachment();
      if (seat === null) continue;
      const message = this.#stateFor(room, seat, now);
      if (ws === snapshotFor) Object.assign(message, { type: 'snapshot', log: room.log });
      else {
        Object.assign(message, { type: 'update', events: events.map(e => eventFor(e, seat)) });
        if (ack?.seat === seat) message.ack = ack.actionId;
      }
      ws.send(JSON.stringify(message));
    }
  }

  // その座席に見せてよいものだけを、1つずつ書き出す
  #stateFor({ code, phase, total, appeal, expiresAt, seats, seq, game, decision, last }, seat, now) {
    const pending = game?.pending;
    return {
      v: PROTOCOL_VERSION, type: null, seq, now, you: seat,
      room: {
        code, phase, total, appeal, expiresAt, host: hostOf(seats),
        seats: seats.map((s, i) => ({ seat: i, name: s.name, cpu: s.cpu, connected: s.cpu || s.goneAt === null, back: !s.away })),
      },
      // 終局のときにいなかった人が、ロビーに戻る前に結果を見られるようにする
      last: phase === 'lobby' && seats[seat].away === 'result' ? last : null,
      view: game && viewFor(game, seat),
      // 何を待っているか（守備か募集か）は書かない。判断の中身は本人にだけ送る
      waiting: decision && { seat: pending.seat, by: decision.cpuAt === null ? 'human' : 'cpu', deadline: decision.deadline },
      pending: pending?.seat === seat && decision.cpuAt === null
        ? { decisionId: pending.decisionId, request: pending.request, deadline: decision.deadline } : null,
    };
  }

  // ---- 接続 ----

  #sockets() {
    return this.ctx.getWebSockets().filter(ws => ws.readyState === WebSocket.OPEN);
  }

  // 実際に開いている接続から在席を決める。変わったら true
  #updatePresence(room, now) {
    const present = new Set(this.#sockets().map(ws => ws.deserializeAttachment().seat));
    let changed = false;
    for (const [i, seat] of room.seats.entries()) {
      if (seat.cpu || present.has(i) === (seat.goneAt === null)) continue;
      seat.goneAt = present.has(i) ? null : now;
      changed = true;
    }
    return changed;
  }

  #drop(ws, code, reason) {
    ws.close(code, reason);
    this.#left();
  }

  #left() {
    const room = this.#load();
    const now = Date.now();
    if (room && this.#updatePresence(room, now)) this.#commit(room, now);
  }
}
