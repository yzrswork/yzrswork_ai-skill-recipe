// 部屋サーバーとの通信。DOM に触らないので、Node のテストからも同じものを動かせる。
// 通信の形は arasoi-server/README.md が正。
export const PROTOCOL_VERSION = 1;
export const NAME_LENGTH = 12;

const CODE = /^[A-HJ-NP-Z2-9]{8}$/;
// 入力された文字列（小文字、空白やハイフン入り、招待リンクそのもの）から部屋コードを取り出す。形が違えば null
export function cleanCode(text) {
  const code = String(text ?? '').replace(/^.*#room=/s, '').replace(/[\s-]/g, '').toUpperCase();
  return CODE.test(code) ? code : null;
}
export const codeFromHash = hash => hash.startsWith('#room=') ? cleanCode(hash) : null;
export const inviteUrl = ({ origin, pathname }, code) => `${origin}${pathname}#room=${code}`;

export function cleanName(text) {
  const name = String(text ?? '').normalize('NFC').trim();
  return name && [...name].length <= NAME_LENGTH ? name : null;
}

/* ---------- 部屋を作る・入る ---------- */
// 失敗したときは、message にサーバーのエラー名（届かなければ network）を入れて投げる
async function post(server, path, name, request) {
  let res, body;
  try {
    res = await request(new URL(path, server), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }), signal: AbortSignal.timeout(10_000),
    });
    body = await res.json();
  } catch { throw new Error('network'); }
  if (!res.ok) throw new Error(body?.error ?? 'network');
  if (body.v !== PROTOCOL_VERSION) throw new Error('protocol_version');
  return { code: body.code, token: body.token };
}
export const createRoom = (server, name, request = fetch) => post(server, '/rooms', name, request);
export const joinRoom = (server, code, name, request = fetch) => post(server, `/rooms/${code}/join`, name, request);

/* ---------- 復帰トークンの保存（部屋ごと） ---------- */
const ROOM_KEY = 'arasoi-room-';
const KEEP_MS = 6.5 * 3_600_000; // 部屋の寿命の上限（ロビー30分＋対局6時間）
export function tokenStore(storage = () => localStorage, now = Date.now) {
  const memory = new Map(); // 保存できない環境では、開いている間だけ覚えておく
  const attempt = run => { try { return run(storage()); } catch { return undefined; } };
  const read = key => attempt(s => JSON.parse(s.getItem(key)));
  const drop = code => { memory.delete(code); attempt(s => s.removeItem(ROOM_KEY + code)); };
  const alive = room => typeof room?.token === 'string' && now() - room.at < KEEP_MS;
  const store = {
    save(code, token) {
      const room = { token, at: now() };
      memory.set(code, room);
      attempt(s => s.setItem(ROOM_KEY + code, JSON.stringify(room)));
    },
    token(code) {
      const room = read(ROOM_KEY + code) ?? memory.get(code);
      return alive(room) ? room.token : null;
    },
    drop,
    // 最後に入った部屋のコード。期限が過ぎた分は、ここで捨てる
    latest() {
      const rooms = new Map(memory);
      const keys = attempt(s => Array.from({ length: s.length }, (_, i) => s.key(i))) ?? [];
      for (const key of keys) if (key?.startsWith(ROOM_KEY)) rooms.set(key.slice(ROOM_KEY.length), read(key));
      for (const [code, room] of rooms) if (!alive(room)) { rooms.delete(code); drop(code); }
      return [...rooms].sort((a, b) => b[1].at - a[1].at)[0]?.[0] ?? null;
    },
  };
  return store;
}

/* ---------- 部屋への接続。切れたら自分でつなぎ直す ---------- */
// つなぎ直しても直らない切断。ほかは通信の都合とみなして、つなぎ直す
const FINAL = { 4401: 'auth_failed', 4404: 'room_not_found', 4406: 'protocol_version', 4409: 'replaced', 4410: 'room_expired' };
// connect は、サーバーが「部屋がない」と閉じ終えるまで（手元の workerd では10秒）より長くする
const TIMING = { retry: 500, retryMax: 10_000, connect: 15_000, ping: 20_000, pong: 8_000, wake: 3_000 };

// onMessage(msg): snapshot と update。onError(error): 断られた送信。
// onStatus(status, reason): 'open' / 'retrying' / 'closed'（reason は FINAL の値）
export function openRoom({ server, code, token, onMessage, onStatus = () => {}, onError = () => {},
  connect = url => new WebSocket(url), timing = {} }) {
  const T = { ...TIMING, ...timing };
  const url = new URL(`/rooms/${code}/ws`, server);
  url.protocol = url.protocol.replace('http', 'ws');
  let ws = null, ready = false, done = false, failures = 0;
  let unacked = null; // 送ったが、通ったかどうかをまだ聞いていない操作
  let timer, pingTimer, pongTimer; // timer は、接続の時間切れか、次につなぐまでの待ち

  const clear = () => { for (const t of [timer, pingTimer, pongTimer]) clearTimeout(t); };
  // 死んだ接続の close は何十秒も届かないことがある。待たずに切り離す
  function detach() {
    clear();
    ready = false;
    if (!ws) return;
    const old = ws;
    ws = null;
    old.onopen = old.onmessage = old.onclose = null;
    old.onerror = () => {};
    try { old.close(); } catch { /* つながる前でもよい */ }
  }
  function retry() {
    detach();
    if (done) return;
    onStatus('retrying');
    const wait = Math.min(T.retryMax, T.retry * 2 ** failures++);
    timer = setTimeout(open, wait * (0.7 + Math.random() * 0.3)); // 全員が同時に戻らないようにずらす
  }
  function finish(reason) {
    done = true;
    detach();
    onStatus('closed', reason);
  }
  const transmit = msg => ws.send(JSON.stringify({ v: PROTOCOL_VERSION, ...msg }));
  function ping(limit = T.pong) {
    clearTimeout(pingTimer); clearTimeout(pongTimer);
    ws.send('ping');
    pongTimer = setTimeout(retry, limit);
  }
  // 何か届けば生きている。次の確認まで間をおく
  function heard() {
    clearTimeout(pingTimer); clearTimeout(pongTimer);
    pingTimer = setTimeout(ping, T.ping);
  }

  function receive(msg) {
    if (msg.type === 'error') {
      if (msg.actionId && msg.actionId === unacked?.actionId) unacked = null;
      return onError(msg.error);
    }
    if (msg.type === 'snapshot') {
      clearTimeout(timer);
      ready = true; failures = 0;
      onStatus('open');
      // 切れる直前に送った操作が届いていなければ、同じ番号で送り直す。届いていれば判断は先へ進んでいる
      if (unacked && msg.pending?.decisionId === unacked.decisionId) transmit(unacked);
      else unacked = null;
    } else if (msg.type !== 'update') return;
    else if (msg.pending?.decisionId !== unacked?.decisionId) unacked = null;
    onMessage(msg);
  }

  function open() {
    detach();
    try { ws = connect(url.href); } catch { return retry(); }
    timer = setTimeout(retry, T.connect);
    ws.onopen = () => transmit({ type: 'auth', token });
    ws.onmessage = ({ data }) => {
      heard();
      if (data !== 'pong') receive(JSON.parse(data));
    };
    ws.onclose = ({ code: closed }) => FINAL[closed] ? finish(FINAL[closed]) : retry();
    ws.onerror = () => {}; // 続けて close が来る
  }
  open();

  return {
    // 切れている間に決めた操作も覚えておき、つながったときに判断が続いていれば送る
    act(decisionId, action) {
      unacked = { type: 'action', decisionId, actionId: crypto.randomUUID(), action };
      if (ready) transmit(unacked);
    },
    sent: decisionId => unacked?.decisionId === decisionId,
    // ロビーの設定と開始。つながっていなければ送らない
    send(msg) { if (ready) transmit(msg); return ready; },
    // 画面に戻ってきたとき。待たずに、つなぎ直すか生きているかを確かめる
    wake() {
      if (done) return;
      if (ready) ping(T.wake);
      else if (!ws) { failures = 0; open(); }
    },
    close() { done = true; detach(); },
  };
}

/* ---------- 1通の update を、イベントごとの盤面に分ける ---------- */
// サーバーが送る盤面は、まとめて起きたことが全部済んだ後のもの。そのまま描くと、攻撃の演出中に結果が見えてしまう。
// 手札が動くまでは前の盤面を使い、手番と脱落はそのイベントが来てから切り替える。
const MOVES = ['draw', 'pay', 'event', 'donate', 'defend', 'transfer'];
export function viewsFor(before, after, events) {
  if (!before) return events.map(() => after);
  const settled = events.findLastIndex(e => MOVES.includes(e.type));
  let { turn, current, over } = before;
  const alive = before.players.map(p => p.alive);
  return events.map((e, i) => {
    if (e.type === 'turn' || e.type === 'end') ({ turn, current, over } = after);
    if (e.type === 'out') alive[e.seat] = false;
    const base = i < settled ? before : after;
    return { ...base, turn, current, over, players: base.players.map(p => ({ ...p, alive: alive[p.seat] })) };
  });
}
