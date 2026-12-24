// 争いのない世界（仮） ルールエンジン。DOM に触らない。ブラウザと Node のテストで共通。
// 判断は agents[seat].decide(view, request) に、演出は onEvent(event) に任せ、どちらも await する。

// 金額の単位は 1000万円（1億 = 10、-1兆 = -100000）
export const CARDS = {
  atk4: { kind: 'attack', power: 4, name: '攻撃 4', count: 3 },
  atk3: { kind: 'attack', power: 3, name: '攻撃 3', count: 3 },
  atk2: { kind: 'attack', power: 2, name: '攻撃 2', count: 5 },
  evNoWeapon: { kind: 'event', name: '武器の無い世界', count: 1, text: '全員の攻撃カードを没収して破棄する' },
  evDisaster: { kind: 'event', name: '天変地異', count: 1, text: '全員の1億円をお金の山札に戻す' },
  evNoHunger: { kind: 'event', name: '飢餓の無い世界', count: 1, text: '全員の5千万円をお金の山札に戻す' },
  evAlien: { kind: 'event', name: 'エイリアン襲撃', count: 1, text: '全員の守備カードを破棄する' },
  def3: { kind: 'defense', power: 3, name: '守備 3', count: 1 },
  def2: { kind: 'defense', power: 2, name: '守備 2', count: 4 },
  def1: { kind: 'defense', power: 1, name: '守備 1', count: 10 },
  g100: { kind: 'gold', value: 10, name: '1億円', count: 3 },
  g50: { kind: 'gold', value: 5, name: '5千万円', count: 6 },
  g10: { kind: 'gold', value: 1, name: '1千万円', count: 10 },
  // 特殊お金札。3種のうち1枚だけをランダムで入れる（合計50枚）
  gDebt: { kind: 'gold', value: -100000, name: '-1兆円', count: 0, special: true, text: '最後に持っていると -1兆円' },
  gOut: { kind: 'gold', value: -20, name: '非加盟国', count: 0, special: true, shield: true, text: '持っている間はイベント無効。最後に -2億円' },
  gOil: { kind: 'gold', value: 20, name: '非加盟国（油田有）', count: 0, special: true, shield: true, text: '持っている間はイベント無効。最後に +2億円' },
};
export const SPECIALS = ['gDebt', 'gOut', 'gOil'];
export const START_GOLD = 2;
export const DUEL_REMOVED_GOLD = 5; // 2人戦だけ、始める前にランダムで抜くお金カードの枚数

export const isKind = (card, kind) => CARDS[card.type].kind === kind;
export const powerOf = cards => cards.reduce((s, c) => s + CARDS[c.type].power, 0);
export const worthOf = cards => cards.reduce((s, c) => s + (CARDS[c.type].value || 0), 0);

// 手札を町の様子に置き換える。正確な枚数が分かるのは攻撃（兵隊の数）だけで、お金と守備は3段階
export function townOf(hand) {
  const count = kind => hand.filter(c => isKind(c, kind)).length;
  const money = count('gold'), defense = count('defense');
  return { money: money >= 6 ? 2 : money >= 3 ? 1 : 0, defense: defense >= 4 ? 2 : defense >= 2 ? 1 : 0, soldiers: count('attack') };
}

export function formatMoney(units) {
  if (units === 0) return '0円';
  const sign = units < 0 ? '-' : '';
  let man = Math.abs(units) * 1000, out = '';
  for (const [size, label] of [[1e8, '兆'], [1e4, '億'], [1, '万']]) {
    const n = Math.floor(man / size);
    if (n) { out += n + label; man -= n * size; }
  }
  return sign + out + '円';
}

export function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export function buildDecks(rng) {
  let id = 0;
  const decks = { attack: [], defense: [], gold: [] };
  const add = (type, n) => {
    const kind = CARDS[type].kind;
    for (let i = 0; i < n; i++) decks[kind === 'event' ? 'attack' : kind].push({ id: id++, type });
  };
  for (const type in CARDS) add(type, CARDS[type].count);
  add(SPECIALS[Math.floor(rng() * SPECIALS.length)], 1);
  for (const k in decks) shuffle(decks[k], rng);
  return decks;
}

/**
 * @param names  座席の名前（2〜4）
 * @param first  じゃんけんに勝った座席
 * @param appeal 案1（連続で攻撃されたときの募集）を使うか
 */
export async function playGame({ names, first = 0, agents, rng, appeal = true, onEvent = () => {} }) {
  const decks = buildDecks(rng);
  // 山札は混ぜてあるので、上から抜けばランダムになる。特殊お金札が抜けることもある
  const removed = names.length === 2 ? decks.gold.splice(0, DUEL_REMOVED_GOLD) : [];
  const discard = [];
  const players = names.map((name, seat) => ({ seat, name, hand: [], alive: true, hits: 0 }));
  const S = { players, decks, discard, removed, turn: 0, current: first, over: false };

  const gold = p => p.hand.filter(c => isKind(c, 'gold'));
  const living = () => players.filter(p => p.alive);
  const immune = p => p.hand.some(c => CARDS[c.type].shield);
  const emit = (type, data = {}) => onEvent({ type, ...data }, S);
  const remove = (p, cards) => { p.hand = p.hand.filter(c => !cards.includes(c)); };

  const viewFor = seat => ({
    seat,
    hand: [...players[seat].hand],
    players: players.map(p => ({
      // 相手について分かるのは、手札の合計枚数と町の様子だけ（CPU も人と同じ条件）
      seat: p.seat, name: p.name, alive: p.alive, cards: p.hand.length, town: townOf(p.hand),
    })),
    decks: { attack: decks.attack.length, defense: decks.defense.length, gold: decks.gold.length },
  });
  const ask = (p, request) => agents[p.seat].decide(viewFor(p.seat), request);

  // 判断の側（画面、AI）が返したカードを、そのまま信用しない
  const pick = (from, ids, { min = 0, max = from.length } = {}) => {
    const cards = [...new Set(ids)].map(id => from.find(c => c.id === id));
    if (cards.includes(undefined) || cards.length < min || cards.length > max) throw new Error('選べないカードが選ばれた');
    return cards;
  };

  async function checkOut() {
    for (const p of living()) {
      if (gold(p).length) continue;
      p.alive = false;
      discard.push(...p.hand);
      p.hand = [];
      await emit('out', { seat: p.seat });
    }
    if (living().length <= 1) S.over = true;
  }

  // 金カードを n 枚渡す。どれが渡るかはランダム。足りなければ全部
  async function handOver(from, to, n, reason) {
    const cards = shuffle(gold(from), rng).slice(0, n);
    remove(from, cards);
    to.hand.push(...cards);
    await emit('transfer', { from: from.seat, to: to.seat, cards, reason });
  }

  const EVENTS = {
    evNoWeapon: c => isKind(c, 'attack'),
    evAlien: c => isKind(c, 'defense'),
    evDisaster: c => c.type === 'g100',
    evNoHunger: c => c.type === 'g50',
  };
  async function runEvent(p, card) {
    const lost = [], shielded = [];
    for (const q of living()) {
      if (immune(q)) { shielded.push(q.seat); continue; }
      const cards = q.hand.filter(EVENTS[card.type]);
      remove(q, cards);
      lost.push({ seat: q.seat, cards });
      const back = cards.filter(c => isKind(c, 'gold'));
      decks.gold.push(...back);
      discard.push(...cards.filter(c => !back.includes(c)));
    }
    shuffle(decks.gold, rng);
    discard.push(card);
    await emit('event', { seat: p.seat, card, lost, shielded });
    await checkOut();
  }

  async function runAttack(p, card, target) {
    remove(p, [card]);
    discard.push(card);
    target.hits++;
    const power = CARDS[card.type].power;
    await emit('attack', { from: p.seat, to: target.seat, card });

    const helpers = living().filter(q => q !== p && q !== target && (gold(q).length > 1 || q.hand.length > 1));
    if (appeal && target.hits >= 2 && helpers.length && await ask(target, { type: 'appeal', from: p.seat, power })) {
      await emit('appeal', { seat: target.seat });
      for (const q of helpers) {
        // 最後のお金は出させない（募集で脱落させない）
        const allowed = q.hand.filter(c => !isKind(c, 'gold') || gold(q).length > 1);
        const [gift] = pick(allowed, await ask(q, { type: 'donate', to: target.seat, allowed: allowed.map(c => c.id) }), { min: 1, max: 1 });
        remove(q, [gift]);
        target.hand.push(gift);
        await emit('donate', { from: q.seat, to: target.seat, card: gift });
      }
    }

    const shields = target.hand.filter(c => isKind(c, 'defense'));
    const used = shields.length ? pick(shields, await ask(target, { type: 'defend', from: p.seat, power })) : [];
    remove(target, used);
    discard.push(...used);
    const net = power - powerOf(used);
    await emit('defend', { from: p.seat, to: target.seat, cards: used, power, net });
    if (net > 0) await handOver(target, p, net, 'attack');
    if (net < 0) await handOver(p, target, -net, 'counter');
    await checkOut();
  }

  for (const p of players) {
    p.hand.push(decks.defense.splice(decks.defense.findIndex(c => c.type === 'def1'), 1)[0]);
    for (let i = 0; i < START_GOLD; i++) p.hand.push(decks.gold.pop());
  }
  await emit('start', { first });

  while (!S.over) {
    const p = players[S.current];
    S.turn++;
    await emit('turn', { seat: p.seat });
    const can = {
      attack: decks.attack.length > 0,
      gold: true,
      // 最後の1枚を払うと0円で脱落なので、2枚以上あるときだけ引ける
      defense: decks.defense.length > 0 && gold(p).length >= 2,
      strike: p.hand.some(c => isKind(c, 'attack')),
    };
    const move = await ask(p, { type: 'turn', can });
    p.hits = 0;
    if (move.action === 'strike') {
      const [card] = pick(p.hand.filter(c => isKind(c, 'attack')), [move.card], { min: 1 });
      const target = players[move.target];
      if (!target?.alive || target === p) throw new Error('攻撃できない相手が選ばれた');
      await runAttack(p, card, target);
    } else {
      if (!can[move.action]) throw new Error('できない行動が選ばれた');
      if (move.action === 'defense') {
        const [fee] = pick(gold(p), [move.pay], { min: 1 });
        remove(p, [fee]);
        decks.gold.push(fee);
        shuffle(decks.gold, rng);
        await emit('pay', { seat: p.seat, card: fee });
      }
      const card = decks[move.action].pop();
      if (isKind(card, 'event')) {
        await runEvent(p, card);
      } else {
        p.hand.push(card);
        await emit('draw', { seat: p.seat, deck: move.action, card });
        if (!decks.gold.length) S.over = true;
      }
    }
    if (!S.over) do { S.current = (S.current + 1) % players.length; } while (!players[S.current].alive);
  }

  const alive = living();
  const best = Math.max(...alive.map(p => worthOf(p.hand)));
  const result = {
    reason: decks.gold.length ? 'survivor' : 'empty',
    turns: S.turn,
    winners: alive.filter(p => worthOf(p.hand) === best).map(p => p.seat),
    table: players.map(p => ({ seat: p.seat, name: p.name, alive: p.alive, gold: gold(p), worth: worthOf(p.hand) })),
  };
  await emit('end', { result });
  return result;
}
