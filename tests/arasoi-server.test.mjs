// 部屋サーバーのローカル統合テスト。本番と同じ workerd を wrangler の createTestHarness で起動し、実際の WebSocket でつなぐ。
// 準備: npm ci --prefix arasoi-server
import test, { after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { CARDS, isKind } from '../arasoi/engine.js';
import { makeCpu } from '../arasoi/cpu.js';

const { createTestHarness } = createRequire(new URL('../arasoi-server/package.json', import.meta.url))('wrangler');
const ORIGIN = 'https://yzrswork.github.io';
const FAST = { CPU_MIN_MS: 5, CPU_MAX_MS: 15, RATE_COUNT: 100000 };
const cpu = makeCpu(Math.random);
const servers = [];
after(() => Promise.all(servers.map(s => s.close())));

async function boot(vars = {}) {
  const harness = createTestHarness({
    workers: [{ configPath: new URL('../arasoi-server/wrangler.jsonc', import.meta.url), vars: { ...FAST, ...vars } }],
  });
  servers.push(harness);
  const { url } = await harness.listen();
  const post = async (path, body, headers = {}) => {
    const res = await fetch(new URL(path, url), {
      method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: res.status, headers: res.headers, body: await res.json() };
  };
  const worker = harness.getWorker();
  return {
    url, post, worker,
    async room(names, config) {
      const host = (await post('/rooms', { name: names[0] })).body;
      const players = [host];
      for (const name of names.slice(1)) players.push((await post(`/rooms/${host.code}/join`, { name })).body);
      const clients = [];
      for (const p of players) clients.push(await connect(url, host.code, p.token));
      if (config) {
        clients[0].send({ type: 'config', ...config });
        await clients[0].until(m => m.room.total === config.total && m.room.appeal === config.appeal);
        clients[0].send({ type: 'start' });
        for (const c of clients) await c.until(m => m.view);
      }
      return { code: host.code, players, clients };
    },
    // DO に保存されている中身（秘密を含む）をそのまま読む
    async stored(code) {
      const storage = await worker.getDurableObjectStorage('Room', { name: code });
      const tables = await storage.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'room'");
      return tables.length ? JSON.parse((await storage.exec('SELECT data FROM room'))[0].data) : null;
    },
  };
}

class Client {
  constructor(url, code, origin = ORIGIN) {
    this.messages = [];
    this.state = null;
    this.waiters = new Set();
    this.ws = new WebSocket(`${url.href.replace(/^http/, 'ws')}rooms/${code}/ws`, { headers: { Origin: origin } });
    this.opened = new Promise((resolve, reject) => { this.ws.onopen = resolve; this.ws.onerror = reject; });
    this.closed = new Promise(resolve => { this.ws.onclose = resolve; });
    this.ws.onmessage = ({ data }) => {
      const msg = JSON.parse(data);
      this.messages.push(msg);
      if (msg.type !== 'error') this.state = msg;
      for (const check of [...this.waiters]) check(msg);
      this.onState?.(msg);
    };
  }
  raw(data) { this.ws.send(data); }
  send(msg) { this.raw(JSON.stringify({ v: 1, ...msg })); }
  next(match, label = match) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiters.delete(check); reject(new Error(`届かない: ${label}`)); }, 10_000);
      const check = msg => {
        if (!match(msg)) return;
        clearTimeout(timer); this.waiters.delete(check); resolve(msg);
      };
      this.waiters.add(check);
    });
  }
  // 今の状態で満たしていればそれを、まだなら届くまで待つ
  until(match) {
    return this.state && match(this.state) ? Promise.resolve(this.state) : this.next(m => m.type !== 'error' && match(m), match);
  }
  async error(msg) {
    const reply = this.next(m => m.type === 'error');
    this.send(msg);
    return (await reply).error;
  }
  act(action, decisionId = this.state.pending.decisionId) {
    const msg = { type: 'action', decisionId, actionId: crypto.randomUUID(), action };
    this.send(msg);
    return msg;
  }
  answer() { return cpu.decide(this.state.view, this.state.pending.request); }
  // 自分の判断が来るたびに、CPU と同じ考え方で打ち続ける
  auto() {
    let answered = 0; // 在席の変化などで同じ判断待ちがもう一度届いても、回答は1回だけ
    const play = () => {
      if (!this.state.pending || this.state.pending.decisionId === answered) return;
      answered = this.state.pending.decisionId;
      this.act(this.answer());
    };
    this.onState = msg => { if (msg.type !== 'error') play(); };
    play();
  }
  manual() { this.onState = null; }
  async drop() { this.ws.close(); await this.closed; }
}

async function connect(url, code, token) {
  const c = new Client(url, code);
  await c.opened;
  const first = c.next(m => m.type === 'snapshot');
  c.send({ type: 'auth', token });
  await first;
  return c;
}

const over = m => m.room.phase === 'over';

// 座席1が守備を選ぶ場面まで進める。運で終局したら別の部屋でやり直す
async function reachDefend(server) {
  for (let i = 0; i < 30; i++) {
    const game = await server.room(['攻める人', '守る人'], { total: 2, appeal: true });
    const [a, b] = game.clients;
    for (;;) {
      const s = await Promise.any([a, b].map(c => c.until(m => m.pending || over(m))));
      if (over(s)) break;
      const c = game.clients[s.you];
      const { request } = s.pending;
      if (c === b && request.type === 'defend') return { ...game, a, b };
      const weapon = s.view.hand.find(x => isKind(x, 'attack'));
      const seq = s.seq;
      c.act(request.type === 'defend' ? [] : c === b ? { action: 'gold' }
        : weapon ? { action: 'strike', card: weapon.id, target: 1 } : request.can.attack ? { action: 'attack' } : { action: 'gold' });
      await Promise.all([a, b].map(x => x.until(m => m.seq > seq)));
    }
    await Promise.all([a.drop(), b.drop()]);
  }
  assert.fail('守備の場面が来ない');
}

const main = await boot();

test('人間2接続＋CPU埋めで、休止をはさんでも1対局が最後まで進む', async () => {
  const { code, clients } = await main.room(['アリス', 'ボブ'], { total: 4, appeal: true });
  const [a, b] = clients;
  assert.deepEqual(a.state.room.seats.map(s => [s.name, s.cpu, s.connected]),
    [['アリス', false, true], ['ボブ', false, true], ['ヒガシ国', true, true], ['ニシ国', true, true]]);
  a.auto();
  // 全員が本人の操作待ちで止まった所で DO をメモリから追い出し、接続を保ったまま続きが進むか
  await b.until(m => m.pending || over(m));
  await main.worker.evictDurableObject('Room', { name: code, webSockets: 'hibernate' });
  b.auto();
  const [endA, endB] = await Promise.all(clients.map(c => c.until(over)));
  assert.equal(endA.seq, endB.seq);
  assert.equal(endA.events.at(-1).type, 'end');
  assert.deepEqual(endA.events.at(-1), endB.events.at(-1));
  assert.equal(endA.view.over, true);
  assert.equal(endA.waiting, null);
  assert.ok(clients.every(c => c.messages.every(m => m.type !== 'error')));
  // 通し番号は1つも飛ばず、前後もしない
  for (const c of clients) c.messages.slice(1).forEach((m, i) => assert.equal(m.seq, c.messages[i].seq + 1));
});

test('先手はランダムで、CPU 席も先手になる', async () => {
  const firsts = new Set();
  for (let i = 0; i < 40 && firsts.size < 2; i++) {
    const { clients: [a] } = await main.room(['ひとり'], { total: 2, appeal: false });
    firsts.add(a.messages.flatMap(m => m.events ?? []).find(e => e.type === 'start').first);
    await a.drop();
  }
  assert.deepEqual([...firsts].sort(), [0, 1]);
});

test('守備待ち中に切断し、再接続して続きが打てる', async () => {
  const { code, players, a, b } = await reachDefend(main);
  const before = b.state;
  await b.drop();
  const gone = await a.until(m => !m.room.seats[1].connected);
  assert.deepEqual(gone.waiting, { seat: 1, by: 'human', deadline: before.pending.deadline }, '切断しても期限は延びない');

  const back = await connect(main.url, code, players[1].token);
  const snap = back.messages[0];
  assert.equal(snap.type, 'snapshot');
  assert.deepEqual(snap.view, before.view);
  assert.deepEqual(snap.pending, before.pending);
  assert.ok(snap.seq > before.seq);
  assert.equal(snap.log.at(-1).type, 'attack');
  await a.until(m => m.room.seats[1].connected);

  const shields = snap.view.hand.filter(c => isKind(c, 'defense')).map(c => c.id);
  const { actionId } = back.act(shields);
  const done = await back.until(m => m.seq > snap.seq);
  assert.equal(done.ack, actionId);
  assert.equal(done.events[0].type, 'defend');
  assert.equal(done.events[0].cards.length, shields.length);
  assert.equal((await a.until(m => m.seq === done.seq)).ack, undefined);
});

test('切断したまま期限が切れると CPU が代打し、復帰後は次の判断から本人が打てる', async () => {
  // GRACE を長くして、時間切れだけで代打が起きることを見る
  const server = await boot({ TURN_MS: 60_000, REACT_MS: 400, CPU_MIN_MS: 300, CPU_MAX_MS: 300 });
  const { code, players, a, b } = await reachDefend(server);
  const { decisionId, deadline } = b.state.pending;
  await b.drop();
  const deputy = await a.until(m => m.waiting?.by === 'cpu');
  assert.ok(deputy.now >= deadline);
  assert.equal(deputy.waiting.seat, 1);

  // 代打が始まってから戻っても、その判断は CPU のまま
  const back = await connect(server.url, code, players[1].token);
  assert.equal(back.state.pending, null);
  assert.equal(await back.error({ type: 'action', decisionId, actionId: 'too-late-1', action: [] }), 'expired');
  const played = await back.until(m => m.events?.some(e => e.type === 'defend'));
  assert.equal(played.ack, undefined);
  a.auto();
  const mine = await back.until(m => m.pending || over(m));
  if (over(mine)) return; // 代打の結果で終局した
  assert.ok(mine.pending.decisionId > decisionId);
  back.act(back.answer());
  assert.ok((await back.until(m => m.seq > mine.seq)).ack);
});

test('切断から一定時間たつと、期限の前でも代打し、戻るまで続ける', async () => {
  const server = await boot({ GRACE_MS: 300 });
  const { code, players, clients: [a, b] } = await server.room(['アリス', 'ボブ'], { total: 2, appeal: true });
  const start = Date.now();
  await b.drop();
  a.auto();
  const deputy = await a.until(m => m.waiting?.by === 'cpu' || over(m));
  assert.ok(Date.now() - start < 10_000, '番の期限 90 秒は待たない');
  assert.equal(deputy.waiting.seat, 1);
  assert.ok(deputy.now >= start + 300);
  // 代打は一度きりでなく続く
  const at = a.messages.length;
  await a.until(m => over(m) || a.messages.slice(at).filter(x => x.waiting?.seat === 1).length >= 2);
  assert.ok(a.messages.slice(at).every(m => m.waiting?.seat !== 1 || m.waiting.by === 'cpu'));
  a.manual();
  const back = await connect(server.url, code, players[1].token);
  a.auto();
  const mine = await back.until(m => m.pending || over(m));
  if (!over(mine)) {
    back.act(back.answer());
    assert.ok((await back.until(m => m.seq > mine.seq)).ack);
  }
});

test('DO の再起動で全員の接続が落ちても、つなぎ直せば続きから最後まで打てる', async () => {
  const { code, players, clients } = await main.room(['アリス', 'ボブ'], { total: 2, appeal: true });
  const before = await main.stored(code);
  await main.worker.evictDurableObject('Room', { name: code, webSockets: 'close' });
  await Promise.all(clients.map(c => c.closed));
  const back = await Promise.all(players.map(p => connect(main.url, code, p.token)));
  assert.deepEqual((await main.stored(code)).game, before.game);
  for (const c of back) c.auto();
  await Promise.all(back.map(c => c.until(over)));
});

test('接続したままの時間切れは、その判断だけ CPU が打つ', async () => {
  const server = await boot({ TURN_MS: 300, REACT_MS: 300 });
  const { clients: [a, b] } = await server.room(['アリス', 'ボブ'], { total: 2, appeal: true });
  const c = [a, b][a.state.waiting.seat];
  const { decisionId } = c.state.pending;
  await c.until(m => m.waiting?.by === 'cpu');
  await c.until(m => m.waiting?.by === 'human' || over(m));
  const mine = await c.until(m => m.pending || over(m));
  assert.ok(over(mine) || mine.pending.decisionId > decisionId);
});

test('二重送信、古い判断番号、他人の座席、選べない回答を弾き、状態は進まない', async () => {
  const { code, clients } = await main.room(['アリス', 'ボブ'], { total: 2, appeal: true });
  const turn = clients[0].state.waiting.seat;
  const me = clients[turn], other = clients[1 - turn];
  const { decisionId } = me.state.pending;
  const base = { type: 'action', decisionId, actionId: 'action-0001', action: { action: 'gold' } };
  const before = await main.stored(code);

  assert.equal(await other.error(base), 'not_your_decision');
  assert.equal(await other.error({ ...base, seat: turn }), 'wrong_seat');
  assert.equal(await me.error({ ...base, decisionId: decisionId + 1 }), 'stale_decision');
  assert.equal(await me.error({ ...base, decisionId: String(decisionId) }), 'stale_decision');
  assert.equal(await me.error({ ...base, actionId: 'x' }), 'bad_action_id');
  assert.equal(await me.error({ ...base, action: { action: 'strike', card: 0, target: 1 - turn } }), 'invalid_answer');
  assert.equal(await me.error({ ...base, action: { action: 'defense', pay: other.state.view.hand[0].id } }), 'invalid_answer');
  assert.equal(await me.error({ type: 'constructor' }), 'unknown_type');
  assert.deepEqual(await main.stored(code), before);

  me.send(base); // 同じものを続けて2回
  assert.equal(await me.error(base), 'duplicate_action');
  assert.equal(await me.error({ ...base, actionId: 'action-0002' }), 'stale_decision');
  await sleep(50);
  assert.equal(me.messages.filter(m => m.ack === base.actionId).length, 1);
  assert.equal((await main.stored(code)).game.decisionId, decisionId + 1);
});

// 受信した1通から、本人が見てよい情報を取り除く。残りに札の種類や ID があれば漏れ
const PRIVATE_KEYS = { draw: ['seat'], pay: ['seat'], donate: ['from', 'to'], transfer: ['from', 'to'] };
const PUBLIC_CARDS = { attack: ['card'], event: ['card'], defend: ['cards'] };
const CARD_NAMES = new RegExp(`"(${Object.keys(CARDS).join('|')})"`);
function redact(msg, seen) {
  const rest = structuredClone(msg), me = msg.you;
  if (rest.view) delete rest.view.hand;
  if (rest.pending) {
    assert.equal(msg.waiting.seat, me, '他人の判断待ちが届いた');
    const own = new Set(msg.view.hand.map(c => c.id));
    assert.ok((rest.pending.request.allowed ?? []).every(id => own.has(id)));
    delete rest.pending;
  }
  const strip = (e, viewer) => {
    if (e.type in PRIVATE_KEYS) {
      const party = PRIVATE_KEYS[e.type].some(k => e[k] === viewer);
      seen.add(`${e.type}:${party ? 'party' : 'third'}`);
      if (party) for (const k of ['card', 'cards', 'deck']) delete e[k];
      assert.deepEqual(Object.keys(e).sort(), [...PRIVATE_KEYS[e.type], 'type', 'count', ...(e.type === 'transfer' ? ['reason'] : [])].sort());
    }
    for (const k of PUBLIC_CARDS[e.type] ?? []) delete e[k];
    if (e.type === 'end') for (const p of e.result.table) delete p.gold;
  };
  if (rest.last) { assert.equal(rest.last.type, 'end'); strip(rest.last, null); } // 前の対局の、全員に公開した結果
  for (const e of rest.events ?? []) strip(e, me);
  for (const e of rest.log ?? []) strip(e, null); // ログには本人の分も公開情報しか入らない
  return rest;
}

test('受信メッセージ全量に、他人の手札の種類・ID・乱数・トークンが混ざっていない', async () => {
  const seen = new Set();
  const wanted = ['draw', 'pay', 'donate', 'transfer'].flatMap(t => [`${t}:party`, `${t}:third`]);
  let checked = 0;
  for (let i = 0; i < 40 && (i < 5 || wanted.some(w => !seen.has(w))); i++) {
    const { code, players, clients } = await main.room(['A', 'B', 'C', 'D'], { total: 4, appeal: true });
    const everyone = [...clients];
    for (const c of clients) c.auto();
    await clients[0].until(m => m.view.turn >= 6 || over(m));
    await clients[3].drop(); // 途中の復帰で届くスナップショットも調べる
    const back = await connect(main.url, code, players[3].token);
    everyone.push(back);
    back.auto();
    await Promise.all([...clients.slice(0, 3), back].map(c => c.until(over)));

    const secrets = players.flatMap(p => [p.token, createHash('sha256').update(p.token).digest('hex')]);
    const hands = new Map(); // 通し番号ごとの、各座席の手札
    for (const c of everyone) for (const msg of c.messages) {
      assert.notEqual(msg.type, 'error');
      const text = JSON.stringify(msg);
      assert.ok(secrets.every(s => !text.includes(s)));
      const rest = JSON.stringify(redact(msg, seen));
      assert.doesNotMatch(rest, CARD_NAMES);
      assert.doesNotMatch(rest, /"(id|card|cards|hand|allowed|rng|seed|discard|removed|helpers|hash|token|actionIds)":(?!\d+[,}])/);
      assert.doesNotMatch(rest, /"(id|rng|seed|hash|token)":/);
      checked++;
      if (!msg.view) continue;
      assert.equal(msg.view.seat, msg.you);
      assert.equal(msg.view.hand.length, msg.view.players[msg.you].cards);
      if (!hands.has(msg.seq)) hands.set(msg.seq, new Map());
      hands.get(msg.seq).set(msg.you, msg.view.hand.map(x => x.id));
    }
    for (const bySeat of hands.values()) {
      const ids = [...bySeat.values()].flat();
      assert.equal(new Set(ids).size, ids.length, '同じ時点で、同じ札が2人の手札として届いた');
    }
  }
  assert.deepEqual(wanted.filter(w => !seen.has(w)), [], '調べたい場面がすべて出た');
  assert.ok(checked > 500);
});

// 結果を見て接続を閉じた人が、「もう一回」を押して入り直す（画面と同じ動き）
async function again(server, code, player) {
  const c = await connect(server.url, code, player.token);
  c.send({ type: 'again' });
  await c.until(m => m.room.phase !== 'over' && m.room.seats[m.you].back);
  return c;
}
async function playOut(clients) {
  for (const c of clients) c.auto();
  await Promise.all(clients.map(c => c.until(over)));
  await Promise.all(clients.map(c => c.drop()));
}

test('再戦: 同じ部屋で3局続けて遊べる。CPU の席は増えず、判断の番号は続き、他人の手札も混ざらない', async () => {
  const { code, players, clients } = await main.room(['アリス', 'ボブ'], { total: 3, appeal: true });
  await playOut(clients);
  const seeds = new Set([JSON.stringify((await main.stored(code)).game.rng.key ?? (await main.stored(code)).game.rng)]);
  let lastDecision = (await main.stored(code)).game.decisionId;
  for (let round = 2; round <= 3; round++) {
    // 2局目は座席1が、3局目は座席0が先に戻る。先に戻ったほうがホスト代わりになり、座席0が戻れば座席0に移る
    const order = round === 2 ? [1, 0] : [0, 1];
    const back = [];
    back[order[0]] = await again(main, code, players[order[0]]);
    const first = back[order[0]].state;
    assert.equal(first.room.phase, 'lobby');
    assert.equal(first.view, null);
    assert.equal(first.last, null, '自分で戻った人には結果を送らない');
    assert.equal(first.room.host, order[0]);
    assert.deepEqual(first.room.seats.map(s => [s.name, s.cpu, s.back]), [['アリス', false, order[0] === 0], ['ボブ', false, order[0] === 1]]);
    back[order[1]] = await again(main, code, players[order[1]]);
    await back[1].until(m => m.room.host === 0);
    assert.equal(await back[1].error({ type: 'start' }), 'host_only');
    back[0].send({ type: 'start' });
    await Promise.all(back.map(c => c.until(m => m.view)));
    assert.deepEqual(back[0].state.room.seats.map(s => s.cpu), [false, false, true]);
    await playOut(back);
    for (const c of back) {
      const ids = c.messages.map(m => m.pending?.decisionId).filter(Boolean);
      assert.ok(ids.every(id => id > lastDecision), '前の対局と同じ番号が出ない');
      for (const msg of c.messages) assert.doesNotMatch(JSON.stringify(redact(msg, new Set())), CARD_NAMES);
    }
    const { game } = await main.stored(code);
    lastDecision = game.decisionId;
    seeds.add(JSON.stringify(game.rng.key ?? game.rng));
  }
  assert.equal(seeds.size, 3, '種は毎回作り直す');
});

test('再戦: ホストが戻らなくても始められる。その番はすぐ CPU が打ち、途中から本人が戻れる', async () => {
  const { code, players, clients } = await main.room(['アリス', 'ボブ'], { total: 2, appeal: true });
  await playOut(clients);
  for (let i = 0; ; i++) { // 運ですぐ終わったら、もう一度再戦する
    assert.ok(i < 20);
    const b = await again(main, code, players[1]);
    assert.equal(b.state.room.host, 1);
    b.send({ type: 'start' });
    await b.until(m => m.view);
    const from = Date.now();
    if (b.state.pending) b.act(b.answer());
    await b.until(m => m.waiting?.seat === 0 || over(m));
    assert.ok(over(b.state) || b.state.waiting.by === 'cpu', '90秒は待たない');
    const a = await connect(main.url, code, players[0].token);
    if (!over(a.state)) {
      b.auto();
      const mine = await a.until(m => m.pending || over(m));
      if (!over(mine)) {
        assert.ok(Date.now() - from < 10_000);
        await playOut([a, b]);
        return;
      }
    }
    await b.until(over);
    await Promise.all([a.drop(), b.drop()]);
  }
});

test('再戦: いない間に終わってほかの人が先に戻っていても、結果を見てから戻れる', async () => {
  const { code, players, clients: [a, b] } = await main.room(['アリス', 'ボブ'], { total: 2, appeal: true });
  a.auto(); b.auto();
  await Promise.all([a, b].map(c => c.until(over)));
  const end = b.state.events.at(-1);
  await Promise.all([a.drop(), b.drop()]);
  const host = await again(main, code, players[0]);
  const late = await connect(main.url, code, players[1].token);
  assert.deepEqual(late.state.last, end);
  assert.equal(late.state.room.seats[1].back, false);
  assert.equal(host.state.last, null);
  late.send({ type: 'again' });
  await host.until(m => m.room.seats[1].back);
  assert.equal((await late.until(m => m.room.seats[1].back)).last, null);
  // ロビーから出ると、残った人が仕切る。出た人はまた戻れる
  host.send({ type: 'leave' });
  await late.until(m => m.room.host === 1 && !m.room.seats[0].back);
  assert.equal(host.state.last, null);
  host.send({ type: 'again' });
  await late.until(m => m.room.host === 0);
  await Promise.all([host.drop(), late.drop()]);
});

test('再戦: 前の対局の古い操作は通らない。対局中の「もう一回」と「出る」は状態を変えない', async () => {
  const { code, players, clients: [a] } = await main.room(['アリス'], { total: 2, appeal: true });
  const old = [];
  a.onState = () => { if (a.state.pending && !old.some(m => m.decisionId === a.state.pending.decisionId)) old.push(a.act(a.answer())); };
  a.onState();
  await a.until(over);
  await a.drop();
  const c = await again(main, code, players[0]);
  assert.equal(await c.error({ ...old[0], actionId: 'late-action-0' }), 'not_playing');
  c.send({ type: 'start' });
  await c.until(m => m.pending || over(m));
  if (over(c.state)) return;
  for (const [i, m] of old.entries()) assert.equal(await c.error({ ...m, actionId: `late-action-${i}` }), 'stale_decision');
  const { game } = await main.stored(code);
  assert.equal(await c.error({ type: 'leave' }), 'already_started');
  const { seq } = c.state;
  c.send({ type: 'again' });
  await c.until(m => m.seq > seq);
  assert.deepEqual((await main.stored(code)).game, game);
  await c.drop();
});

test('再戦: 部屋の期限を数え直し、部屋数の台帳にも伝える', async () => {
  const { code, players, clients } = await main.room(['アリス'], { total: 2, appeal: true });
  const registry = await main.worker.getDurableObjectStorage('Registry', { name: 'main' });
  const booked = async () => (await registry.exec('SELECT expires_at FROM rooms WHERE code = ?', code))[0].expires_at;
  await playOut(clients);
  const before = await booked();
  const c = await again(main, code, players[0]);
  assert.ok(Math.abs(c.state.room.expiresAt - c.state.now - 30 * 60_000) < 1000);
  for (let i = 0; i < 40 && await booked() === before; i++) await sleep(25);
  assert.equal(await booked(), (await main.stored(code)).expiresAt + 6 * 3_600_000);
  assert.ok(await booked() > before);
  await c.drop();
});

test('トークンは SHA-256 だけを保存する。合わないトークンは切断し、別の端末でつなぐと古い接続を閉じる', async () => {
  const { code, players, clients: [a] } = await main.room(['アリス', 'ボブ']);
  const saved = await main.stored(code);
  for (const [i, { token }] of players.entries()) {
    assert.ok(token.length >= 43);
    assert.equal(JSON.stringify(saved).includes(token), false);
    assert.equal(saved.seats[i].hash, createHash('sha256').update(token).digest('hex'));
  }
  assert.notEqual(players[0].token, players[1].token);

  for (const msg of [{ type: 'auth', token: 'wrong' }, { type: 'auth', token: saved.seats[0].hash }, { type: 'auth' }, { type: 'start' }]) {
    const c = new Client(main.url, code);
    await c.opened;
    c.send(msg);
    assert.equal((await c.closed).code, 4401);
    assert.deepEqual(c.messages, []);
  }
  const second = await connect(main.url, code, players[0].token);
  assert.equal((await a.closed).code, 4409);
  await sleep(50);
  assert.equal(second.state.room.seats[0].connected, true);
});

test('大きすぎる、多すぎる、形や版の違うメッセージは切断する', async () => {
  const server = await boot({ RATE_COUNT: 5 });
  const { code, players, clients: [a] } = await server.room(['アリス']);
  for (let i = 0; i < 4; i++) a.send({ type: 'unknown' });
  a.send({ type: 'unknown' });
  assert.equal((await a.closed).code, 4429);
  const frame = size => { const s = JSON.stringify({ v: 1, type: 'x', pad: '' }); return s.replace('""', `"${'あ'.repeat((size - s.length) / 3)}"`); };
  for (const [data, expected] of [[frame(4200), 1009], [new Uint8Array(3), 1003], ['{', 4400], ['null', 4400], ['{"v":2,"type":"action"}', 4406]]) {
    const c = await connect(server.url, code, players[0].token);
    c.raw(data);
    assert.equal((await c.closed).code, expected);
  }
  const c = await connect(server.url, code, players[0].token);
  assert.equal(await c.error({ type: 'x', pad: 'あ'.repeat(1300) }), 'unknown_type', '4KB 以内は通る');
  const pong = new Promise(resolve => { c.ws.onmessage = e => resolve(e.data); });
  c.raw('ping');
  assert.equal(await pong, 'pong');
});

test('ロビー: 設定と開始はホストだけ。人数・名前・満席を確かめる', async () => {
  const { code, clients: [host, guest] } = await main.room(['アリス', ' ボブ ']);
  assert.equal(guest.state.room.seats[1].name, 'ボブ');
  const config = { type: 'config', total: 3, appeal: false };
  assert.equal(await guest.error(config), 'host_only');
  assert.equal(await guest.error({ type: 'start' }), 'host_only');
  for (const bad of [{ total: 1 }, { total: 5 }, { total: '3' }, { appeal: 1 }]) assert.equal(await host.error({ ...config, ...bad }), 'bad_config');
  assert.equal(await host.error({ type: 'action', decisionId: 1, actionId: 'action-0001', action: {} }), 'not_playing');
  host.send(config);
  await guest.until(m => m.room.total === 3 && m.room.appeal === false);

  const join = name => main.post(`/rooms/${code}/join`, { name });
  for (const name of ['', '　', 'あ'.repeat(13), 'a\nb', 'a\u202eb', 5, undefined]) assert.equal((await join(name)).body.error, 'bad_name');
  const third = await main.post(`/rooms/${code.toLowerCase()}/join`, { name: '😀'.repeat(12) });
  assert.deepEqual([third.status, third.body.seat], [201, 2]);
  assert.deepEqual([(await join('D')).status, (await join('D')).body.error], [409, 'room_full']);
  assert.equal(await host.error({ ...config, total: 2 }), 'too_many_players');
  host.send({ type: 'start' });
  await guest.until(m => m.view);
  assert.equal((await main.stored(code)).game.appeal, false);
  assert.equal((await join('D')).body.error, 'already_started');
  assert.equal(await host.error(config), 'already_started');
});

// 一度も送信していない接続をサーバーから閉じると、切断の通知はすぐ届くが、ローカルの workerd は TCP を閉じるまで10秒待つ。
// 待つだけなので同時に走らせる。
describe('切断を待つもの', { concurrency: true }, () => {
  test('認証しない接続は期限で切る。その間は何も届かない', async () => {
    const server = await boot({ AUTH_MS: 300 });
    const { code } = await server.room(['アリス']);
    const c = new Client(server.url, code);
    await c.opened;
    const start = Date.now();
    assert.equal((await c.closed).code, 4408);
    assert.ok(Date.now() - start >= 250);
    assert.deepEqual(c.messages, []);
  });

  test('HTTP: Origin、経路、本文の大きさ、存在しない部屋', async () => {
    const body = { name: 'アリス' };
    for (const origin of ['https://evil.example', 'https://yzrswork.github.io.evil.example', 'http://yzrswork.github.io', 'http://localhost.evil.example', 'null']) {
      const res = await main.post('/rooms', body, { Origin: origin });
      assert.deepEqual([res.status, res.headers.get('access-control-allow-origin')], [403, null]);
      await assert.rejects(new Client(main.url, 'AAAAAAAA', origin).opened);
    }
    assert.equal((await fetch(new URL('/rooms', main.url), { method: 'POST', body: '{}' })).status, 403, 'Origin なし');
    for (const origin of [ORIGIN, 'http://localhost:8000']) {
      const res = await main.post('/rooms', body, { Origin: origin });
      assert.deepEqual([res.status, res.headers.get('access-control-allow-origin')], [201, origin]);
      assert.match(res.body.code, /^[A-HJ-NP-Z2-9]{8}$/);
    }
    const preflight = await fetch(new URL('/rooms', main.url), { method: 'OPTIONS', headers: { Origin: ORIGIN } });
    assert.deepEqual([preflight.status, preflight.headers.get('access-control-allow-methods')], [204, 'POST']);
    assert.equal((await main.post('/rooms', { name: 'x', pad: 'x'.repeat(5000) })).status, 413);
    assert.equal((await main.post('/rooms', '{')).status, 400);
    assert.equal((await main.post('/rooms', 'null')).body.error, 'bad_name');
    assert.equal((await main.post('/other', body)).status, 404);
    assert.equal((await main.post('/rooms/AAAAAAAA/join', body)).body.error, 'room_not_found');
    assert.equal((await main.post('/rooms/AAAAAAAA/ws', body)).status, 426);
    const c = new Client(main.url, 'AAAAAAAA');
    await c.opened;
    assert.equal((await c.closed).code, 4404);
  });

  test('部屋は期限で消え、上限の枠が空く。ロビーでも終局後でも、対局の途中でも', async () => {
    const server = await boot({ LOBBY_MS: 1000, MAX_ROOMS: 1 });
    const { code, players, clients: [a] } = await server.room(['アリス']);
    assert.deepEqual([(await server.post('/rooms', { name: 'B' })).status, (await server.post('/rooms', { name: 'B' })).body.error], [503, 'rooms_full']);
    assert.equal((await a.closed).code, 4410);
    await sleep(100);
    assert.equal(await server.stored(code), null);
    const late = new Client(server.url, code);
    await late.opened;
    assert.equal((await late.closed).code, 4404);
    assert.equal((await server.post(`/rooms/${code}/join`, { name: 'B' })).status, 404);
    assert.equal(players.length, 1);
    assert.equal((await server.post('/rooms', { name: 'B' })).status, 201);

    for (const [vars, finish] of [[{ AFTER_MS: 500 }, true], [{ GAME_MS: 500 }, false]]) {
      const s = await boot({ MAX_ROOMS: 1, ...vars });
      const game = await s.room(['アリス'], { total: 2, appeal: true });
      const [c] = game.clients;
      if (finish) {
        c.auto();
        const end = await c.until(over);
        assert.ok(end.room.expiresAt <= end.now + 500);
      }
      assert.equal((await c.closed).code, 4410);
      await sleep(100);
      assert.equal(await s.stored(game.code), null);
      assert.equal((await s.post('/rooms', { name: 'B' })).status, 201);
    }
  });

  test('保存形式の版が違う部屋は使わせず、次の Alarm で消す', async () => {
    const server = await boot({ LOBBY_MS: 1000, MAX_ROOMS: 1 });
    const { code, players, clients: [a] } = await server.room(['アリス']);
    const storage = await server.worker.getDurableObjectStorage('Room', { name: code });
    await storage.exec("UPDATE room SET data = json_set(data, '$.version', 0)");
    assert.equal((await server.post(`/rooms/${code}/join`, { name: 'B' })).status, 404);
    const c = new Client(server.url, code);
    await c.opened;
    assert.equal((await c.closed).code, 4404);
    assert.equal((await a.closed).code, 4410);
    await sleep(100);
    assert.equal(await server.stored(code), null);
    assert.equal(players.length, 1);
    assert.equal((await server.post('/rooms', { name: 'B' })).status, 201);
  });
});
