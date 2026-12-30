import test from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, randomBytes } from 'node:crypto';
import { CARDS, SPECIALS, buildDecks, createGame, eventFor, formatMoney, isKind, makeRng, playGame, stepGame, townOf, viewFor } from '../arasoi/engine.js';
import { makeCpu } from '../arasoi/cpu.js';
import { armsDrawn, isPeace, isSettled, watchPeace } from '../arasoi/peace.js';

const run = async (n, seed, { appeal = true, onTrace } = {}) => {
  const rng = makeRng(seed ^ 0x9e3779b9);
  return playGame({ names: ['A', 'B', 'C', 'D'].slice(0, n), agents: Array.from({ length: n }, () => makeCpu(rng)), seed, appeal, first: seed % n, onTrace });
};

test('山札は50枚。攻撃15、守備15、金20（特殊は3種のうち1枚）', () => {
  const seen = new Set();
  for (let s = 0; s < 60; s++) {
    const d = buildDecks(makeRng(s));
    assert.deepEqual([d.attack.length, d.defense.length, d.gold.length], [15, 15, 20]);
    assert.deepEqual(['def3', 'def2', 'def1'].map(t => d.defense.filter(c => c.type === t).length), [2, 5, 8]);
    const special = d.gold.filter(c => CARDS[c.type].special);
    assert.equal(special.length, 1);
    seen.add(special[0].type);
  }
  assert.deepEqual([...seen].sort(), [...SPECIALS].sort());
});

test('はじめの手札は守備1が1枚と金2枚', async () => {
  let checked = false;
  await run(4, 1, { onTrace: (e, S) => {
    if (e.type !== 'start') return;
    checked = true;
    for (const p of S.players) {
      assert.equal(p.hand.filter(c => c.type === 'def1').length, 1);
      assert.equal(p.hand.filter(c => isKind(c, 'gold')).length, 2);
      assert.equal(p.hand.length, 3);
    }
  } });
  assert.ok(checked);
});

test('1500局: 必ず終わり、カードは常に50枚で、ルールどおりに動く', async () => {
  for (const n of [2, 3, 4]) for (let s = 0; s < 500; s++) {
    let pending = null;
    const r = await run(n, s, { appeal: s % 2 === 0, onTrace: (e, S) => {
      const all = [...S.players.flatMap(p => p.hand), ...S.discard, ...S.removed, ...S.decks.attack, ...S.decks.defense, ...S.decks.gold];
      assert.equal(all.length, 50);
      assert.equal(new Set(all.map(c => c.id)).size, 50, `${e.type} seed ${s}`);
      if (e.type === 'turn') {
        assert.ok(S.turn < 200);
        assert.ok(S.players[e.seat].alive);
        for (const p of S.players) assert.equal(p.alive, p.hand.some(c => isKind(c, 'gold')), '生きている人だけがお金を持つ');
      }
      if (e.type === 'defend') pending = e;
      if (e.type === 'transfer') {
        assert.equal(e.from, pending.net > 0 ? pending.to : pending.from);
        assert.ok(e.cards.length <= Math.abs(pending.net));
      }
      if (e.type === 'event') for (const p of S.players.filter(q => q.alive && !e.shielded.includes(q.seat))) {
        const gone = { evNoWeapon: c => isKind(c, 'attack'), evAlien: c => isKind(c, 'defense'), evDisaster: c => c.type === 'g100', evNoHunger: c => c.type === 'g50' }[e.card.type];
        assert.ok(!p.hand.some(gone));
      }
    } });
    const alive = r.table.filter(p => p.alive);
    assert.ok(r.reason === 'empty' || alive.length <= 1);
    for (const w of r.winners) assert.ok(alive.every(p => p.worth <= r.table[w].worth));
  }
});

test('渡るお金カードはランダム。攻撃でも返り討ちでも、金額にかたよらない', async () => {
  for (const reason of ['attack', 'counter']) {
    let ratio = 0, n = 0;
    for (let s = 0; s < 3000; s++) {
      let before = null;
      const cpu = makeCpu(makeRng(s ^ 0x9e3779b9));
      // 守備を全部出させて、返り討ちを起きやすくする
      const allIn = { decide: (view, req) => req.type === 'defend' ? view.hand.filter(c => isKind(c, 'defense')).map(c => c.id) : cpu.decide(view, req) };
      await playGame({ names: ['A', 'B', 'C'], agents: [allIn, allIn, allIn], seed: s, onTrace: (e, S) => {
        if (e.type === 'defend') before = S.players.map(p => p.hand.filter(c => isKind(c, 'gold')));
        if (e.type !== 'transfer' || e.reason !== reason) return;
        const own = before[e.from];
        if (own.length <= e.cards.length) return;
        // 渡した札が、持ち札の中で安い側から何番目か（0〜1）。ランダムなら平均は0.5
        const v = c => CARDS[c.type].value;
        for (const c of e.cards) {
          const others = own.filter(o => o !== c);
          ratio += others.reduce((t, o) => t + (v(o) < v(c) ? 1 : v(o) === v(c) ? 0.5 : 0), 0) / others.length;
          n++;
        }
      } });
    }
    assert.ok(n > 300, `${reason} の標本 ${n}`);
    assert.ok(Math.abs(ratio / n - 0.5) < 0.05, `${reason} 平均 ${ratio / n}`);
  }
});

test('判断する側に渡る情報に、相手の手札の中身や、お金と守備の枚数が入っていない', async () => {
  const rng = makeRng(5), cpu = makeCpu(rng);
  let seen = 0;
  const spy = { decide: (view, req) => {
    for (const p of view.players) assert.deepEqual(Object.keys(p).sort(), ['alive', 'cards', 'name', 'seat', 'town']);
    for (const p of view.players) assert.ok(p.town.money <= 2 && p.town.defense <= 2 && Object.keys(p.town).length === 3);
    seen++;
    return cpu.decide(view, req);
  } };
  await playGame({ names: ['A', 'B', 'C'], agents: [spy, spy, spy], rng });
  assert.ok(seen > 5);
});

test('2人戦だけ、お金カードをランダムで5枚抜く', async () => {
  const types = new Set();
  for (const n of [2, 3, 4]) for (let s = 0; s < 200; s++) {
    await run(n, s, { onTrace: (e, S) => {
      if (e.type !== 'start') return;
      const out = n === 2 ? 5 : 0;
      assert.equal(S.removed.length, out);
      assert.ok(S.removed.every(c => isKind(c, 'gold')));
      assert.equal(S.decks.gold.length, 20 - out - n * 2);
      S.removed.forEach(c => types.add(c.type));
    } });
  }
  assert.equal(types.size, 6, '金額にも特殊札にもかたよらず抜ける');
});

test('町の様子の区切り', () => {
  const hand = (gold, defense, attack) => [...Array(gold).fill('g10'), ...Array(defense).fill('def1'), ...Array(attack).fill('atk2')].map((type, id) => ({ id, type }));
  assert.deepEqual([1, 2, 3, 5, 6, 9].map(n => townOf(hand(n, 0, 0)).money), [0, 0, 1, 1, 2, 2]);
  assert.deepEqual([0, 1, 2, 3, 4, 7].map(n => townOf(hand(1, n, 0)).defense), [0, 0, 1, 1, 2, 2]);
  assert.deepEqual([0, 1, 5].map(n => townOf(hand(1, 0, n)).soldiers), [0, 1, 5]);
});

test('同じ種からは同じ対局になる', async () => {
  const log = async () => { const out = []; await run(4, 77, { onTrace: e => { out.push(JSON.stringify(e)); } }); return out; };
  assert.deepEqual(await log(), await log());
});

test('選べないカードを返したら止まる', async () => {
  const rng = makeRng(1), bad = { decide: () => ({ action: 'defense', pay: 999 }) };
  await assert.rejects(playGame({ names: ['A', 'B'], agents: [bad, bad], rng }));
});

test('金額の表示', () => {
  assert.equal(formatMoney(1), '1000万円');
  assert.equal(formatMoney(17), '1億7000万円');
  assert.equal(formatMoney(-20), '-2億円');
  assert.equal(formatMoney(-100000), '-1兆円');
  assert.equal(formatMoney(0), '0円');
});

test('整数の種の配札は、種を強くする前と変わらない', () => {
  const rng = makeRng(5);
  assert.deepEqual([rng(), rng(), rng()].map(v => v * 4294967296), [2962560684, 3318907087, 943874942]);
});

test('強い種の乱数は ChaCha20 の鍵ストリームと一致する', () => {
  for (let i = 0; i < 20; i++) {
    const key = randomBytes(32), rng = makeRng(key.toString('hex'));
    const stream = createCipheriv('chacha20', key, Buffer.alloc(16)).update(Buffer.alloc(64 * 100));
    for (let n = 0; n < 100; n++) assert.equal(rng(), stream.readUInt32LE(n * 64) / 4294967296);
  }
});

test('強い種でも、JSON 復元をはさんで同じ対局を再現できる。種の全ビットが効き、形の違う種は断る', () => {
  const play = (seed, restore) => {
    const cpu = makeCpu(makeRng(1));
    const events = [];
    let step = stepGame(createGame({ ...config, seed }));
    for (;;) {
      events.push(...step.events);
      if (!step.pending) return events;
      const { decisionId, seat, request } = step.pending;
      const before = structuredClone(step.state);
      const state = restore ? JSON.parse(JSON.stringify(step.state)) : step.state;
      const next = stepGame(state, { decisionId, seat, answer: cpu.decide(viewFor(state, seat), request) });
      assert.equal(next.error, undefined);
      assert.deepEqual(step.state, before, '元の状態の乱数を進めない');
      step = next;
    }
  };
  const seed = 'a7'.repeat(32);
  const base = play(seed, false);
  assert.equal(base.at(-1).type, 'end');
  assert.deepEqual(play(seed, true), base);
  const deal = s => JSON.stringify(createGame({ ...config, seed: s }).decks);
  for (let i = 0; i < 64; i++) assert.notEqual(deal(`${seed.slice(0, i)}0${seed.slice(i + 1)}`), deal(seed));
  for (const bad of ['', '5', 'a7'.repeat(16), 'A7'.repeat(32), `${seed}0`]) assert.throws(() => createGame({ ...config, seed: bad }), RangeError);
});

// この局では同じ座席が連続攻撃を受け、2人から募集した札で守備する。
const config = { names: ['A', 'B', 'C', 'D'], seed: 9, first: 0, appeal: true };
function recordGame() {
  const cpu = makeCpu(makeRng(config.seed ^ 0x9e3779b9));
  let step = stepGame(createGame(config));
  const steps = [step], actions = [];
  while (step.pending) {
    assert.ok(actions.length < 200);
    const { decisionId, seat, request } = step.pending;
    const answer = cpu.decide(viewFor(step.state, seat), request);
    const action = { decisionId, seat, answer };
    actions.push(action);
    step = stepGame(step.state, action);
    assert.equal(step.error, undefined);
    steps.push(step);
  }
  assert.ok(step.state.over);
  return { actions, steps };
}

test('初回は開始と手番を通知し、以降は同じ種と操作列だけで全局を再現できる', () => {
  const { actions, steps } = recordGame();
  let step = stepGame(createGame(config));
  assert.deepEqual(step.events, [{ type: 'start', first: 0, removed: 0 }, { type: 'turn', seat: 0 }]);
  assert.deepEqual(step, steps[0]);
  for (const [i, action] of actions.entries()) {
    assert.equal(step.pending.decisionId, i + 1);
    const previous = step.state;
    const before = structuredClone(previous);
    step = stepGame(previous, action);
    assert.deepEqual(previous, before);
    assert.deepEqual(step, steps[i + 1]);
  }
  assert.equal(step.pending, null);
  assert.equal(step.events.at(-1).type, 'end');
  assert.deepEqual(step.events.at(-1).result, step.state.result);
});

test('全判断待ちで JSON 復元しても募集の途中を含め、全イベント・次の判断・最終状態が一致する', () => {
  const { actions, steps } = recordGame();
  const requests = steps.slice(0, -1).map(s => s.pending.request.type);
  assert.ok(requests.join(' ').includes('appeal donate donate defend'));
  let state = createGame(config);
  for (const [i, expected] of steps.entries()) {
    const restored = JSON.parse(JSON.stringify(state));
    assert.deepEqual(restored, state);
    assert.equal(restored.rng >>> 0, restored.rng);
    const step = stepGame(restored, actions[i - 1]);
    assert.deepEqual(step, expected);
    state = step.state;
  }
});

test('不正な判断番号、座席、回答、二重送信、終局後の操作は状態も乱数も進めない', () => {
  const { actions, steps } = recordGame();
  const reject = (state, action) => {
    const before = structuredClone(state);
    const result = stepGame(state, action);
    assert.ok(result.error);
    assert.equal(result.state, state);
    assert.deepEqual(state, before);
    assert.deepEqual(result.events, []);
    assert.deepEqual(result.pending, before.pending);
  };
  reject(createGame(config), actions[0]);
  for (const [i, action] of actions.entries()) {
    const { state, pending } = steps[i];
    const { seat, answer } = action;
    reject(state, undefined);
    reject(state, { ...action, seat: (seat + 1) % 4 });
    reject(state, { ...action, decisionId: 0 });
    reject(steps[i + 1].state, action);
    const bad = [null, {}, 'yes', 1, [999]];
    if (pending.request.type === 'turn') {
      const other = state.players.find(p => p.seat !== seat && p.alive);
      bad.push({ action: 'constructor' }, { action: ['gold'] },
        { action: 'defense', pay: other.hand[0].id }, { action: 'strike', card: 999, target: other.seat });
      if (answer.action === 'strike') {
        for (const target of [seat, 4, String(answer.target), ...state.players.filter(p => !p.alive).map(p => p.seat)]) {
          bad.push({ ...answer, target });
        }
      }
    }
    if (pending.request.type === 'donate') bad.push([], [...answer, ...answer]);
    if (pending.request.type === 'defend') {
      const hand = state.players[seat].hand;
      const shield = hand.find(c => isKind(c, 'defense')).id;
      bad.push([shield, shield], [hand.find(c => isKind(c, 'gold')).id]);
    }
    for (const value of bad) reject(state, { ...action, answer: value });
  }
});

test('view は本人の札と公開情報だけ。募集の候補、乱数、抜いた札、相手の札は渡さない', () => {
  const { steps } = recordGame();
  for (const { state } of steps) {
    for (const p of state.players) {
      const view = viewFor(state, p.seat);
      assert.deepEqual(view, {
        seat: p.seat, hand: p.hand, turn: state.turn, current: state.current, over: state.over,
        decks: Object.fromEntries(Object.entries(state.decks).map(([k, cards]) => [k, cards.length])),
        players: state.players.map(q => ({
          seat: q.seat, name: q.name, alive: q.alive, cards: q.hand.length, town: townOf(q.hand),
        })),
      });
      if (p.hand.length) assert.notEqual(view.hand[0], p.hand[0]);
    }
  }
  const duel = createGame({ names: ['A', 'B'], seed: 8 });
  assert.deepEqual(eventFor(stepGame(duel).events[0], 1), { type: 'start', first: 0, removed: 5 });
  assert.deepEqual(viewFor(duel, 0).players[1].town, { money: 0, defense: 0, soldiers: 0 });
  assert.deepEqual(viewFor(duel, null).hand, []);
});

const secret = { id: 42, type: 'gOil' };
for (const type of ['draw', 'pay']) {
  test(`${type} の種類は本人だけ、他の座席は枚数だけ`, () => {
    const deck = type === 'draw' ? { deck: 'gold' } : {};
    const event = { type, seat: 0, card: secret, ...deck };
    const visible = { type, seat: 0, count: 1 };
    assert.deepEqual(eventFor(event, 0), { ...visible, card: { type: secret.type }, ...deck });
    assert.deepEqual(eventFor(event, 1), visible);
  });
}

test('donate は当事者にだけ渡した札の種類を公開する', () => {
  const event = { type: 'donate', from: 0, to: 1, card: secret };
  const visible = { type: 'donate', from: 0, to: 1, count: 1 };
  assert.deepEqual(eventFor(event, 2), visible);
  for (const seat of [0, 1]) assert.deepEqual(eventFor(event, seat), { ...visible, card: { type: secret.type } });
});

test('transfer は当事者にだけ渡した全札の種類を公開する', () => {
  const event = { type: 'transfer', from: 1, to: 0, reason: 'counter', cards: [secret, { id: 12, type: 'g50' }] };
  const visible = { type: 'transfer', from: 1, to: 0, reason: 'counter', count: 2 };
  assert.deepEqual(eventFor(event, 2), visible);
  for (const seat of [0, 1]) assert.deepEqual(eventFor(event, seat), { ...visible, cards: [{ type: 'gOil' }, { type: 'g50' }] });
});

test('event は、無効にした国を本人にだけ知らせ、ほかの人には失ったカード0枚の国と区別がつかない', () => {
  const event = { type: 'event', seat: 0, card: { id: 8, type: 'evAlien' }, shielded: [1],
    lost: [{ seat: 0, cards: [{ id: 10, type: 'def3' }] }, { seat: 2, cards: [] }] };
  for (const seat of [0, 1, 2]) assert.deepEqual(eventFor(event, seat), {
    type: 'event', seat: 0, card: { type: 'evAlien' }, shielded: seat === 1 ? [1] : [],
    lost: [{ seat: 0, count: 1 }, { seat: 1, count: 0 }, { seat: 2, count: 0 }],
  });
  // 持ち主が入れ替わっても、ほかの人と、全員に配る記録（座席なし）に届くものは同じ
  const other = { ...event, shielded: [2], lost: [event.lost[0], { seat: 1, cards: [] }] };
  for (const seat of [0, null]) assert.deepEqual(eventFor(event, seat), eventFor(other, seat));
});

test('攻撃札、守備札、結果表は全員公開。公開イベントにはカード ID を一切含めない', () => {
  const { steps } = recordGame();
  for (const event of steps.flatMap(step => step.events)) {
    for (const seat of [0, 1, 2, 3]) {
      const out = eventFor(event, seat);
      assert.doesNotMatch(JSON.stringify(out), /"id":/);
      if (event.type === 'attack') assert.deepEqual(out.card, { type: event.card.type });
      if (event.type === 'defend') assert.deepEqual(out.cards, event.cards.map(({ type }) => ({ type })));
      if (event.type === 'end') assert.deepEqual(out.result, {
        ...event.result, table: event.result.table.map(p => ({ ...p, gold: p.gold.map(({ type }) => ({ type })) })),
      });
    }
  }
});

test('札の ID と種類の対応は局の種によって変わる', () => {
  const types = new Set();
  for (let seed = 0; seed < 50; seed++) {
    const decks = buildDecks(makeRng(seed));
    types.add(Object.values(decks).flat().find(card => card.id === 0).type);
  }
  assert.ok(types.size > 3);
});

test('ローカルの onEvent も座席別。従来の rng を CPU が消費しても同じ操作なら解決は変わらない', async () => {
  const { actions, steps } = recordGame();
  const stream = makeRng(17);
  let calls = 0;
  const rng = () => calls++ === 0 ? config.seed / 4294967296 : stream();
  let i = 0, viewer = 0;
  const agent = { decide(view, request) {
    for (let n = 0; n <= i; n++) rng();
    assert.deepEqual(request, steps[i].pending.request);
    assert.equal(view.seat, actions[i].seat);
    viewer = view.seat;
    return actions[i++].answer;
  } };
  const events = [];
  const result = await playGame({ names: config.names, rng, agents: config.names.map(() => agent), getSeat: () => viewer,
    onTrace(e, state) { events.push(e); assert.equal(state.players.length, 4); },
    onEvent(e, view) {
      assert.deepEqual(e, eventFor(events.at(-1), viewer));
      assert.equal(view.seat, viewer);
      assert.ok(view.players.every(p => !('hand' in p)));
      assert.ok(!('rng' in view));
    },
  });
  assert.deepEqual(events, steps.flatMap(s => s.events));
  assert.deepEqual(result, eventFor(events.at(-1), 0).result);
});

test('はじめのお金は2枚か3枚。指定しなければ2枚で、同じ種なら配札は前と同じ', () => {
  const golds = config => createGame({ names: ['A', 'B', 'C'], seed: 8, ...config }).players.map(p => p.hand.filter(c => CARDS[c.type].kind === 'gold').length);
  assert.deepEqual(golds({}), [2, 2, 2]);
  assert.deepEqual(golds({ startGold: 3 }), [3, 3, 3]);
  assert.deepEqual(createGame({ names: ['A', 'B'], seed: 8 }), createGame({ names: ['A', 'B'], seed: 8, startGold: 2 }));
  for (const startGold of [0, 1, 4, '3', NaN]) assert.throws(() => createGame({ names: ['A', 'B'], seed: 8, startGold }), RangeError);
});

test('裏エンディングは、全員が最後までお金の山札だけを引いたときだけ', async () => {
  const count = { true: 0, false: 0 };
  for (const n of [2, 3, 4]) for (const startGold of [2, 3]) for (let seed = 0; seed < 200; seed++) {
    const rng = makeRng(seed), cpu = makeCpu(rng);
    let only = true, drawn = 0, last;
    const decide = (view, req) => {
      const answer = req.type === 'turn' && rng() < .95 ? { action: 'gold' } : cpu.decide(view, req);
      if (req.type === 'turn' && answer.action !== 'gold') only = false;
      if (['attack', 'defense'].includes(answer.action)) drawn++;
      return answer;
    };
    const result = await playGame({ names: ['A', 'B', 'C', 'D'].slice(0, n), agents: Array(n).fill({ decide }), seed, startGold, first: seed % n, onEvent: (e, view) => { last = view; } });
    assert.equal(isPeace(result, startGold), only, `${n}人 ${startGold}枚 種${seed}`);
    assert.equal(armsDrawn(last), drawn);
    count[only]++;
  }
  assert.ok(count.true > 100 && count.false > 100);
});

test('「平和に解決した！」は、攻撃が一度もなく、お金の山札がなくなった局だけ', async () => {
  const count = { true: 0, false: 0 };
  for (const n of [2, 3, 4]) for (let seed = 0; seed < 200; seed++) {
    const rng = makeRng(seed), cpu = makeCpu(rng), seen = {}, late = {};
    let strikes = 0;
    const decide = (view, req) => {
      const answer = req.type === 'turn' && rng() < .8 ? { action: 'gold' } : cpu.decide(view, req);
      if (answer.action === 'strike') strikes++;
      return answer;
    };
    const result = await playGame({ names: ['A', 'B', 'C', 'D'].slice(0, n), agents: Array(n).fill({ decide }), seed, first: seed % n, onEvent: e => {
      watchPeace(seen, e);
      if (e.type !== 'start') watchPeace(late, e);
    } });
    const settled = strikes === 0 && result.reason === 'empty';
    assert.equal(isSettled(result, seen), settled, `${n}人 種${seed}`);
    assert.equal(isSettled(result, late), false, '始まりを見ていなければ出さない');
    count[settled]++;
  }
  assert.ok(count.true > 50 && count.false > 50);
});
