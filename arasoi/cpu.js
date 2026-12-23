// CPU の判断。見えているもの（自分の手札、相手の枚数、山札の残り）だけで決める。
import { CARDS, isKind, powerOf } from './engine.js';

const AVG_DEFENSE = 1.4;
const value = c => CARDS[c.type].value;
const cheapFirst = cards => [...cards].sort((a, b) => value(a) - value(b));

// 足りる組み合わせのうち、使う合計が一番小さいもの
function smallestCover(cards, need) {
  let best = null;
  for (let bits = 1; bits < 1 << Math.min(cards.length, 12); bits++) {
    const set = cards.filter((_, i) => bits >> i & 1);
    const sum = powerOf(set);
    if (sum >= need && (!best || sum < powerOf(best) || (sum === powerOf(best) && set.length < best.length))) best = set;
  }
  return best;
}

export function makeCpu(rng) {
  function turn(view, { can }) {
    const gold = view.hand.filter(c => isKind(c, 'gold'));
    const shields = view.hand.filter(c => isKind(c, 'defense'));
    const debt = gold.find(c => c.type === 'gDebt');
    if (debt && can.defense) return { action: 'defense', pay: debt.id };

    if (can.strike) {
      let best = null;
      for (const card of view.hand.filter(c => isKind(c, 'attack'))) {
        for (const t of view.players) {
          if (!t.alive || t.seat === view.seat) continue;
          const net = CARDS[card.type].power - t.defense * AVG_DEFENSE;
          const gain = Math.min(net, t.gold) + (net >= t.gold ? 1.5 : 0) + rng() * 0.8;
          if (!best || gain > best.gain) best = { gain, card: card.id, target: t.seat };
        }
      }
      if (best.gain > 1.2 || (best.gain > 0 && rng() < 0.25)) return { action: 'strike', card: best.card, target: best.target };
    }
    if (can.defense && gold.length >= 3 && shields.length < 2 && rng() < 0.6) {
      return { action: 'defense', pay: cheapFirst(gold)[0].id };
    }
    const armed = view.hand.filter(c => isKind(c, 'attack')).length;
    if (can.attack && rng() < (armed ? 0.2 : 0.5)) return { action: 'attack' };
    return { action: 'gold' };
  }

  function defend(view, { power }) {
    const gold = view.hand.filter(c => isKind(c, 'gold'));
    const shields = view.hand.filter(c => isKind(c, 'defense'));
    // -1兆を押しつけられるなら、わざと受ける
    if (gold.some(c => c.type === 'gDebt') && gold.length > power) return [];
    const cover = smallestCover(shields, power);
    if (cover) return cover.map(c => c.id);
    // 守りきれないときは、生き残れるか損が減るときだけ全部出す
    const left = power - powerOf(shields);
    return left < gold.length || power <= gold.length ? shields.map(c => c.id) : [];
  }

  function donate(view, { allowed }) {
    const worth = c => {
      const { kind, power } = CARDS[c.type];
      if (kind === 'gold') return value(c) < 0 ? -10 : 2 + value(c);
      return kind === 'defense' ? power * 2 : power * 1.5;
    };
    const cards = view.hand.filter(c => allowed.includes(c.id)).sort((a, b) => worth(a) - worth(b));
    return [cards[0].id];
  }

  return {
    decide(view, req) {
      if (req.type === 'turn') return turn(view, req);
      if (req.type === 'defend') return defend(view, req);
      if (req.type === 'appeal') return true;
      if (req.type === 'donate') return donate(view, req);
      return cheapFirst(view.hand.filter(c => isKind(c, 'gold'))).slice(0, req.n).map(c => c.id);
    },
  };
}
