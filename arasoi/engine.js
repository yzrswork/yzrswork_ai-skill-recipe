// 争いのない世界（仮） ルールエンジン。DOM に触らない。ブラウザと Node のテストで共通。
// createGame / stepGame は同期処理。判断待ちはすべて state に保存する。

// 金額の単位は 1000万円（1億 = 10、-1兆 = -100000）
export const CARDS = {
  atk4: { kind: 'attack', power: 4, name: '攻撃 4', count: 3 },
  atk3: { kind: 'attack', power: 3, name: '攻撃 3', count: 3 },
  atk2: { kind: 'attack', power: 2, name: '攻撃 2', count: 5 },
  evNoWeapon: { kind: 'event', name: '武器の無い世界', count: 1, text: '全員の攻撃カードを没収して破棄する' },
  evDisaster: { kind: 'event', name: '天変地異', count: 1, text: '全員の1億円をお金の山札に戻す' },
  evNoHunger: { kind: 'event', name: '飢餓の無い世界', count: 1, text: '全員の5千万円をお金の山札に戻す' },
  evAlien: { kind: 'event', name: 'エイリアン襲撃', count: 1, text: '全員の守備カードを破棄する' },
  def3: { kind: 'defense', power: 3, name: '守備 3', count: 2 },
  def2: { kind: 'defense', power: 2, name: '守備 2', count: 5 },
  def1: { kind: 'defense', power: 1, name: '守備 1', count: 8 },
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

// 乱数は2種類。種の形で決まり、どちらも同じ種なら同じ列になる。
// - 整数: Mulberry32（32ビット）。ローカル対戦、?seed=、テスト用。総当たりで種を当てられるので、他人との対局には使わない
// - 16進64文字: ChaCha20（256ビットの鍵）。ネット対戦用。手札や結果をいくら見ても、種も他人の手札も逆算できない
function mulberry(rng) {
  const a = (rng + 0x6d2b79f5) >>> 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return { rng: a, word: (t ^ (t >>> 14)) >>> 0 };
}

// RFC 8439 の ChaCha20 ブロック（nonce は 0）の先頭1語。1回の乱数に1ブロックを使う
function chachaWord(key, count) {
  const first = 0x61707865;
  const x = Uint32Array.of(first, 0x3320646e, 0x79622d32, 0x6b206574, ...key, count, 0, 0, 0);
  const mix = (a, b, c, d) => {
    for (const [r1, r2] of [[16, 12], [8, 7]]) {
      x[a] += x[b]; x[d] ^= x[a]; x[d] = x[d] << r1 | x[d] >>> 32 - r1;
      x[c] += x[d]; x[b] ^= x[c]; x[b] = x[b] << r2 | x[b] >>> 32 - r2;
    }
  };
  for (let i = 0; i < 10; i++) {
    mix(0, 4, 8, 12); mix(1, 5, 9, 13); mix(2, 6, 10, 14); mix(3, 7, 11, 15);
    mix(0, 5, 10, 15); mix(1, 6, 11, 12); mix(2, 7, 8, 13); mix(3, 4, 9, 14);
  }
  return (x[0] + first) >>> 0;
}

function initialRng(seed) {
  if (typeof seed !== 'string') return seed >>> 0;
  if (!/^[0-9a-f]{64}$/.test(seed)) throw new RangeError('種は16進64文字で渡してください');
  const bytes = Uint8Array.from(seed.match(/../g), hex => parseInt(hex, 16));
  const words = new DataView(bytes.buffer);
  return { key: Array.from({ length: 8 }, (_, i) => words.getUint32(i * 4, true)), count: 0 };
}

// rng は書き換えずに置き換える（copyState が浅く写した元の状態を変えないため）
function random(state) {
  const { rng } = state;
  if (typeof rng === 'number') {
    const next = mulberry(rng);
    state.rng = next.rng;
    return next.word / 4294967296;
  }
  state.rng = { key: rng.key, count: rng.count + 1 };
  return chachaWord(rng.key, rng.count) / 4294967296;
}

export function makeRng(seed) {
  const state = { rng: initialRng(seed) };
  return () => random(state);
}

function shuffle(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export function buildDecks(rng) {
  // 種類ごとの連番から札を特定できないよう、全種類を通して ID を混ぜる。
  const total = 1 + Object.values(CARDS).reduce((sum, c) => sum + c.count, 0);
  const ids = shuffle(Array.from({ length: total }, (_, i) => i), rng);
  const decks = { attack: [], defense: [], gold: [] };
  const add = (type, n) => {
    const kind = CARDS[type].kind;
    for (let i = 0; i < n; i++) decks[kind === 'event' ? 'attack' : kind].push({ id: ids.pop(), type });
  };
  for (const type in CARDS) add(type, CARDS[type].count);
  add(SPECIALS[Math.floor(rng() * SPECIALS.length)], 1);
  for (const k in decks) shuffle(decks[k], rng);
  return decks;
}

const RULES_VERSION = 2; // 1: 初版、2: 守備の内訳を変更
const gold = p => p.hand.filter(c => isKind(c, 'gold'));
const living = state => state.players.filter(p => p.alive);
const remove = (p, cards) => { p.hand = p.hand.filter(c => !cards.includes(c)); };

export function createGame({ names, first = 0, appeal = true, seed, startGold = START_GOLD }) {
  if (startGold !== 2 && startGold !== 3) throw new RangeError('はじめのお金は2枚か3枚です');
  if (names.length < 2 || names.length > 4 || !Number.isInteger(first) || first < 0 || first >= names.length) {
    throw new RangeError('人数または開始座席が不正です');
  }
  const state = {
    rulesVersion: RULES_VERSION, rng: initialRng(seed), appeal,
    players: names.map((name, seat) => ({ seat, name, hand: [], alive: true, hits: 0 })),
    decks: null, discard: [], removed: [], turn: 0, current: first, over: false,
    decisionId: 0, pending: null, attack: null, result: null,
  };
  state.decks = buildDecks(() => random(state));
  const { decks } = state;
  if (names.length === 2) state.removed = decks.gold.splice(0, DUEL_REMOVED_GOLD);
  for (const p of state.players) {
    p.hand.push(decks.defense.splice(decks.defense.findIndex(c => c.type === 'def1'), 1)[0]);
    for (let i = 0; i < startGold; i++) p.hand.push(decks.gold.pop());
  }
  return state;
}

// 配信用の情報は明示的に組み立てる。判断待ち（特に donate.allowed）は本人にだけ別送する。
export function viewFor({ players, decks, turn, current, over }, seat) {
  return {
    seat, turn, current, over,
    hand: players.find(p => p.seat === seat)?.hand.map(({ id, type }) => ({ id, type })) ?? [],
    players: players.map(p => ({
      seat: p.seat, name: p.name, alive: p.alive, cards: p.hand.length, town: townOf(p.hand),
    })),
    decks: { attack: decks.attack.length, defense: decks.defense.length, gold: decks.gold.length },
  };
}

const face = ({ type }) => ({ type });
export function eventFor(event, seat) {
  const { type, from, to, card, cards } = event;
  switch (type) {
    case 'start': return { type, first: event.first, removed: event.removed };
    case 'turn': case 'appeal': case 'out': return { type, seat: event.seat };
    case 'draw': case 'pay': {
      const out = { type, seat: event.seat, count: 1 };
      if (seat === event.seat) {
        out.card = face(card);
        if (type === 'draw') out.deck = event.deck;
      }
      return out;
    }
    case 'donate': {
      const out = { type, from, to, count: 1 };
      if (seat === from || seat === to) out.card = face(card);
      return out;
    }
    case 'transfer': {
      const out = { type, from, to, count: cards.length, reason: event.reason };
      if (seat === from || seat === to) out.cards = cards.map(face);
      return out;
    }
    // 無効にした国（非加盟国の持ち主）は、本人にだけ知らせる。ほかの人には「失ったカード0枚」の国と同じ形で届ける
    case 'event': return {
      type, seat: event.seat, card: face(card), shielded: event.shielded.filter(s => s === seat),
      lost: [...event.lost.map(l => ({ seat: l.seat, count: l.cards.length })), ...event.shielded.map(s => ({ seat: s, count: 0 }))]
        .sort((a, b) => a.seat - b.seat),
    };
    case 'attack': return { type, from, to, card: face(card) };
    case 'defend': return { type, from, to, cards: cards.map(face), power: event.power, net: event.net, paid: event.paid };
    case 'end': {
      const { reason, turns, winners, table } = event.result;
      return { type, result: {
        reason, turns, winners: [...winners],
        table: table.map(p => ({ seat: p.seat, name: p.name, alive: p.alive, gold: p.gold.map(face), worth: p.worth })),
      } };
    }
    default: throw new Error('未定義のイベント');
  }
}

function validAnswer(state, answer) {
  const { seat, request } = state.pending;
  const p = state.players[seat];
  const owns = (id, kind) => p.hand.some(c => c.id === id && isKind(c, kind));
  switch (request.type) {
    case 'turn': {
      if (typeof answer?.action !== 'string' || request.can[answer.action] !== true) return false;
      switch (answer.action) {
        case 'gold': case 'attack': return true;
        case 'defense': return owns(answer.pay, 'gold');
        case 'strike': return owns(answer.card, 'attack') && Number.isInteger(answer.target)
          && answer.target !== seat && state.players[answer.target]?.alive === true;
        default: return false;
      }
    }
    case 'appeal': return typeof answer === 'boolean';
    case 'donate': return Array.isArray(answer) && answer.length === 1 && request.allowed.includes(answer[0]);
    case 'defend': return Array.isArray(answer) && answer.length <= p.hand.length
      && new Set(answer).size === answer.length && [...answer].every(id => owns(id, 'defense'));
    default: return false;
  }
}

const EVENTS = {
  evNoWeapon: c => isKind(c, 'attack'),
  evAlien: c => isKind(c, 'defense'),
  evDisaster: c => c.type === 'g100',
  evNoHunger: c => c.type === 'g50',
};

function runEvent(state, card, emit) {
  const lost = [], shielded = [];
  for (const p of living(state)) {
    if (p.hand.some(c => CARDS[c.type].shield)) { shielded.push(p.seat); continue; }
    const cards = p.hand.filter(EVENTS[card.type]);
    remove(p, cards);
    lost.push({ seat: p.seat, cards });
    for (const c of cards) (isKind(c, 'gold') ? state.decks.gold : state.discard).push(c);
  }
  shuffle(state.decks.gold, () => random(state));
  state.discard.push(card);
  emit('event', { seat: state.current, card, lost, shielded });
}

function ask(state, seat, request) {
  state.pending = { decisionId: ++state.decisionId, seat, request };
}

function beginTurn(state, emit) {
  const { current, players, decks } = state;
  const p = players[current];
  state.turn++;
  emit('turn', { seat: current });
  ask(state, current, { type: 'turn', can: {
    attack: decks.attack.length > 0,
    gold: true,
    defense: decks.defense.length > 0 && gold(p).length >= 2,
    strike: p.hand.some(c => isKind(c, 'attack')),
  } });
}

function finishTurn(state, emit) {
  for (const p of living(state)) {
    if (gold(p).length) continue;
    p.alive = false;
    state.discard.push(...p.hand);
    p.hand = [];
    emit('out', { seat: p.seat });
  }
  const alive = living(state);
  if (alive.length > 1 && state.decks.gold.length) {
    do { state.current = (state.current + 1) % state.players.length; } while (!state.players[state.current].alive);
    return beginTurn(state, emit);
  }
  state.over = true;
  const best = Math.max(...alive.map(p => worthOf(p.hand)));
  state.result = {
    reason: state.decks.gold.length ? 'survivor' : 'empty',
    turns: state.turn,
    winners: alive.filter(p => worthOf(p.hand) === best).map(p => p.seat),
    table: state.players.map(p => ({ seat: p.seat, name: p.name, alive: p.alive, gold: gold(p), worth: worthOf(p.hand) })),
  };
  emit('end', { result: state.result });
}

function defend(state, ids, emit) {
  const { from, to, power } = state.attack;
  const target = state.players[to];
  const cards = ids.map(id => target.hand.find(c => c.id === id));
  remove(target, cards);
  state.discard.push(...cards);
  const net = power - powerOf(cards);
  const giver = net > 0 ? target : state.players[from];
  const receiver = net > 0 ? state.players[from] : target;
  const money = gold(giver);
  const paid = Math.min(money.length, Math.abs(net));
  emit('defend', { from, to, cards, power, net, paid });
  if (paid) {
    const moved = shuffle(money, () => random(state)).slice(0, paid);
    remove(giver, moved);
    receiver.hand.push(...moved);
    emit('transfer', { from: giver.seat, to: receiver.seat, cards: moved, reason: net > 0 ? 'attack' : 'counter' });
  }
  state.attack = null;
  finishTurn(state, emit);
}

// 募集の残りを座席順に処理し、全員が渡し終えた時点の手札で守備を判断する。
function continueAttack(state, emit) {
  const { from, to, power, helpers } = state.attack;
  if (helpers.length) {
    const p = state.players[helpers.shift()];
    const canPay = gold(p).length > 1;
    const allowed = p.hand.filter(c => canPay || !isKind(c, 'gold')).map(c => c.id);
    return ask(state, p.seat, { type: 'donate', to, allowed });
  }
  if (state.players[to].hand.some(c => isKind(c, 'defense'))) {
    return ask(state, to, { type: 'defend', from, power });
  }
  defend(state, [], emit);
}

function takeTurn(state, move, emit) {
  const { current: seat, players, decks } = state;
  const p = players[seat];
  p.hits = 0;
  if (move.action === 'strike') {
    const card = p.hand.find(c => c.id === move.card);
    remove(p, [card]);
    state.discard.push(card);
    const target = players[move.target];
    target.hits++;
    const power = CARDS[card.type].power;
    emit('attack', { from: seat, to: target.seat, card });
    const helpers = state.appeal && target.hits >= 2
      ? living(state).filter(q => q !== p && q !== target && q.hand.length > 1).map(q => q.seat) : [];
    state.attack = { from: seat, to: target.seat, power, helpers };
    if (helpers.length) return ask(state, target.seat, { type: 'appeal', from: seat, power });
    return continueAttack(state, emit);
  }
  if (move.action === 'defense') {
    const fee = p.hand.find(c => c.id === move.pay);
    remove(p, [fee]);
    decks.gold.push(fee);
    shuffle(decks.gold, () => random(state));
    emit('pay', { seat, card: fee });
  }
  const card = decks[move.action].pop();
  if (isKind(card, 'event')) runEvent(state, card, emit);
  else {
    p.hand.push(card);
    emit('draw', { seat, deck: move.action, card });
  }
  finishTurn(state, emit);
}

// 札自体は不変。手札・山札など、遷移中に書き換える入れ物だけを複製する。
function copyState(state) {
  const { decks, attack } = state;
  return {
    ...state, players: state.players.map(p => ({ ...p, hand: [...p.hand] })),
    decks: { attack: [...decks.attack], defense: [...decks.defense], gold: [...decks.gold] },
    discard: [...state.discard],
    attack: attack && { ...attack, helpers: [...attack.helpers] },
  };
}

// 初回だけ action なし。以降は { decisionId, seat, answer } を受け、次の判断か終局まで進む。
// snapshots はローカル演出用。通常の step ではイベントごとの盤面を保存しない。
export function stepGame(state, action, snapshots = null) {
  const { pending } = state;
  const reject = error => ({ state, events: [], pending, error });
  if (state.rulesVersion !== RULES_VERSION) return reject('rules_version');
  if (state.over) return reject('game_over');
  if (!pending) {
    if (action !== undefined) return reject('not_started');
  } else {
    if (action?.decisionId !== pending.decisionId || action.seat !== pending.seat) return reject('wrong_decision');
    if (!validAnswer(state, action.answer)) return reject('invalid_answer');
  }

  const next = copyState(state);
  next.pending = null;
  const events = [];
  const emit = (type, data) => {
    events.push({ type, ...data });
    snapshots?.push(copyState(next));
  };
  if (!pending) {
    emit('start', { first: next.current, removed: next.removed.length });
    beginTurn(next, emit);
  } else {
    const { seat, request } = pending;
    const { answer } = action;
    switch (request.type) {
      case 'turn': takeTurn(next, answer, emit); break;
      case 'appeal':
        if (answer) emit('appeal', { seat });
        else next.attack.helpers = [];
        continueAttack(next, emit);
        break;
      case 'donate': {
        const p = next.players[seat];
        const card = p.hand.find(c => c.id === answer[0]);
        remove(p, [card]);
        next.players[request.to].hand.push(card);
        emit('donate', { from: seat, to: request.to, card });
        continueAttack(next, emit);
        break;
      }
      case 'defend': defend(next, answer, emit); break;
    }
  }
  return { state: next, events, pending: next.pending };
}

// ローカル対戦用。onTrace はルール検査専用で、配信には使わない。
// 従来の rng 引数は初期シードの取得にだけ使い、対局中の CPU の消費量に依存しない。
export async function playGame({ names, first, appeal, seed, startGold, rng, agents, getSeat = () => null, onEvent, onTrace }) {
  if (seed === undefined && rng) seed = Math.floor(rng() * 4294967296);
  let state = createGame({ names, first, appeal, seed, startGold });
  let action;
  for (;;) {
    const snapshots = onEvent || onTrace ? [] : undefined;
    const step = stepGame(state, action, snapshots);
    if (step.error) throw new Error(step.error);
    state = step.state;
    for (const [i, event] of step.events.entries()) {
      if (onTrace) await onTrace(event, snapshots[i]);
      if (onEvent) {
        const seat = getSeat();
        await onEvent(eventFor(event, seat), viewFor(snapshots[i], seat));
      }
    }
    if (state.over) return eventFor(step.events.at(-1), null).result;
    const { seat, decisionId, request } = step.pending;
    const answer = await agents[seat].decide(viewFor(state, seat), structuredClone(request));
    action = { decisionId, seat, answer };
  }
}
