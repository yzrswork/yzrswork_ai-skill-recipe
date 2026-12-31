import assert from 'node:assert/strict';
import test from 'node:test';
import { townOf } from '../arasoi/engine.js';
import { moodOf, napping, party, standing } from '../arasoi/guard.js';

const hand = (gold, defense, attack) => [['g10', gold], ['def1', defense], ['atk2', attack]].flatMap(([type, n]) => Array(n).fill({ type }));

test('見張りの表情は、貧乏、兵隊の多さ、裕福の順に決まる', () => {
  const mood = (...cards) => moodOf(townOf(hand(...cards)));
  assert.deepEqual([mood(2, 0, 0), mood(1, 4, 5)], ['sad', 'sad']);
  assert.deepEqual([mood(3, 0, 2), mood(6, 4, 2), mood(9, 1, 6)], ['tense', 'tense', 'tense']);
  assert.deepEqual([mood(6, 0, 1), mood(5, 2, 1), mood(3, 0, 0)], ['joy', 'calm', 'calm']);
});

test('同じ段階の枚数の違いと、金額の違いは、表情に出ない', () => {
  for (let gold = 1; gold <= 8; gold++) for (let attack = 0; attack <= 4; attack++) {
    assert.equal(moodOf(townOf(hand(gold, 0, attack))), moodOf(townOf(hand(gold, 1, attack))));
    const rich = hand(gold, 0, attack).map(c => c.type === 'g10' ? { type: 'gDebt' } : c);
    assert.equal(moodOf(townOf(rich)), moodOf(townOf(hand(gold, 0, attack))));
  }
});

test('どの表情も、欠けた値なしで描ける', () => {
  const moods = ['sad', 'calm', 'joy', 'tense'];
  const arts = [...moods.map(napping), ...moods.map(standing), ...[2, 3, 4].map(n => party(n)[1])];
  assert.equal(new Set(arts).size, arts.length);
  for (const art of arts) assert.doesNotMatch(art, /undefined|NaN/);
  assert.equal(party(3)[1].match(/rotate\(8\)/g).length, 3);
});
