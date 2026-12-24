// 通信部分（net.js）のテスト。後半は wrangler dev で本物の部屋サーバーを起動してつなぐ。
// 準備: npm ci --prefix arasoi-server   実行: node --test arasoi/net.test.mjs
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { SERVER_URL, serverFor } from './config.js';
import { cleanCode, cleanName, codeFromHash, createRoom, inviteUrl, joinRoom, openRoom, tokenStore, viewsFor } from './net.js';
import { createGame, eventFor, makeRng, stepGame, viewFor } from './engine.js';
import { makeCpu } from './cpu.js';

test('接続先: 公開ページでは ?server= を無視する', () => {
  const search = '?server=http://localhost:8787';
  assert.equal(serverFor({ hostname: 'yzrswork.github.io', search }), SERVER_URL);
  assert.equal(serverFor({ hostname: 'localhost', search }), 'http://localhost:8787');
  assert.equal(serverFor({ hostname: 'localhost', search: '' }), SERVER_URL);
});

test('部屋コード、招待リンク、名前の読み取り', () => {
  const page = { origin: 'https://yzrswork.github.io', pathname: '/arasoi/' };
  const url = inviteUrl(page, 'ABCD2345');
  assert.equal(url, 'https://yzrswork.github.io/arasoi/#room=ABCD2345');
  assert.equal(new URL(url).search, '', 'コードはサーバーへ送られない部分にだけ入る');
  assert.equal(codeFromHash(new URL(url).hash), 'ABCD2345');
  for (const text of [url, 'abcd2345', ' ABCD-2345\n', 'ABCD 2345']) assert.equal(cleanCode(text), 'ABCD2345');
  for (const text of ['', null, 'ABCD234', 'ABCD23456', 'ABCD234O', 'ABCD2341', '<img src>']) assert.equal(cleanCode(text), null);
  for (const hash of ['', '#', '#rules', '#room=', '#x=ABCD2345']) assert.equal(codeFromHash(hash), null);
  assert.equal(cleanName(' ボブ '), 'ボブ');
  assert.equal(cleanName('😀'.repeat(12)), '😀'.repeat(12));
  for (const name of ['', '　', 'あ'.repeat(13)]) assert.equal(cleanName(name), null);
});

test('復帰トークンは部屋ごとに保存し、古い分は捨てる。保存できなくても動く', () => {
  const data = new Map([['arasoi-settings', '{}'], ['arasoi-room-BROKEN22', '{']]);
  const storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k), key: i => [...data.keys()][i], get length() { return data.size; } };
  let now = 1000;
  const open = () => tokenStore(() => storage, () => now);
  open().save('AAAA2222', 'one'); now++;
  open().save('BBBB2222', 'two');
  assert.deepEqual([open().token('AAAA2222'), open().token('BBBB2222'), open().latest()], ['one', 'two', 'BBBB2222']);
  open().drop('BBBB2222');
  assert.deepEqual([open().token('BBBB2222'), open().latest()], [null, 'AAAA2222']);
  now += 7 * 3_600_000;
  assert.deepEqual([open().token('AAAA2222'), open().latest()], [null, null]);
  assert.deepEqual([...data.keys()], ['arasoi-settings'], '関係のない保存には触らない');

  const memory = tokenStore(() => { throw new Error('使えない'); });
  memory.save('AAAA2222', 'one');
  assert.deepEqual([memory.token('AAAA2222'), memory.latest()], ['one', 'AAAA2222']);
  memory.drop('AAAA2222');
  assert.equal(memory.token('AAAA2222'), null);
});

test('演出用の盤面: 結果を先に見せず、最後は必ずサーバーの盤面になる', () => {
  let attacks = 0, outs = 0;
  for (let seed = 0; seed < 150; seed++) {
    const cpu = makeCpu(makeRng(seed)), n = 2 + seed % 3;
    let step = stepGame(createGame({ names: ['A', 'B', 'C', 'D'].slice(0, n), seed }));
    while (step.pending) {
      const { state, pending: { seat, decisionId, request } } = step;
      const next = stepGame(state, { seat, decisionId, answer: cpu.decide(viewFor(state, seat), request) });
      for (let me = 0; me < n; me++) {
        const [a, b] = [viewFor(state, me), viewFor(next.state, me)];
        const events = next.events.map(e => eventFor(e, me));
        const views = viewsFor(a, b, events);
        assert.equal(views.length, events.length);
        if (['turn', 'end'].includes(events.at(-1).type)) assert.deepEqual(views.at(-1), b);
        const gone = new Set(a.players.filter(p => !p.alive).map(p => p.seat));
        for (const [i, e] of events.entries()) {
          if (e.type === 'out') { gone.add(e.seat); outs++; }
          assert.deepEqual(views[i].players.filter(p => !p.alive).map(p => p.seat), [...gone].sort());
          if (!['turn', 'end'].includes(e.type)) assert.deepEqual([views[i].turn, views[i].current, views[i].over], [a.turn, a.current, false]);
          if (e.type === 'attack' && events.some(x => x.type === 'transfer')) { attacks++; assert.deepEqual(views[i].hand, a.hand); }
        }
      }
      step = next;
    }
  }
  assert.ok(attacks > 50 && outs > 50);
});

test('返事のない接続は、閉じるのを待たずに捨ててつなぎ直す。切れていても、戻ったらすぐつなぐ', async () => {
  const sockets = [], statuses = [];
  const connect = () => { const ws = { sent: [], send(x) { this.sent.push(x); }, close() {} }; sockets.push(ws); return ws; };
  const room = openRoom({ server: 'https://example.test', code: 'ABCD2345', token: 't', connect, onMessage() {}, onStatus: s => statuses.push(s),
    timing: { ping: 20, pong: 20, retry: 10, retryMax: 60_000, connect: 1000 } });
  const snapshot = ws => { ws.onopen(); ws.onmessage({ data: '{"type":"snapshot","pending":null}' }); };
  snapshot(sockets[0]);
  assert.deepEqual(JSON.parse(sockets[0].sent[0]), { v: 1, type: 'auth', token: 't' });
  await sleep(200);
  assert.ok(sockets[0].sent.includes('ping'));
  assert.equal(sockets.length, 2);
  assert.equal(sockets[0].onmessage, null, '捨てた接続から遅れて届いたものは読まない');
  assert.deepEqual(statuses, ['open', 'retrying']);
  sockets[1].onclose({ code: 1006 });
  room.wake();
  assert.equal(sockets.length, 3);
  room.close();
  await sleep(50);
  assert.equal(sockets.length, 3, '離れた後はつながない');
});

/* ---------- ここから wrangler dev ---------- */
const SERVER_DIR = fileURLToPath(new URL('../arasoi-server/', import.meta.url));
const wrangler = join(SERVER_DIR, 'node_modules/wrangler/bin/wrangler.js');
const ORIGIN = 'http://localhost:8000';
// ブラウザが付ける Origin を、Node では自分で付ける
const request = (url, init) => fetch(url, { ...init, headers: { ...init.headers, Origin: ORIGIN } });
const rawConnect = url => new WebSocket(url, { headers: { Origin: ORIGIN } });

describe('wrangler dev の部屋サーバーと', { skip: !existsSync(wrangler) && 'npm ci --prefix arasoi-server が必要', concurrency: true }, () => {
  let child, server;
  const rooms = []; // 失敗したときも、つなぎ直しを続けさせない
  const state = mkdtempSync(join(tmpdir(), 'arasoi-dev-'));
  before(async () => {
    const probe = createServer().listen(0, '127.0.0.1');
    await new Promise(r => probe.once('listening', r));
    const { port } = probe.address();
    await new Promise(r => probe.close(r));
    const vars = { CPU_MIN_MS: 5, CPU_MAX_MS: 15, RATE_COUNT: 100000 };
    child = spawn(process.execPath, [wrangler, 'dev', '--ip', '127.0.0.1', '--port', port, '--inspector-port', '0', '--persist-to', state,
      ...Object.entries(vars).flatMap(([k, v]) => ['--var', `${k}:${v}`])], { cwd: SERVER_DIR, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CI: '1' } });
    let output = '';
    for (const out of [child.stdout, child.stderr]) out.on('data', d => { output += d; });
    server = `http://127.0.0.1:${port}`;
    for (let i = 0; ; i++) {
      if (await fetch(server).then(() => true, () => false)) break;
      assert.ok(i < 300 && child.exitCode === null, `wrangler dev が起動しない\n${output}`);
      await sleep(100);
    }
  });
  after(async () => {
    rooms.forEach(room => room.close());
    if (child?.exitCode === null) { child.kill('SIGINT'); await new Promise(r => child.once('exit', r)); }
    rmSync(state, { recursive: true, force: true });
  });

  // 画面の代わり。届いた状態を見て、CPU と同じ考え方で打つ
  function player({ code, token }, { auto = false, connect = rawConnect } = {}) {
    const cpu = makeCpu(Math.random);
    const me = { messages: [], statuses: [], errors: [], sockets: [], auto, latest: null };
    const waiters = new Set();
    const check = () => { for (const w of [...waiters]) if (w.match()) { waiters.delete(w); clearTimeout(w.timer); w.resolve(); } };
    me.until = match => new Promise((resolve, reject) => {
      const w = { match, resolve, timer: setTimeout(() => reject(new Error(`届かない: ${match}`)), 20_000) };
      waiters.add(w); check();
    });
    me.play = () => {
      const { pending, view } = me.latest;
      if (pending && !me.room.sent(pending.decisionId)) me.room.act(pending.decisionId, cpu.decide(view, pending.request));
    };
    me.room = openRoom({ server, code, token, timing: { retry: 20 },
      connect: url => { const ws = connect(url); me.sockets.push(ws); return ws; },
      onStatus: (...s) => { me.statuses.push(s.filter(Boolean).join(':')); check(); },
      onError: e => { me.errors.push(e); check(); },
      onMessage: msg => { me.messages.push(msg); me.latest = msg; if (me.auto) me.play(); check(); },
    });
    rooms.push(me.room);
    return me;
  }
  async function start(total, options = [{}, {}]) {
    const host = await createRoom(server, 'アリス', request);
    const seats = [host, await joinRoom(server, host.code, 'ボブ', request)];
    const players = seats.map((s, i) => player(s, options[i]));
    await players[0].until(() => players[0].latest?.room.seats.every(s => s.connected) && players[0].latest.room.seats.length === 2);
    players[0].room.send({ type: 'config', total, appeal: true });
    await players[0].until(() => players[0].latest.room.total === total);
    players[0].room.send({ type: 'start' });
    await Promise.all(players.map(p => p.until(() => p.latest?.view)));
    return { host, seats, players };
  }
  const over = p => () => p.latest?.room.phase === 'over';

  test('人間2接続＋CPUで、途中の切断と自動復帰をはさんで1対局が最後まで進む', async () => {
    for (const total of [3, 4]) {
      const { players: [a, b], seats } = await start(total, [{ auto: true }, { auto: true }]);
      assert.equal(a.latest.room.seats.filter(s => s.cpu).length, total - 2);
      await b.until(() => b.latest.view.turn >= 4 || over(b)());
      if (!over(b)()) {
        b.sockets.at(-1).close();
        await b.until(() => b.statuses.join() === 'open,retrying,open');
      }
      await Promise.all([a, b].map(p => p.until(over(p))));
      const [endA, endB] = [a, b].map(p => [...(p.latest.log ?? []), ...(p.latest.events ?? [])].findLast(e => e.type === 'end'));
      assert.deepEqual(endA, endB);
      assert.ok(endA.result.table.length === total && endA.result.turns > 0);
      assert.deepEqual([...a.errors, ...b.errors], []);
      for (const p of [a, b]) {
        const own = JSON.stringify(p.messages);
        assert.ok(seats.every(s => !own.includes(s.token)));
        p.room.close();
      }
    }
  });

  test('送った操作がサーバーに届く前に切れたら、つなぎ直して1回だけ送る', async () => {
    // 1本目の接続だけ、操作を捨てて切る
    let lost = 0;
    const connect = url => {
      const ws = rawConnect(url), send = ws.send.bind(ws);
      ws.send = data => { if (!lost && data.includes('"action"')) { lost++; ws.close(); } else send(data); };
      return ws;
    };
    const { players } = await start(2, [{ connect }, { connect }]);
    const me = players[players[0].latest.waiting.seat];
    const { decisionId } = me.latest.pending;
    me.room.act(decisionId, { action: 'gold' });
    await me.until(() => me.latest.view.turn === 2);
    assert.equal(lost, 1);
    assert.deepEqual(me.errors, []);
    assert.equal(me.messages.flatMap(m => m.events ?? []).filter(e => e.type === 'draw').length, 1);
    players.forEach(p => p.room.close());
  });

  test('操作が届いた後、返事の前に切れても、二重には打たない', async () => {
    const { players } = await start(2);
    const me = players[players[0].latest.waiting.seat], other = players[1 - players[0].latest.waiting.seat];
    me.room.act(me.latest.pending.decisionId, { action: 'gold' });
    me.sockets.at(-1).onmessage = null; // 返事を受け取れない
    await other.until(() => other.latest.view.turn === 2);
    me.sockets.at(-1).close();
    await me.until(() => me.latest.type === 'snapshot' && me.latest.view.turn === 2);
    await sleep(100);
    assert.equal(me.latest.view.turn, 2);
    assert.deepEqual([...me.errors, ...other.errors], []);
    players.forEach(p => p.room.close());
  });

  test('戻れない切断は理由を伝えて止まる。断られた理由も分かる', async () => {
    const host = await createRoom(server, 'アリス', request);
    const first = player(host);
    await first.until(() => first.latest);
    const second = player(host); // 別の画面で同じ部屋を開いた
    await first.until(() => first.statuses.at(-1) === 'closed:replaced');
    await second.until(() => second.latest);
    const wrong = player({ code: host.code, token: 'wrong' });
    await wrong.until(() => wrong.statuses.at(-1) === 'closed:auth_failed');
    await sleep(100);
    assert.deepEqual([first, second, wrong].map(p => p.sockets.length), [1, 1, 1], '取り合いにならない');
    await assert.rejects(joinRoom(server, 'AAAAAAAA', 'ボブ', request), { message: 'room_not_found' });
    const lost = player({ code: 'AAAAAAAA', token: 'x' });
    await lost.until(() => lost.statuses.at(-1) === 'closed:room_not_found');
    await assert.rejects(joinRoom('http://127.0.0.1:1', host.code, 'ボブ', request), { message: 'network' });
    second.room.close();
  });
});
