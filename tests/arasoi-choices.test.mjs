import test from 'node:test';
import assert from 'node:assert/strict';
import { toggleCard, paymentPreview, defendResult } from '../arasoi/choices.js';

const hand = [{ id: 0, type: 'g10' }, { id: 1, type: 'gOut' }, { id: 2, type: 'def1' }];

test('募集は選び直し、守備は複数選択と解除ができる', () => {
  assert.deepEqual(toggleCard([0], 1, 1), [1]);
  assert.deepEqual(toggleCard([0], 0, 1), []);
  assert.deepEqual(toggleCard([0], 1, Infinity), [0, 1]);
  assert.deepEqual(toggleCard([0, 1], 0, Infinity), [1]);
});

test('支払い後の枚数と金額には守備を含めず、非加盟国を失う場合だけ知らせる', () => {
  assert.equal(paymentPreview(hand, hand[0]), '支払い後：1枚・-2億円');
  assert.equal(paymentPreview(hand, hand[1]), '支払い後：1枚・1000万円・イベント無効が終了');
});

test('攻撃と守備の差と所持枚数で結果を伝える', () => {
  assert.match(defendResult({ hand }, 3), /2枚すべて渡して脱落/);
  assert.equal(defendResult({ hand }, 1), 'お金を1枚渡す');
  assert.match(defendResult({ hand }, 0), /ぴったり/);
  assert.match(defendResult({ hand }, -2), /最大2枚/);
});
