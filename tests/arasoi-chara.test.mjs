import assert from 'node:assert/strict';
import test from 'node:test';
import { chara, lookOf } from '../arasoi/chara.js';
import { townOf } from '../arasoi/engine.js';
import { party } from '../arasoi/guard.js';

const hand = (gold, defense, attack) => [['g10', gold], ['def1', defense], ['atk2', attack]].flatMap(([type, n]) => Array(n).fill({ type }));
const own = (gold, defense, attack) => lookOf(townOf(hand(gold, defense, attack)), defense);
const rival = (...cards) => lookOf(townOf(hand(...cards)));

test('お金で服、守備でポーズ、攻撃で表情が決まる', () => {
  assert.deepEqual([1, 2, 3, 5, 6, 9].map(n => own(n, 0, 0)[0]), ['0', '0', '1', '1', '2', '2']);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 8].map(n => own(1, n, 0)[1]), ['0', '1', '1', '2', '2', '3', '3']);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(n => own(1, 0, n)[2]), ['0', '1', '1', '2', '3', '3']);
});

test('攻撃が6枚以上なら、お金と守備に関係なく軍服', () => {
  for (const gold of [1, 3, 6]) for (const defense of [0, 2, 5]) for (const attack of [6, 9]) {
    assert.equal(own(gold, defense, attack), 'uniform');
    assert.equal(rival(gold, defense, attack), 'uniform');
  }
});

test('相手のキャラからは、町の様子より細かい守備の枚数が分からない', () => {
  for (const gold of [1, 3, 6]) for (let attack = 0; attack <= 6; attack++) {
    for (const [a, b] of [[0, 1], [2, 3], [4, 5], [4, 8]]) assert.equal(rival(gold, a, attack), rival(gold, b, attack));
  }
});

test('49通りの姿が、どれも違う絵で、白黒だけで、欠けた値なしで描ける', () => {
  const looks = new Set();
  for (const gold of [1, 3, 6]) for (const defense of [0, 1, 3, 5]) for (const attack of [0, 1, 3, 4, 6]) looks.add(own(gold, defense, attack));
  assert.equal(looks.size, 49);
  const arts = [...looks].map(chara);
  assert.equal(new Set(arts).size, 49);
  for (const art of arts) {
    assert.doesNotMatch(art, /undefined|NaN/);
    assert.deepEqual([...new Set(art.match(/#[0-9a-f]+/g))].sort(), ['#1b1b1b', '#fff']);
  }
});

test('裏エンディングの昼寝の絵は、人数分を欠けた値なしで描ける', () => {
  for (const n of [2, 3, 4]) {
    assert.equal(party(n)[1].match(/rotate\(8\)/g).length, n);
    assert.doesNotMatch(party(n)[1], /undefined|NaN/);
  }
});
