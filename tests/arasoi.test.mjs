import test from 'node:test';
import assert from 'node:assert/strict';
import { CARDS, SPECIALS, buildDecks, formatMoney, isKind, makeRng, playGame, townOf } from '../arasoi/engine.js';
import { makeCpu } from '../arasoi/cpu.js';

const run = async (n, seed, { appeal = true, onEvent } = {}) => {
  const rng = makeRng(seed);
  return playGame({ names: ['A', 'B', 'C', 'D'].slice(0, n), agents: Array.from({ length: n }, () => makeCpu(rng)), rng, appeal, first: seed % n, onEvent });
};

test('山札は50枚。攻撃15、守備15、金20（特殊は3種のうち1枚）', () => {
  const seen = new Set();
  for (let s = 0; s < 60; s++) {
    const d = buildDecks(makeRng(s));
    assert.deepEqual([d.attack.length, d.defense.length, d.gold.length], [15, 15, 20]);
    const special = d.gold.filter(c => CARDS[c.type].special);
    assert.equal(special.length, 1);
    seen.add(special[0].type);
  }
  assert.deepEqual([...seen].sort(), [...SPECIALS].sort());
});

test('はじめの手札は守備1が1枚と金2枚', async () => {
  let checked = false;
  await run(4, 1, { onEvent: (e, S) => {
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
    const r = await run(n, s, { appeal: s % 2 === 0, onEvent: (e, S) => {
      const all = [...S.players.flatMap(p => p.hand), ...S.discard, ...S.removed, ...S.decks.attack, ...S.decks.defense, ...S.decks.gold];
      if (e.type !== 'pay') assert.equal(new Set(all.map(c => c.id)).size, 50, `${e.type} seed ${s}`);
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
      const rng = makeRng(s), cpu = makeCpu(rng);
      // 守備を全部出させて、返り討ちを起きやすくする
      const allIn = { decide: (view, req) => req.type === 'defend' ? view.hand.filter(c => isKind(c, 'defense')).map(c => c.id) : cpu.decide(view, req) };
      await playGame({ names: ['A', 'B', 'C'], agents: [allIn, allIn, allIn], rng, onEvent: (e, S) => {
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
    await run(n, s, { onEvent: (e, S) => {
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
  const log = async () => { const out = []; await run(4, 77, { onEvent: e => { out.push(JSON.stringify(e)); } }); return out; };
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
