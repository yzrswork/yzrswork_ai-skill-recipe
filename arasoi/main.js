import { toggleCard, paymentPreview, defendResult } from './choices.js';
import { CARDS, SPECIALS, isKind, powerOf, worthOf, formatMoney, makeRng, playGame } from './engine.js';
import { makeCpu } from './cpu.js';
import { face, back } from './art.js';
import { SKY, SKY_GONE, makeTown, partyArt, townText } from './town.js';
import { makeFx } from './fx.js';
import { armsDrawn, isPeace, isSettled, watchPeace } from './peace.js';
import { setupOnline } from './online.js';

const $ = id => document.getElementById(id);
const REDUCED = matchMedia('(prefers-reduced-motion:reduce)').matches;
const KINDS = ['attack', 'defense', 'gold'];
const KIND_NAME = { attack: '攻撃', defense: '守備', gold: 'お金' };
const CPU_NAMES = ['ヒガシ国', 'ニシ国', 'ミナミ国'];
const LAST_GOLD = 3; // お金の山札がこの枚数以下になったら、終わりが近いと知らせる
const NEVER = new Promise(() => {});
const params = new URLSearchParams(location.search);
const seed = params.has('seed') ? Number(params.get('seed')) : null;

/* ---------- 設定 ---------- */
const KEY = 'arasoi-settings';
const opt = { total: 3, humans: 1, janken: false, appeal: true, sound: true, fast: false, gold: 2, tips: null };
// 初めての人にだけ、対局中にヒントを出す。tips は、もう出したヒント（null なら出さない）
try { if (!localStorage.getItem(KEY) && !localStorage.getItem('arasoi-streak')) opt.tips = {}; } catch { /* 同下 */ }
try { Object.assign(opt, JSON.parse(localStorage.getItem(KEY))); } catch { /* 保存できない環境では毎回初期値 */ }
const saveOpt = () => { try { localStorage.setItem(KEY, JSON.stringify(opt)); } catch { /* 同上 */ } };

/* ---------- 連勝（人間1人のときだけ。人数で難しさが違うので、人数ごとに数える） ---------- */
const STREAK_KEY = 'arasoi-streak';
let streaks = {};
try { streaks = JSON.parse(localStorage.getItem(STREAK_KEY)) || {}; } catch { /* 保存できない環境では、開いている間だけ数える */ }
const streakOf = total => streaks[total] || { now: 0, best: 0 };
function setStreak(total, now) {
  streaks[total] = { now, best: Math.max(now, streakOf(total).best) };
  try { localStorage.setItem(STREAK_KEY, JSON.stringify(streaks)); } catch { /* 同上 */ }
}

/* ---------- 音 ---------- */
let audio;
function beep(notes, type = 'triangle') {
  if (!opt.sound) return;
  try {
    audio ??= new AudioContext();
    audio.resume();
    notes.forEach(([freq, at, len]) => {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
      o.type = type; o.frequency.value = freq;
      g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len);
    });
  } catch { /* 音が出せなくても遊べる */ }
}
// 爆発の音。高いところを削った雑音
function noise(length, cutoff, volume) {
  if (!opt.sound || !audio) return;
  try {
    const buffer = audio.createBuffer(1, audio.sampleRate * length, audio.sampleRate), data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
    const source = audio.createBufferSource(), filter = audio.createBiquadFilter(), gain = audio.createGain();
    source.buffer = buffer; filter.type = 'lowpass'; filter.frequency.value = cutoff; gain.gain.value = volume;
    source.connect(filter).connect(gain).connect(audio.destination); source.start();
  } catch { /* 同上 */ }
}
const SFX = {
  shot: { 2: () => beep([[420, 0, .06], [620, .05, .08]]), 3: () => { beep([[120, 0, .18]], 'sawtooth'); noise(.16, 900, .25); }, 4: () => beep([[220, 0, .16], [330, .1, .16], [494, .2, .22]], 'sawtooth') },
  boom: { 2: () => beep([[190, 0, .09], [120, .05, .12]], 'square'), 3: () => { noise(.35, 700, .5); beep([[80, 0, .25]], 'sawtooth'); }, 4: () => { noise(.6, 480, .8); beep([[60, 0, .45], [45, .1, .4]], 'sawtooth'); } },
  cash: n => beep(Array.from({ length: Math.min(n, 6) }, (_, i) => [880 * 1.12 ** i, i * .07, .09])),
  draw: () => beep([[520, 0, .08]]),
  block: () => beep([[700, 0, .09], [940, .07, .14]]), event: () => beep([[330, 0, .2], [440, .13, .2], [587, .26, .4]]),
  coin: () => beep([[880, 0, .07], [1175, .07, .2]]), out: () => beep([[300, 0, .2], [220, .18, .4]]),
  turn: () => beep([[659, 0, .1], [784, .1, .1], [1047, .2, .3]]),
  win: () => beep([[523, 0, .2], [659, .15, .2], [784, .3, .5]]),
};

/* ---------- 部品 ---------- */
// 名前は他人が決めた文字列なので、HTML に混ぜない。tag で置き場所だけを書き、put が textContent で入れる
const tag = seat => `<bdi data-name="${seat}"></bdi>`;
function put(el, html, names = game?.S?.players.map(p => p.name)) {
  el.innerHTML = html;
  el.querySelectorAll('[data-name]').forEach(b => { b.textContent = names[b.dataset.name]; });
}
const cardHtml = type => `<div class="card ${CARDS[type].kind}">${face(type)}</div>`;
const backHtml = kind => `<div class="card back ${kind}">${back(kind)}</div>`;
const row = html => `<div class="row${html.length > 3 ? ' many' : ''}">${html.join('')}</div>`;
const sortHand = cards => [...cards].sort((a, b) => {
  const [x, y] = [CARDS[a.type], CARDS[b.type]];
  return KINDS.indexOf(x.kind) - KINDS.indexOf(y.kind) || (y.power ?? y.value) - (x.power ?? x.value) || (a.id ?? 0) - (b.id ?? 0);
});

/* ---------- 1局の状態。やめたら id が進み、古い対局は止まる ---------- */
let game = null, gameId = 0;
const guard = id => async promise => { const v = await promise; return id === gameId ? v : NEVER; };
const wait = ms => {
  const id = gameId;
  if (game?.skip) return Promise.resolve();
  return new Promise(r => {
    const done = () => { if (id === gameId) r(); };
    if (game) game.wake = done; // 早送りを押したら、待っている演出もすぐ終える
    setTimeout(done, ms * pace());
  });
};

const pace = () => (opt.fast ? .4 : 1) * (game?.hurry?.() ?? 1);
const fx = makeFx({ pace, still: REDUCED });
// 演出の途中で画面に触れたら、次へ進む
const skipStep = () => { fx.clear(); game?.wake?.(); };

function showScreen(name) {
  for (const id of ['title', 'net', 'lobby', 'table']) $(id).hidden = id !== name;
  if (name === 'table') $('guide').close(); // ロビーで読んでいる間に始まったとき
}
function cover(html, names, className = '') { $('cover').className = `overlay ${className}`; put($('cover'), `<div class="panel">${html}</div>`, names); $('cover').hidden = false; }
const uncover = () => { $('cover').hidden = true; };
const tap = (root, selector) => new Promise(resolve => {
  root.querySelectorAll(selector).forEach(b => b.addEventListener('click', () => resolve(b.dataset.v), { once: true }));
});

/* ---------- 描画 ---------- */
let ui = {};
let towns = [];
const townFor = seat => towns[seat] ??= makeTown(REDUCED);
// 対局の外（あそびかた、ルール、結果）で見せる町。townView で置き場所を書き、drawTowns が絵を入れる
const townView = t => `<span class="view" data-t='${JSON.stringify(t)}'></span>`;
function drawTowns(root) {
  root.querySelectorAll('.view[data-t]').forEach(el => {
    const t = JSON.parse(el.dataset.t), town = makeTown(true);
    town.update(t);
    el.style.background = SKY[t.money];
    el.replaceChildren(town.el);
  });
}
function resetBoard() { towns = []; $('rivals').dataset.key = ''; fx.clear(); }
// 枠は対局の初めに1回だけ作り、あとは中身だけを変える（作り直すと、町の動きが途切れる）
function buildBoard(S, me) {
  put($('rivals'), S.players.filter(p => p !== me).map(p => `<div class="rival" data-seat="${p.seat}">
    <span class="tag"><span class="nm">${tag(p.seat)}</span><span class="total"></span></span><span class="note" data-note="${p.seat}"></span></div>`).join(''));
  for (const el of $('rivals').children) el.append(townFor(el.dataset.seat).el);
  put($('mineHead'), `<span class="who"><span class="nm">${tag(me.seat)}</span><span class="note" data-note="${me.seat}"></span></span><span class="worth"></span>`);
  $('mineHead').querySelector('.worth').before(townFor(me.seat).el);
}
function render() {
  const { S } = game, me = S.players[game.view];
  const live = p => S.current === p.seat && !S.over;
  $('round').textContent = `${S.turn}手目`;
  const key = `${game.view}/${S.players.length}`;
  if ($('rivals').dataset.key !== key) { buildBoard(S, me); $('rivals').dataset.key = key; }
  // 守備の正確な枚数でポーズを変えるのは、自分のキャラだけ。相手は、町と同じ3段階のまま
  const myDefense = S.hand.filter(c => isKind(c, 'defense')).length;
  for (const p of S.players) townFor(p.seat).update(p.alive ? p.town : null, p === me ? myDefense : undefined);
  for (const el of $('rivals').children) {
    const p = S.players[el.dataset.seat];
    el.className = `rival${live(p) ? ' now' : ''}${p.alive ? '' : ' out'}`;
    el.style.background = p.alive ? SKY[p.town.money] : SKY_GONE;
    el.querySelector('.total').innerHTML = p.alive ? `<b>${p.cards}</b>枚` : '脱落';
  }
  $('decks').innerHTML = KINDS.map(k => {
    const n = S.decks[k], on = ui.can?.[k];
    const last = k === 'gold' && n > 0 && n <= LAST_GOLD; // お金の山札がなくなると終わるので、残りわずかを知らせる
    return `<button class="deck${last ? ' last' : ''}${on ? ' on' : ''}${n ? '' : ' empty'}${ui.lit === k && on ? ' lit' : ''}" data-deck="${k}" ${on ? '' : 'disabled'} aria-label="${KIND_NAME[k]}の山札 残り${n}枚${last ? '。なくなると終了' : ''}">
      ${backHtml(k)}<span class="n">${last ? `あと${n}枚で終了` : `${KIND_NAME[k]} ${n}`}</span></button>`;
  }).join('');
  $('yourTurn').hidden = !ui.can;
  $('mineHead').className = live(me) ? 'now' : '';
  $('mineHead').style.background = me.alive ? SKY[me.town.money] : SKY_GONE;
  $('mineHead').querySelector('.worth').textContent = me.alive ? formatMoney(worthOf(S.hand)) : '脱落';
  const hand = sortHand(S.hand), scroll = $('hand').scrollLeft;
  $('hand').innerHTML = hand.map(c => {
    const able = ui.pickable?.includes(c.id), sel = ui.selected?.includes(c.id);
    return `<button class="card ${CARDS[c.type].kind}${able ? ' can' : ui.pickable?.length ? ' dim' : ''}${sel ? ' sel' : ''}" data-card="${c.id}"
      aria-label="${CARDS[c.type].name}" aria-pressed="${!!sel}" ${able ? '' : 'disabled'}>${face(c.type)}</button>`;
  }).join('');
  // 枚数が増えたら重ねる。それでも入らなければ横に送れる
  const cw = $('hand').firstElementChild?.offsetWidth || 76, room = $('hand').clientWidth - 8;
  const gap = hand.length > 1 ? Math.min(6, Math.max(-.4 * cw, (room - cw * hand.length) / (hand.length - 1))) : 6;
  $('hand').style.setProperty('--gap', `${gap}px`);
  $('hand').scrollLeft = scroll;
  markMore();
  if (!game.local && !me.alive && !S.over && !$('watch')) $('acts').innerHTML = '<p id="watch">観戦中。終わったら、同じメンバーでもう一回遊べる</p>';
  // 人間が全員脱落したら、残りは CPU どうし。結果まで飛ばせる
  if (game.local && !game.skip && !S.over && !$('skip') && S.players.slice(0, game.humans).every(p => !p.alive)) {
    $('acts').innerHTML = '<button class="btn main" id="skip">結果まで早送り</button>';
    $('skip').onclick = () => { game.skip = true; $('acts').innerHTML = ''; game.wake?.(); };
  }
  game.onRender?.();
}
// 手札が横にはみ出しているとき、続きがある側に印を出す
function markMore() {
  const el = $('hand'), left = el.scrollLeft, over = el.scrollWidth - el.clientWidth;
  $('mine').classList.toggle('moreLeft', left > 4);
  $('mine').classList.toggle('moreRight', over - left > 4);
}
const say = text => { $('log').textContent = text; };
// battle は、町が隠れないよう、真ん中の山札の場所だけに出す
function stage(html, className = '') {
  $('stage').hidden = false;
  $('stage').className = className;
  put($('stage'), html);
}
const unstage = () => { $('stage').hidden = true; };

async function fly(html, from, to) {
  if (REDUCED || !from || !to) return;
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'fly'; el.innerHTML = html;
  el.style.left = `${a.left}px`; el.style.top = `${a.top}px`;
  document.body.append(el);
  el.getBoundingClientRect();
  el.style.transform = `translate(${b.left + b.width / 2 - a.left - 38}px,${b.top + b.height / 2 - a.top - 54}px) scale(.6)`;
  el.style.opacity = '.4';
  await wait(420);
  el.remove();
}
const seatEl = seat => seat === game.view ? $('mine') : document.querySelector(`.rival[data-seat="${seat}"]`);
const townEl = seat => seat === game.view ? $('mineHead') : seatEl(seat);
const deckEl = kind => document.querySelector(`.deck[data-deck="${kind}"] .card`);

/* ---------- 演出 ---------- */
const nm = seat => game.S.players[seat].name; // textContent に入れる文だけで使う。HTML には tag を使う
const mine = seat => seat === game.view;
/* これまでの記録。1台を回す対戦でも同じものを見せるので、全員に公開された情報だけを残す */
const PAST = 20;
function keepPast(e) {
  const past = game.past ??= [], last = past.at(-1);
  const add = (html, type = e.type) => { past.push({ type, html }); if (past.length > PAST) past.shift(); };
  switch (e.type) {
    case 'pay': add(`${tag(e.seat)}がお金を1枚払い、守備を引いた`); break;
    case 'draw': if (last?.type !== 'pay') add(`${tag(e.seat)}がカードを1枚引いた`); else last.type = 'draw'; break;
    case 'event': {
      const lost = e.lost.filter(l => l.count).map(l => `${tag(l.seat)} -${l.count}枚`);
      add(`${tag(e.seat)}が「${CARDS[e.card.type].name}」を引いた<small>${lost.join('、') || '影響なし'}</small>`); break;
    }
    case 'attack': add(`${tag(e.from)}が${tag(e.to)}に攻撃${CARDS[e.card.type].power}を使った`); break;
    case 'appeal': add(`${tag(e.seat)}が募集をかけた`); break;
    case 'donate': add(`${tag(e.from)}が${tag(e.to)}にカードを1枚渡した`); break;
    case 'defend': {
      const moved = e.net > 0 ? `${tag(e.to)}がお金を${e.paid}枚渡した` : e.net < 0 ? `返り討ち。${tag(e.from)}がお金を${e.paid}枚渡した` : 'ぴったり防いだ';
      add(`${tag(e.to)}は${e.cards.length ? `守備${powerOf(e.cards)}` : '守備なし'}<small>${moved}</small>`); break;
    }
    case 'out': add(`${tag(e.seat)}が脱落`); break;
    default: return;
  }
  if ($('past').open) drawPast();
}
function drawPast() {
  const past = game?.past ?? [];
  put($('past').querySelector('ol'), past.length ? past.map(p => `<li class="${p.type}">${p.html}</li>`).reverse().join('') : '<li>まだ何も起きていない</li>');
}
// 結果画面に出す、一番の見せ場。1人で見ている画面では、自分の分を先に選ぶ
function record(e) {
  keepPast(e);
  watchPeace(game.seen, e);
  const add = (score, seat, text) => {
    const point = score + (game.humans === 1 && mine(seat) ? 1000 : 0);
    if (point > (game.best?.point ?? 0)) game.best = { point, seat, text };
  };
  if (e.type === 'defend') {
    game.hit = e.net > 0 ? e : null;
    if (e.net < 0) add(60 + powerOf(e.cards), e.to, `守備${powerOf(e.cards)}で、攻撃${e.power}を返り討ち！`);
    else if (!e.net) add(20 + e.power, e.to, `攻撃${e.power}をぴったり防いだ`);
    else if (e.paid) add(30 + 5 * e.paid, e.from, `攻撃${e.power}で、お金カードを${e.paid}枚うばった`);
  } else if (e.type === 'out' && game.hit?.to === e.seat) add(80, game.hit.from, `攻撃${game.hit.power}で、とどめを刺した！`);
  else if (e.type === 'event') for (const seat of e.shielded.filter(mine)) add(25, seat, `非加盟国の力で「${CARDS[e.card.type].name}」を無効にした`);
  else if (e.type === 'turn') game.hit = null;
}
async function onEvent(e, S) {
  game.S = S;
  ui = {};
  record(e);
  document.querySelector('.aimed')?.classList.remove('aimed');
  if (game.skip && e.type !== 'end') return;
  switch (e.type) {
    case 'start':
      render(); say(`${e.removed ? `お金カード${e.removed}枚を抜いた。` : ''}${nm(e.first)}からスタート`);
      stage(`<h2>${tag(e.first)}からスタート</h2>${e.removed ? `<p>お金カードを${e.removed}枚抜いた</p>` : ''}`);
      return wait(e.removed ? 1300 : 900);
    case 'turn':
      unstage(); render(); $('prompt').textContent = `${nm(e.seat)}の番`;
      return wait(mine(e.seat) ? 0 : 450);
    case 'pay':
      SFX.coin(); say(`${nm(e.seat)}がお金を1枚払った`);
      fx.cash(townEl(e.seat), deckEl('gold'), 1); render(); return wait(220);
    case 'draw':
      SFX.draw();
      if (!mine(e.seat)) {
        say(`${nm(e.seat)}がカードを1枚引いた`); render(); return wait(350);
      }
      say(`${nm(e.seat)}が${KIND_NAME[e.deck]}カードを引いた`);
      await fly(backHtml(e.deck), deckEl(e.deck), seatEl(e.seat)); render();
      stage(`<div class="flip">${cardHtml(e.card.type)}</div><p>${CARDS[e.card.type].text || `${CARDS[e.card.type].name}を引いた`}</p>`);
      if (game.humans > 1) return confirm('次の人へ');
      return wait(CARDS[e.card.type].special ? 2200 : 900);
    case 'event': {
      SFX.event(); render();
      const hit = e.lost.filter(l => l.count).map(l => `${tag(l.seat)} -${l.count}枚`);
      // 無効にしたことは本人にだけ見せる。持ち主が分かってしまうため（更新前の部屋サーバーは全員分を送ってくる）
      const safe = e.shielded.filter(mine).map(s => `${tag(s)}は非加盟国なので無効`);
      say(`${nm(e.seat)}が「${CARDS[e.card.type].name}」を引いた`);
      stage(`${cardHtml(e.card.type)}<div><h2>${CARDS[e.card.type].text}</h2><p>${[...hit, ...safe].join(' / ') || '影響なし'}</p></div>`, 'hot side');
      for (const l of e.lost) if (l.count) fx.boom(townEl(l.seat), 3);
      return game.humans > 1 && mine(e.seat) ? confirm('次へ') : wait(2200);
    }
    // 攻撃から決着までは、守備を選ぶ時間を除いて2.5秒に収める（550 + 400 + 650 + 800）
    case 'attack': {
      const { power } = CARDS[e.card.type];
      SFX.shot[power](); render(); say(`${nm(e.from)}が${nm(e.to)}を攻撃`);
      game.strike = e.card.type;
      townEl(e.to)?.classList.add('aimed');
      stage(`<h2>${tag(e.from)} → ${tag(e.to)}</h2>${row([cardHtml(e.card.type)])}<p>攻撃 ${power}</p>`, 'hot battle');
      return wait(550);
    }
    case 'appeal':
      say(`${nm(e.seat)}が募集をかけた`); return wait(700);
    case 'donate':
      say(`${nm(e.from)}が${nm(e.to)}に1枚渡した`);
      // 種類が分かるのは、渡した人ともらった人だけ
      if (mine(e.from) || mine(e.to)) await fly(backHtml(CARDS[e.card.type].kind), seatEl(e.from), seatEl(e.to));
      render(); return wait(200);
    case 'defend': {
      const used = powerOf(e.cards), paid = e.paid, from = townEl(e.from), to = townEl(e.to);
      const text = name => e.net > 0 ? `${name(e.to)}はお金を${paid}枚わたす` : e.net < 0 ? `返り討ち！ ${name(e.from)}がお金を${paid}枚わたす` : 'ぴったり防いだ';
      const strike = game.strike ?? `atk${e.power}`; // 攻撃を見ていない（つなぎ直した直後）なら、威力から決める
      const { power } = CARDS[strike];
      if (e.cards.length) fx.wall(to);
      fx.shoot(from, to, power, 400);
      await wait(400);
      render();
      if (e.net > 0) { SFX.boom[power](); fx.boom(to, power); fx.shake(to, 2 * power); if (power > 2) fx.shake($('table'), power === 4 ? 6 : 2); }
      else {
        SFX.block();
        if (e.net < 0) { fx.shoot(to, from, power, 300); setTimeout(() => { if (from.isConnected && !game?.skip) fx.boom(from, 2); }, 300 * pace()); } else fx.boom(to, 2);
      }
      stage(`<h2>攻撃 ${e.power} 対 守備 ${used}</h2>${row([cardHtml(strike), '<span class="vs">対</span>', ...(e.cards.length ? e.cards.map(c => cardHtml(c.type)) : ['<span class="vs">守備なし</span>'])])}<p>${text(tag)}</p>`, 'hot battle');
      say(text(nm)); return wait(650);
    }
    case 'transfer': {
      if (!e.count) return;
      const open = mine(e.from) || mine(e.to);
      const text = name => `${name(e.from)} → ${name(e.to)} お金${e.count}枚`;
      SFX.cash(e.count); fx.cash(townEl(e.from), townEl(e.to), e.count);
      say(text(nm));
      stage(`<h2>${text(tag)}</h2>${row(open ? e.cards.map(c => cardHtml(c.type)) : Array(e.count).fill(backHtml('gold')))}`, 'battle');
      await wait(340); render();
      return wait(460);
    }
    case 'out':
      SFX.out(); render(); say(`${nm(e.seat)}はお金がなくなって脱落`);
      fx.boom(townEl(e.seat), 4); fx.shake(townEl(e.seat), 5);
      stage(`<h2>${tag(e.seat)} 脱落</h2><p>お金カードが0枚になった</p>`, 'hot battle');
      return wait(1200);
    case 'end':
      unstage(); render(); return wait(500);
  }
}
async function confirm(label) {
  $('acts').innerHTML = `<button class="btn main">${label}</button>`;
  await Promise.race([tap($('acts'), 'button'), new Promise(r => { $('stage').onclick = r; })]);
  $('stage').onclick = null;
  $('acts').innerHTML = '';
}

/* ---------- 初めての人へのヒント。場面ごとに1回だけ、いつもの案内の代わりに出す ---------- */
const TIPS = {
  gold: '一番お金を集めた国の勝ち！ まずは「お金」を引こう。0枚になると脱落',
  strike: '攻撃カードがある！ タップすると、ねらう国をえらべる。山札を引いてもいい',
  target: 'ねらう国をタップ。ミサイルがなく、おびえている国は、守りがうすい',
  defense: 'お金カードを1枚払うと「守備」を引ける。持っておくと、攻撃されたときに守れる',
  attack: '「攻撃」の山札も引ける。攻撃カードのほかに、イベントも入っている',
  defend: '攻撃された！ 守備カードをえらんで守ろう。足りない数だけ、お金カードを渡す',
  bare: '攻撃された！ 守備カードがないので、攻撃の数だけお金カードを渡す',
  appeal: '連続で攻撃された！ 募集すると、攻撃した国以外からカードを1枚ずつもらえる',
};
function tip(key) {
  if (!opt.tips || opt.tips[key] || game.humans > 1) return '';
  opt.tips[key] = true; saveOpt();
  return TIPS[key];
}
const showTip = text => { $('tip').textContent = text; $('tip').hidden = !text; };

/* ---------- 人の操作 ---------- */
// 手札から選ぶ
function choose({ prompt, cards, min, max = min, label }) {
  return new Promise(resolve => {
    let selected = [];
    const done = v => { ui = {}; $('prompt').textContent = ''; $('acts').innerHTML = ''; $('hand').onclick = null; render(); resolve(v); };
    ui = { pickable: cards.map(c => c.id), selected: [] };
    render();
    $('prompt').textContent = prompt;
    $('acts').innerHTML = '<button class="btn main" data-ok></button>';
    const ok = $('acts').querySelector('[data-ok]');
    const update = () => {
      ok.disabled = selected.length < min;
      ok.innerHTML = label(cards.filter(c => selected.includes(c.id)));
    };
    ok.onclick = () => done(selected);
    $('hand').onclick = ev => {
      const card = ev.target.closest('[data-card]:not(:disabled)');
      if (!card) return;
      selected = toggleCard(selected, Number(card.dataset.card), max);
      ui.selected = selected;
      // ボタンを作り直さず、フォーカスと手札のスクロール位置を保つ
      for (const button of $('hand').querySelectorAll('[data-card]')) {
        const pressed = selected.includes(Number(button.dataset.card));
        button.classList.toggle('sel', pressed);
        button.setAttribute('aria-pressed', pressed);
      }
      update();
    };
    update();
  });
}

function chooseMove(view, can) {
  return new Promise(resolve => {
    const attacks = view.hand.filter(c => isKind(c, 'attack'));
    const gold = view.hand.filter(c => isKind(c, 'gold')).length;
    const hint = (attacks.length && tip('strike')) || tip('gold') || (can.defense && gold > 2 && tip('defense')) || (can.attack && tip('attack')) || '';
    let card = null, aim = null;
    const done = v => { ui = {}; closeSheet(); $('hand').onclick = $('decks').onclick = null; $('prompt').textContent = ''; $('acts').innerHTML = ''; render(); resolve(v); };
    const draw = () => {
      // ねらう相手を選ぶ間も、守備の山札だけは明るく残し、そのまま切り替えられる
      ui = card === null ? { can, pickable: attacks.map(c => c.id) } : { can: { defense: can.defense }, selected: [card.id], lit: 'defense' };
      render();
      showTip(hint);
      $('prompt').textContent = `山札を1枚引く${attacks.length ? '、または攻撃カードをえらぶ' : ''}${can.defense ? '' : '（守備を引くにはお金2枚以上）'}`;
    };
    const back = () => { card = null; closeSheet(); draw(); };
    $('hand').onclick = ev => {
      const id = Number(ev.target.closest('[data-card]:not(:disabled)')?.dataset.card ?? NaN);
      if (Number.isNaN(id)) return;
      card = attacks.find(c => c.id === id);
      aim ??= tip('target');
      draw();
      openTargets(view, card, aim, { back, pick: target => done({ action: 'strike', card: card.id, target }) });
    };
    $('decks').onclick = ev => {
      const el = ev.target.closest('.deck:not(:disabled)');
      if (el && sheetReady()) done({ action: el.dataset.deck });
    };
    draw();
  });
}

/* 選ぶものを指の近くに並べる、下から出る板。「もどる」か、外側の暗いところで戻る */
let sheetAt = 0;
// 開いた直後の押しっぱなしや2度押しで、選んだり戻ったりしない
const sheetReady = () => $('sheet').hidden || performance.now() - sheetAt > 350;
function openSheet(label, html, { back, click }) {
  put($('sheet'), html);
  $('sheet').setAttribute('aria-label', label);
  $('shade').hidden = $('sheet').hidden = false;
  $('sheet').scrollTop = 0;
  sheetAt = performance.now();
  $('shade').onclick = () => { if (sheetReady()) back(); };
  $('sheet').onclick = ev => {
    const el = ev.target.closest('button:not(:disabled)');
    if (!el || !sheetReady()) return;
    if (el.matches('[data-back]')) back(); else click(el);
  };
  $('sheet').onkeydown = ev => { if (ev.key === 'Escape') back(); };
  $('sheet').focus({ preventScroll: true });
  game.onRender?.(); // ネット対戦の残り時間を、すぐ入れる
}
function closeSheet() {
  $('shade').hidden = $('sheet').hidden = true;
  $('sheet').innerHTML = '';
}
const sheetHead = (view, title, sub, card = '') => `<div class="head">${card}<p>${title}<small role="status">${sub}</small></p><span class="note" data-note="${view.seat}"></span></div>`;

function openTargets(view, card, aim, { back, pick }) {
  const rivals = view.players.filter(p => p.seat !== view.seat && p.alive);
  openSheet('攻撃する相手をえらぶ', `${sheetHead(view, 'この攻撃で、だれをねらう？', '相手を押すと攻撃する', cardHtml(card.type))}
    ${aim ? `<p class="tip">${aim}</p>` : ''}
    <div class="targets">${rivals.map(p => `<button class="rival" data-seat="${p.seat}" style="background:${SKY[p.town.money]}">
      <span class="tag"><span class="nm">${tag(p.seat)}</span><span class="total"><b>${p.cards}</b>枚</span></span></button>`).join('')}</div>
    <button class="btn" data-back>もどる</button>`, { back, click: el => pick(Number(el.dataset.seat)) });
  rivals.forEach((p, i) => {
    const town = makeTown(true);
    town.update(p.town);
    $('sheet').querySelectorAll('.rival')[i].append(town.el);
  });
}

// 守備を引くときに払うお金。同じ種類は1つにまとめる。戻ったら null
function choosePay(view) {
  return new Promise(resolve => {
    const types = new Map();
    for (const c of sortHand(view.hand.filter(c => isKind(c, 'gold')))) types.set(c.type, [...(types.get(c.type) || []), c]);
    const done = v => { closeSheet(); resolve(v); };
    let picked = null;
    openSheet('払うお金カードをえらぶ', `${sheetHead(view, '払うお金カードを1枚えらぶ', '金額に関係なく、守備を1枚引ける')}
      <div class="pays">${[...types].map(([type, cards]) => `<button class="card gold" data-type="${type}" aria-pressed="false" aria-label="${CARDS[type].name} ${cards.length}枚">${face(type)}</button>${cards.length > 1 ? `<b class="count">×${cards.length}</b>` : ''}`).map(html => `<div>${html}</div>`).join('')}</div>
      <div class="pair"><button class="btn" data-back>もどる</button><button class="btn main" data-ok disabled>払って守備を引く</button></div>`, {
      back: () => done(null),
      click: el => {
        if (el.matches('[data-ok]')) return done(types.get(picked)[0].id);
        picked = el.dataset.type;
        for (const b of $('sheet').querySelectorAll('.card')) {
          b.classList.toggle('sel', b === el);
          b.setAttribute('aria-pressed', b === el);
        }
        $('sheet').querySelector('.head small').textContent = paymentPreview(view.hand, types.get(picked)[0]);
        $('sheet').querySelector('[data-ok]').disabled = false;
      },
    });
  });
}

async function handOverPhone(view) {
  const { seat } = view;
  if (game.humans < 2 || game.holder === seat) return;
  cover(`<p>スマホを渡してね</p><h2>${tag(seat)}さん</h2><p>ほかの人は見ないでね</p><button class="btn main" data-v="ok">手札を見る</button>`);
  await tap($('cover'), '[data-v]');
  game.holder = game.view = seat;
  game.S = view;
  render(); uncover();
}

const human = {
  async decide(view, req) {
    await handOverPhone(view);
    if (game.humans === 1) SFX.turn();
    const answer = await askHuman(view, req);
    showTip('');
    return answer;
  },
};
async function askHuman(view, req) {
  if (req.type === 'turn') {
    for (;;) {
      const move = await chooseMove(view, req.can);
      showTip('');
      if (move.action !== 'defense') return move;
      const pay = await choosePay(view);
      if (pay !== null) return { action: 'defense', pay };
    }
  }
  if (req.type === 'defend') {
    showTip(tip(view.hand.some(c => isKind(c, 'defense')) ? 'defend' : 'bare'));
    return choose({ prompt: `${nm(req.from)}から攻撃 ${req.power}。守備は何枚でも選べる`, cards: view.hand.filter(c => isKind(c, 'defense')), min: 0, max: Infinity,
      label: s => `${s.length ? `守備 ${powerOf(s)} で守る` : '守らない'}<small>${defendResult(view, req.power - powerOf(s))}</small>` });
  }
  if (req.type === 'donate') {
    return choose({ prompt: `${nm(req.to)}が募集中。1枚わたす`, cards: view.hand.filter(c => req.allowed.includes(c.id)), min: 1, label: ([card]) => card ? `「${CARDS[card.type].name}」を渡す` : 'カードをえらぶ' });
  }
  // appeal
  showTip(tip('appeal'));
  $('prompt').textContent = '連続で攻撃された！ 攻撃した人以外から1枚ずつ募集できる';
  $('acts').innerHTML = '<button class="btn" data-v="">しない</button><button class="btn main" data-v="1">募集する</button>';
  const yes = await tap($('acts'), '[data-v]');
  $('prompt').textContent = ''; $('acts').innerHTML = '';
  return !!yes;
}

/* ---------- 進行 ---------- */
const HANDS = ['グー', 'チョキ', 'パー'];
async function janken(names, humans, rng, keep) {
  if (humans > 1) {
    cover(`<h2>みんなでじゃんけん</h2><p>勝った人をえらぶ。その人から時計回り</p>${names.map((_, i) => `<button class="btn" data-v="${i}">${tag(i)}</button>`).join('')}`, names);
    return Number(await keep(tap($('cover'), '[data-v]')));
  }
  let left = names.map((_, i) => i), head = '勝った人からはじまる';
  while (left.length > 1) {
    let my = null;
    if (left[0] === 0) {
      cover(`<h2>じゃんけん</h2><p>${head}</p><div class="hands">${HANDS.map((h, i) => `<button class="btn" data-v="${i}">${h}</button>`).join('')}</div>`);
      my = Number(await keep(tap($('cover'), '[data-v]')));
    }
    const hands = left.map(i => i === 0 ? my : Math.floor(rng() * 3));
    const kinds = [...new Set(hands)];
    // グー0 チョキ1 パー2。x は x+1 に勝つ
    const win = kinds.length === 2 ? ((kinds[0] + 1) % 3 === kinds[1] ? kinds[0] : kinds[1]) : null;
    const shown = left.map((i, k) => `${tag(i)}: ${HANDS[hands[k]]}`).join('<br>');
    if (win !== null) left = left.filter((_, k) => hands[k] === win);
    head = win === null ? 'あいこ。もう一回' : '勝った人どうしでもう一回';
    cover(`<h2>${left.length > 1 ? head : `${tag(left[0])}から！`}</h2><p>${shown}</p>`, names);
    await keep(wait(1300));
  }
  return left[0];
}

async function start() {
  const id = ++gameId, keep = guard(id);
  const total = opt.total, humans = Math.min(opt.humans, total);
  const gameSeed = seed ?? crypto.getRandomValues(new Uint32Array(1))[0];
  const rng = makeRng(gameSeed ^ 0x9e3779b9);
  const names = Array.from({ length: total }, (_, i) => i < humans ? (humans > 1 ? `プレイヤー${i + 1}` : 'あなた') : CPU_NAMES[i - humans]);
  const first = opt.janken ? await janken(names, humans, rng, keep) : Math.floor(rng() * total);
  uncover(); unstage(); resetBoard();
  $('acts').innerHTML = ''; $('prompt').textContent = ''; showTip('');
  const opener = first < humans ? first : 0;
  game = { local: true, humans, view: opener, holder: null, S: null, seen: {} };
  showScreen('table');
  if (humans > 1) cover('');
  const cpu = makeCpu(rng);
  const agents = names.map((_, i) => ({ decide: (view, req) => keep((i < humans ? human : cpu).decide(view, req)) }));
  const result = await playGame({
    names, first, agents, seed: gameSeed, appeal: opt.appeal, startGold: opt.gold, getSeat: () => game.view,
    onEvent: async (e, S) => {
      if (id !== gameId) return NEVER;
      if (e.type === 'start') { game.S = S; await keep(handOverPhone(S)); }
      return keep(onEvent(e, S));
    },
  });
  if (id !== gameId) return;
  let streak = '';
  if (humans === 1) {
    const { now, best } = streakOf(total), won = result.winners.includes(0);
    // 同点は途切れさせず、増やしもしない
    if (won && result.winners.length === 1) {
      setStreak(total, now + 1);
      streak = `${total}人戦 ${now + 1}連勝中！${now + 1 > best && best ? ' 新記録！' : ''}`;
    } else if (won) streak = `${total}人戦 ${now}連勝のまま`;
    else { setStreak(total, 0); streak = now ? `${total}人戦の連勝は${now}でストップ` : ''; }
    if (streak) streak += `<small>最高 ${streakOf(total).best}連勝</small>`;
  }
  const peace = humans === total && isPeace(result, opt.gold);
  showResult(result, { streak, peace, settled: isSettled(result, game.seen), view: game.S }, [['again', 'もう一度'], ['title', 'タイトルへ']], v => v === 'again' ? start() : toTitle());
}

// view は終局の盤面。ネット対戦で、いない間に終わっていたら無い
function showResult({ winners, reason, table }, { streak = '', peace = false, settled = false, view = null }, choices, next) {
  const foot = `<div class="foot">${choices.map(([v, label], i) => `<button class="btn${i ? '' : ' main'}" data-v="${v}">${label}</button>`).join('')}</div>`;
  if (peace) {
    SFX.win();
    // 題名から（仮）が取れてから、見張りたちの昼寝が出る。待たせないよう、ボタンは最初から押せる
    cover(`<div class="body peace"><h2>争いのない世界<span class="kari" aria-hidden="true">（仮）</span></h2>
      <div class="after">${partyArt(table.length)}<ul>${table.map(p => `<li>${tag(p.seat)}</li>`).join('')}</ul>
      <p class="praise">あなた達は凄い！！</p><p>kill me Elkとyzrsworkから感謝を！</p></div></div>${foot}`, table.map(p => p.name), 'result');
    // 「動きを減らす」設定では CSS の動きが全部止まるので、落とさずに消す
    const kari = $('cover').querySelector('.kari');
    if (REDUCED) setTimeout(() => { kari.style.visibility = 'hidden'; }, 1300);
    tap($('cover'), '[data-v]').then(next);
    return;
  }
  const names = winners.map(tag);
  if (winners.length) SFX.win();
  const head = settled ? '平和に解決した！' : !names.length ? '全員脱落。勝者なし' : names.length > 1 ? `${names.join('と')}が同点で勝ち` : `${names[0]}の勝ち！`;
  const order = [...table].sort((a, b) => b.alive - a.alive || b.worth - a.worth);
  cover(`<div class="body"><h2>${head}</h2>${view && winners.length ? `<div class="won">${winners.map(w => townView(view.players[w].town)).join('')}</div>` : ''}${streak ? `<p class="streak">${streak}</p>` : ''}<p>${reason === 'empty' ? 'お金の山札がなくなって終了' : '最後まで残って終了'}${view ? `<br>攻撃と守備の山札から引いたカード ${armsDrawn(view)}枚` : ''}</p>
    ${game?.best ? `<p class="best"><small>一番の見せ場</small>${tag(game.best.seat)}が${game.best.text}</p>` : ''}
    <ol class="rank">${order.map(p => `<li class="${winners.includes(p.seat) ? 'win' : ''}"><div class="top"><span>${tag(p.seat)}</span><span>${p.alive ? formatMoney(p.worth) : '脱落'}</span></div>
      ${p.gold.length ? `<div class="row">${sortHand(p.gold).map(c => cardHtml(c.type)).join('')}</div>` : ''}</li>`).join('')}</ol></div>
    ${foot}`, table.map(p => p.name), 'result');
  drawTowns($('cover'));
  tap($('cover'), '[data-v]').then(next);
}

function stopGame() { gameId++; ui = {}; document.querySelectorAll('.fly').forEach(el => el.remove()); uncover(); unstage(); closeSheet(); $('past').close(); resetBoard(); }
function toTitle() { stopGame(); showScreen('title'); drawSetup(); }

/* ---------- ネット対戦に貸す盤面。進行はサーバーが決め、ここは描くことと聞くことだけをする ---------- */
const table = {
  // 盤面を開き直す。前の演出と判断待ちは、ここで止まる
  // best、past、seen は、つなぎ直しても見せ場と記録を忘れないため。fresh なら新しい対局。log はサーバーに残っている、ここまでの出来事
  open(view, { fresh, log = [], ...hooks }) {
    const { best, past, seen = {} } = fresh ? {} : game ?? {};
    for (const event of log) watchPeace(seen, event);
    stopGame();
    game = { best, past, seen, humans: 1, view: view.seat, holder: null, S: view, ...hooks };
    showScreen('table');
    say(''); table.cancel();
  },
  show(view) { game.S = view; render(); },
  play: (event, view) => guard(gameId)(onEvent(event, view)),
  record(event, view) { game.S = view; record(event); }, // 演出を飛ばしたとき
  ask: (view, request) => guard(gameId)(human.decide(view, request)),
  cancel() {
    ui = {};
    closeSheet();
    $('hand').onclick = $('decks').onclick = null;
    $('acts').innerHTML = ''; $('prompt').textContent = ''; showTip('');
    render();
  },
  prompt(text) { $('prompt').textContent = text; },
  clearStage: unstage,
  // 終局の盤面が無い（いない間に終わった）ときは、攻撃があったか分からない
  result: (result, extra, choices, next) => showResult(result, { ...extra, settled: !!extra.view && isSettled(result, game.seen) }, choices, next),
};

/* ---------- タイトルとルール ---------- */
function drawSetup() {
  opt.humans = Math.min(opt.humans, opt.total);
  const cpus = opt.total - opt.humans;
  const seg = (id, values, now, allowed, pick) => {
    $(id).innerHTML = values.map(v => `<button type="button" data-n="${v}" aria-pressed="${v === now}" ${allowed(v) ? '' : 'disabled'}>${v}人</button>`).join('');
    $(id).onclick = ev => { const b = ev.target.closest('[data-n]:not(:disabled)'); if (b) { pick(Number(b.dataset.n)); saveOpt(); drawSetup(); } };
  };
  seg('optHuman', [1, 2, 3, 4], opt.humans, () => true, n => { opt.humans = n; opt.total = Math.min(4, Math.max(2, n + cpus)); });
  seg('optCpu', [0, 1, 2, 3], cpus, n => n + opt.humans >= 2 && n + opt.humans <= 4, n => { opt.total = opt.humans + n; });
  const { now, best } = streakOf(opt.total);
  $('streak').hidden = opt.humans > 1 || !best; // まだ勝ったことがない人には出さない
  $('streak').textContent = `${opt.total}人戦 ${now}連勝中（最高 ${best}）`;
  $('optFirst').innerHTML = [[false, 'ランダム'], [true, 'じゃんけん']].map(([v, t]) => `<button type="button" data-j="${v}" aria-pressed="${opt.janken === v}">${t}</button>`).join('');
  $('optFirst').onclick = ev => { const b = ev.target.closest('[data-j]'); if (b) { opt.janken = b.dataset.j === 'true'; saveOpt(); drawSetup(); } };
  $('optGold').innerHTML = [[2, 'ノーマル'], [3, 'リッチ']].map(([n, t]) => `<button type="button" data-g="${n}" aria-pressed="${opt.gold === n}">${n}枚 ${t}</button>`).join('');
  $('optGold').onclick = ev => { const b = ev.target.closest('[data-g]'); if (b) { opt.gold = Number(b.dataset.g); saveOpt(); drawSetup(); } };
  $('go').textContent = `はじめる（人間${opt.humans}人${cpus ? ` と CPU${cpus}人` : ''}）`;
  $('optAppeal').checked = opt.appeal;
  $('optAppeal').disabled = opt.total < 3;
}
function drawChips() {
  $('sound').innerHTML = `<small>音</small>${opt.sound ? 'あり' : 'なし'}`;
  $('speed').innerHTML = `<small>速さ</small>${opt.fast ? 'はやい' : 'ふつう'}`;
}
document.querySelector('.rulesBody').innerHTML = `
  <h2>ルール</h2>
  <h3>勝ち負け</h3><ul><li>お金の山札がなくなったら終了。一番お金を持っている人が勝ち</li><li>お金カードが0枚になったら脱落。最後の1人になっても勝ち</li><li>人間が全員脱落したら、「結果まで早送り」で残りを飛ばせる（ネット対戦を除く）</li><li>演出の途中で画面に触れると、次へ進む</li><li>対局中に、直前の出来事が出ている1行を押すと、これまでの出来事を見返せる</li></ul>
  <h3>はじめの人</h3><ul><li>ランダムで決めるか、じゃんけんで決めるかを選べる。そこから時計回り</li></ul>
  <h3>はじめの手札</h3><ul><li>守備1を1枚と、お金を2枚（ノーマル）。お金はタイトルで3枚（リッチ）も選べる（ネット対戦は2枚）。リッチのほうが、早く脱落しにくい</li><li>2人で遊ぶときだけ、始める前にお金カードをランダムで5枚抜く。何が抜けたかは分からない</li></ul>
  <h3>自分の番にすること（どれか1つ）</h3><ul><li>攻撃カードを引く。イベントが出たらその場で起きる。無効にした国があっても、分かるのは本人だけ</li><li>お金カードを引く</li>
  <li>お金カードを1枚払って、守備カードを引く。払ったお金は山札に戻る。最後の1枚は払えない</li><li>攻撃カードを1枚使って、だれかを攻撃する</li></ul>
  <section class="look"><h3>町の見かた</h3><ul><li>分かるのは、合計の枚数と町の様子だけ</li><li>守備が0〜1枚の国には、ミサイルがない。1枚持っているかどうかは分からない</li><li>国の人の服と体形はお金、ポーズは守備、表情は攻撃で変わる。攻撃が6枚以上なら軍服になる</li><li>ポーズが守備の枚数どおり（0枚、1〜2枚、3〜4枚、5枚以上）に変わるのは、自分の国だけ。ほかの国は町と同じ3段階</li></ul>
  <div class="towns">${[
    [{ money: 0, defense: 0, soldiers: 0 }, 'お金 1〜2枚'], [{ money: 1, defense: 0, soldiers: 0 }, 'お金 3〜5枚'], [{ money: 2, defense: 0, soldiers: 0 }, 'お金 6枚以上'],
    [{ money: 1, defense: 1, soldiers: 0 }, '守備 2〜3枚'], [{ money: 1, defense: 2, soldiers: 0 }, '守備 4枚以上'], [{ money: 1, defense: 0, soldiers: 3 }, '攻撃 1枚ごとに兵隊1人'],
  ].map(([t, label]) => `<div>${townView(t)}<b>${label}</b>${townText(t)}</div>`).join('')}</div></section>
  <h3>連勝</h3><ul><li>人間1人のとき、CPUに続けて勝った数を人数ごとに数える</li><li>負けるか、途中でやめると0に戻る。同点は数が変わらない</li><li>ネット対戦は数えない</li></ul>
  <h3>ネット対戦</h3><ul><li>部屋を作り、コードか招待リンクを送って集まる。空いた席にはCPUが入る</li><li>自分の番は90秒、守備と募集の返事は60秒まで。過ぎると、その判断だけCPUが打つ</li><li>通信が切れても、同じ端末なら続きに戻れる。いない間はCPUが打つ</li><li>終わったら、同じメンバーでもう一回遊べる。戻っていない人の分はCPUが打ち、途中からでも戻れる</li></ul>
  <h3>攻撃と守備</h3><ul><li>守備は何枚でも選べる</li><li>攻撃が上回った数だけ、守った人がお金カードを渡す</li><li>守備が上回った数だけ、攻撃した人がお金カードを渡す</li>
  <li>どのお金カードが渡るかは、どちらの場合もランダム</li><li>使ったカードは破棄。山札には戻らない</li></ul>
  <h3>募集</h3><ul><li>自分の番が来る前に2回以上攻撃されたら、2回目から募集できる</li><li>攻撃した人以外の全員から、カードを1枚ずつもらう。どれを渡すかは渡す人が選ぶ</li><li>最後のお金1枚は渡さなくてよい</li></ul>
  <h3>カード（全50枚）</h3><div class="gallery">${Object.entries(CARDS).map(([t, c]) => `<div>${cardHtml(t)}<b>${c.special ? '3種で1枚' : `${c.count}枚`}</b>${c.text || ''}</div>`).join('')}</div>`;
drawTowns(document);
// 対局中に開いたときは、すぐ見たい「町の見かた」を先頭に出す
const look = document.querySelector('.look'), lookHome = look.nextElementSibling;
function placeLook() { $('table').hidden ? lookHome.before(look) : document.querySelector('.rulesBody h2').after(look); }
document.querySelectorAll('[data-rules]').forEach(b => { b.onclick = () => { placeLook(); $('rules').showModal(); document.querySelector('.rulesBody').scrollTop = 0; }; });
$('rulesClose').onclick = () => $('rules').close();
$('logLine').onclick = () => { drawPast(); $('past').showModal(); $('past').querySelector('ol').scrollTop = 0; };
$('pastClose').onclick = () => $('past').close();
$('hand').addEventListener('scroll', markMore, { passive: true });
$('fan').innerHTML = ['def2', 'atk4', 'g100', 'evAlien', SPECIALS[0]].map((t, i) =>
  cardHtml(t).replace('<div ', `<div style="transform:translate(${(i - 2) * 62}px,${Math.abs(i - 2) * 7}px) rotate(${(i - 2) * 7}deg)" `)).join('');
$('optAppeal').onchange = ev => { opt.appeal = ev.target.checked; saveOpt(); };
$('setup').onsubmit = ev => { ev.preventDefault(); start(); };
$('table').addEventListener('click', ev => { if (!ev.target.closest('button')) skipStep(); });

/* ---------- あそびかた（3D の絵つき4枚。横に送って読む） ---------- */
const slides = document.querySelector('.slides'), LAST = slides.children.length - 1;
const slideNow = () => Math.min(LAST, Math.max(0, Math.round(slides.scrollLeft / (slides.clientWidth || 1))));
let guide = {};
function openGuide() {
  guide = { canPlay: !$('title').hidden && opt.humans === 1 };
  $('guide').showModal();
  slides.scrollLeft = 0;
  drawGuide();
}
function drawGuide() {
  const at = slideNow();
  document.querySelectorAll('.dots i').forEach((d, i) => d.classList.toggle('on', i === at));
  $('guidePrev').textContent = at === LAST ? 'もどる' : 'とじる';
  $('guideNext').textContent = at < LAST ? 'つぎへ' : guide.canPlay ? 'ヒントつきで遊ぶ' : 'とじる';
}
const slideTo = i => slides.scrollTo({ left: i * slides.clientWidth, behavior: REDUCED ? 'auto' : 'smooth' });
slides.onscroll = drawGuide;
$('guidePrev').onclick = () => {
  if (slideNow() === LAST) return slideTo(LAST - 1);
  $('guide').close();
};
$('guideNext').onclick = () => {
  if (slideNow() < LAST) return slideTo(slideNow() + 1);
  $('guide').close();
  if (!guide.canPlay) return;
  opt.tips = {}; saveOpt();
  start();
};
document.querySelectorAll('[data-guide]').forEach(b => { b.onclick = () => openGuide(); });
$('sound').onclick = () => { opt.sound = !opt.sound; saveOpt(); drawChips(); };
$('speed').onclick = () => { opt.fast = !opt.fast; saveOpt(); drawChips(); };
let quitArmed = 0;
const atStake = () => !online.active() && opt.humans === 1 && streakOf(opt.total).now > 0;
$('quit').onclick = () => {
  if (Date.now() - quitArmed < 3000) { quitArmed = 0; $('quit').textContent = 'やめる'; if (online.active()) return online.leave(); if (atStake()) setStreak(opt.total, 0); return toTitle(); }
  quitArmed = Date.now(); $('quit').textContent = '本当に？';
  if (atStake()) say(`やめると${streakOf(opt.total).now}連勝が途切れる`);
  if (online.active()) say('いない間はCPUが打つ。あとで同じ部屋に戻れる');
  setTimeout(() => { $('quit').textContent = 'やめる'; }, 3000);
};
addEventListener('resize', () => { if (game?.S && !$('table').hidden) render(); });
drawSetup(); drawChips();
const online = setupOnline({ $, opt, saveOpt, put, tag, showScreen, cover, uncover, tap, toTitle, table });
$('netOpen').onclick = online.open;
// iPhone は、指で触れた処理の中でしか音を使い始められない。ネット対戦の音は通信が届いたときに鳴るので、先に用意しておく
// 部屋に入る操作のあと、番が来るまで一度も触れない人もいるので、入口の画面で触れたときから用意する
addEventListener('click', () => { if (online.active() || !$('net').hidden) beep([]); });
