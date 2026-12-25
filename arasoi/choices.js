import { CARDS, isKind, worthOf, formatMoney } from './engine.js';

export function toggleCard(ids, id, max) {
  if (ids.includes(id)) return ids.filter(x => x !== id);
  if (max === 1) return [id];
  return ids.length < max ? [...ids, id] : ids;
}

export function paymentPreview(hand, card) {
  const left = hand.filter(c => c.id !== card.id && isKind(c, 'gold'));
  const warning = CARDS[card.type].shield ? '・イベント無効が終了' : '';
  return `支払い後：${left.length}枚・${formatMoney(worthOf(left))}${warning}`;
}

// 守備を決める前に、その選び方でどうなるかを知らせる。相手のお金の枚数は分からないので「最大」とする
export function defendResult(view, net) {
  const gold = view.hand.filter(c => isKind(c, 'gold')).length;
  if (net > 0) return net >= gold ? `お金を${gold}枚すべて渡して脱落` : `お金を${net}枚渡す`;
  return net ? `返り討ち。相手からお金を最大${-net}枚もらう` : 'ぴったり防ぐ。お金は動かない';
}
