// ネット対戦の画面と進行。通信は net.js、盤面の描画と演出は main.js（table）のものを使う。
import { serverFor } from './config.js';
import { isPeace } from './peace.js';
import { NAME_LENGTH, cleanCode, cleanName, codeFromHash, createRoom, inviteUrl, joinRoom, openRoom, tokenStore, viewsFor } from './net.js';

const SKIP_AT = 6; // 演出がこれだけ溜まったら、古い分は飛ばす
const MESSAGES = {
  network: 'サーバーにつながりません。電波を確かめて、もう一度試してください',
  bad_name: `名前は1〜${NAME_LENGTH}文字で入れてください`,
  room_not_found: 'この部屋は見つかりません。コードを確かめてください',
  room_full: 'この部屋は満員です',
  already_started: 'この部屋はもう始まっています',
  rooms_full: 'いま部屋がいっぱいです。しばらくしてから試してください',
  too_many_players: '参加している人数より少なくはできません',
  auth_failed: 'この部屋には戻れません',
  room_expired: '時間切れで部屋が閉じました',
  replaced: '別の画面でこの部屋を開いています',
  protocol_version: '新しい版が出ています。読み込み直してください',
};
const messageOf = error => MESSAGES[error] ?? 'うまくいきませんでした。もう一度試してください';

export function setupOnline({ $, opt, saveOpt, put, tag, showScreen, cover, uncover, tap, toTitle, table }) {
  const server = serverFor(location);
  const store = tokenStore();
  let room = null; // いまいる部屋。離れたら null

  /* ---------- 入口（部屋を作る・コードで入る） ---------- */
  const note = text => { $('netNote').textContent = text; };
  function busy(on) { for (const b of $('netForm').querySelectorAll('button:not(#netBack)')) b.disabled = on; }
  function openForm(code) {
    showScreen('net');
    busy(false); note(code ? '招待された部屋に入ります。名前を入れてください' : '');
    $('netName').value = opt.name ?? '';
    $('netCode').value = code ?? '';
    $('netCreate').classList.toggle('main', !code); // 招待された人には「コードで入る」だけを目立たせる
    const last = store.latest();
    $('netResume').hidden = !last || last === code;
    $('netResume').textContent = `前の部屋（${last}）に戻る`;
    $('netResume').onclick = () => enter(last, store.token(last));
  }
  async function submit(request) {
    const name = cleanName($('netName').value);
    if (!name) return note(MESSAGES.bad_name);
    opt.name = name; saveOpt();
    busy(true); note('つないでいます…');
    try {
      const { code, token } = await request(name);
      store.save(code, token);
      // 待っている間に「もどる」を押していたら、画面は動かさない（部屋にはあとで戻れる）
      if (!$('net').hidden && !room) enter(code, token);
    } catch (error) {
      busy(false); note(messageOf(error.message));
    }
  }
  $('netCreate').onclick = () => submit(name => createRoom(server, name));
  $('netForm').onsubmit = ev => {
    ev.preventDefault();
    const code = cleanCode($('netCode').value);
    if (!code) return note('部屋コードは8文字です（I・O・0・1 は使いません）');
    const token = store.token(code); // 前に入った部屋なら、新しい席を取らずに戻る
    if (token) enter(code, token);
    else submit(name => joinRoom(server, code, name));
  };
  $('netBack').onclick = () => leave();

  /* ---------- 部屋の出入り ---------- */
  const setHash = hash => history.replaceState(null, '', location.pathname + location.search + hash);
  // again は、結果画面で「もう一回」を押して入るとき
  function enter(code, token, again = false) {
    room?.client.close();
    clearInterval(room?.ticker);
    setHash(`#room=${code}`);
    store.save(code, token); // 部屋は再戦で延びるので、保存の期限も入るたびに数え直す
    if (!$('net').hidden) { busy(true); note('つないでいます…'); }
    room = { code, again, latest: null, skew: 0, queue: [], shown: null, asked: null, pumping: false, deputies: new Set(), client: null, ticker: setInterval(tick, 500) };
    room.client = openRoom({ server, code, token, onMessage: receive, onStatus: status, onError: refused });
  }
  // 部屋から離れてタイトルへ。トークンは残すので、あとで戻れる（drop を渡したときだけ捨てる）
  function leave({ drop = false } = {}) {
    if (room) {
      room.client.close();
      clearInterval(room.ticker);
      if (drop) store.drop(room.code);
      room = null;
    }
    setHash('');
    $('netBar').hidden = true;
    toTitle();
  }
  function status(now, reason) {
    $('netBar').hidden = now !== 'retrying';
    if (now !== 'closed') return;
    const { code } = room;
    const token = store.token(code);
    clearInterval(room.ticker);
    if (['auth_failed', 'room_not_found', 'room_expired'].includes(reason)) store.drop(code);
    const again = { replaced: 'この画面で続ける', protocol_version: '読み込み直す' }[reason];
    cover(`<h2>${reason === 'room_not_found' ? 'この部屋はもうありません' : messageOf(reason)}</h2>
      ${again ? `<button class="btn main" data-v="again">${again}</button>` : ''}<button class="btn" data-v="title">タイトルへ</button>`);
    tap($('cover'), '[data-v]').then(v => {
      if (v !== 'again') return leave();
      if (reason === 'protocol_version') return location.reload();
      uncover(); enter(code, token);
    });
  }

  /* ---------- 届いたもの ---------- */
  function receive(msg) {
    room.skew = msg.now - Date.now();
    room.latest = msg;
    const { waiting } = msg;
    for (const s of msg.room.seats) {
      if (waiting?.seat === s.seat && waiting.by === 'cpu' && !s.cpu) room.deputies.add(s.seat);
      else if (s.connected) room.deputies.delete(s.seat);
    }
    if (msg.room.phase === 'over') {
      if (room.again) return void room.client.send({ type: 'again' });
      room.client.close(); // 結果まで届いた。「もう一回」を押すまで、つないでおかなくてよい
    }
    if (msg.room.phase === 'lobby') {
      if (msg.room.seats[msg.you].back !== false) { room.again = false; return drawLobby(''); }
      if (room.again || !msg.last) return void room.client.send({ type: 'again' });
      room.client.close();
      return result(msg.last.result); // いない間に終わって、ほかの人は先に戻っている
    }
    room.again = false;
    if (msg.type === 'snapshot' || !room.playing) {
      const fresh = !room.playing;
      // 対局の始まりか、つなぎ直した後。前の演出と判断待ちは捨てて、今の盤面から続ける
      Object.assign(room, { playing: true, queue: [], shown: null, asked: null, pumping: false });
      table.open(msg.view, { fresh, log: msg.log, hurry: () => room?.queue.length > 2 ? .3 : room?.queue.length ? .6 : 1, onRender: drawNotes });
    }
    room.queue.push(msg);
    drawNotes();
    pump();
  }
  // table.open やタイトルへ戻った後は、古い table.play が返らない。そのため古い pump もそこで止まる
  async function pump() {
    if (room.pumping) return;
    room.pumping = true;
    while (room.queue.length) await show(room.queue.shift());
    room.pumping = false;
    if (room.latest.view.over) return finish();
    ask();
  }
  async function show({ view, events = [], pending }) {
    if (room.asked !== null && room.asked !== pending?.decisionId) { room.asked = null; table.cancel(); }
    if (document.hidden || room.queue.length > SKIP_AT) {
      table.clearStage();
      for (const event of events) table.record(event, view);
    }
    else {
      const views = viewsFor(room.shown, view, events);
      for (const [i, event] of events.entries()) await table.play(event, views[i]);
    }
    room.shown = view;
    table.show(view);
  }
  function ask() {
    const { view, pending, waiting } = room.latest;
    if (!pending || room.client.sent(pending.decisionId)) {
      const { name } = view.players[waiting.seat];
      return table.prompt(pending ? '送っています…' : waiting.seat !== view.seat ? `${name}の${waiting.seat === view.current ? '番' : '返事待ち'}`
        : 'この番はCPUが代わりに打つ');
    }
    const { decisionId, request } = pending;
    if (room.asked === decisionId) return;
    room.asked = decisionId;
    table.ask(view, request).then(answer => {
      room.client.act(decisionId, answer);
      table.prompt('送っています…');
    });
  }
  function refused(error) {
    if (room.again) {
      leave();
      openForm();
      return note('同じ部屋では続けられませんでした。新しい部屋を作ってください');
    }
    if (!room.latest || room.latest.room.phase === 'lobby') return drawLobby(messageOf(error));
    // 時間切れや行き違いなら、続けて新しい状態が届く。回答の形が悪かったときだけ、もう一度聞く
    if (error !== 'invalid_answer') return;
    room.asked = null;
    if (!room.pumping) ask();
  }
  function finish() {
    const { events = [], log = [] } = room.latest;
    result([...log, ...events].findLast(e => e.type === 'end').result);
  }
  function result(end) {
    const { code, latest: { view, room: { seats } } } = room, token = store.token(code);
    // 裏エンディングは人間だけの対局で出す。ロビーに戻った後の seats には CPU がいないので、名前まで比べる
    const humans = end.table.every((p, i) => seats[i]?.name === p.name && !seats[i].cpu);
    table.result(end, { peace: humans && isPeace(end), view }, [...(token ? [['again', 'もう一回（同じメンバー）']] : []), ['new', '別の部屋で遊ぶ'], ['title', 'タイトルへ']], v => {
      if (v !== 'again') { leave({ drop: true }); if (v === 'new') openForm(); return; }
      cover('<h2>部屋に戻っています…</h2><button class="btn" data-v="title">タイトルへ</button>');
      tap($('cover'), '[data-v]').then(() => leave());
      enter(code, token, true);
    });
  }

  /* ---------- 残り時間と、切断・代打の表示 ---------- */
  const left = time => Math.max(0, Math.ceil((time - Date.now() - room.skew) / 1000));
  function drawNotes() {
    if (!room?.playing) return;
    const { room: { seats }, waiting } = room.latest;
    for (const el of document.querySelectorAll('[data-note]')) {
      const seat = seats[el.dataset.note];
      const time = waiting?.seat === seat.seat && waiting.by === 'human' ? left(waiting.deadline) : null;
      const deputy = room.deputies.has(seat.seat);
      el.textContent = [deputy ? 'CPU代打中' : seat.connected ? '' : '切断中', time === null ? '' : `残り${time}秒`].filter(Boolean).join(' ');
      el.classList.toggle('late', time !== null && time <= 10);
    }
  }
  function tick() {
    if (!room?.latest) return;
    if (room.playing) drawNotes();
    else $('lobbyLeft').textContent = `始めないと、あと${Math.ceil(left(room.latest.room.expiresAt) / 60)}分で閉じます`;
  }

  /* ---------- ロビー ---------- */
  function drawLobby(message) {
    uncover();
    showScreen('lobby');
    const { you, room: { code, total, appeal, seats, host: hostSeat = 0 } } = room.latest;
    const host = you === hostSeat;
    $('lobbyCode').textContent = code;
    const role = i => [i === hostSeat ? 'ホスト' : '', i === you ? 'あなた' : ''].filter(Boolean).join('・');
    put($('lobbySeats'), Array.from({ length: total }, (_, i) => seats[i]
      ? `<li><span class="nm">${tag(i)}</span><small>${role(i)}${seats[i].back === false ? '不在（CPUが打つ）' : seats[i].connected ? '' : ' 切断中'}</small></li>`
      : '<li class="vacant"><span class="nm">空き</span><small>始めるとCPUが入る</small></li>').join(''), seats.map(s => s.name));
    $('lobbyTotal').innerHTML = [2, 3, 4].map(n =>
      `<button type="button" data-n="${n}" aria-pressed="${n === total}" ${host && n >= seats.length ? '' : 'disabled'}>${n}人</button>`).join('');
    $('lobbyAppeal').checked = appeal;
    $('lobbyAppeal').disabled = !host || total < 3;
    $('lobbyStart').disabled = !host;
    const cpus = total - seats.length;
    $('lobbyStart').textContent = host ? `はじめる${cpus ? `（CPU${cpus}人）` : ''}` : 'ホストが始めるのを待っています';
    $('lobbyNote').textContent = message;
    tick();
  }
  const config = change => {
    const { total, appeal } = room.latest.room;
    room.client.send({ type: 'config', total, appeal, ...change });
  };
  $('lobbyTotal').onclick = ev => { const b = ev.target.closest('[data-n]:not(:disabled)'); if (b) config({ total: Number(b.dataset.n) }); };
  $('lobbyAppeal').onchange = ev => config({ appeal: ev.target.checked });
  $('lobbyStart').onclick = () => { if (room.client.send({ type: 'start' })) $('lobbyStart').disabled = true; };
  $('lobbyLeave').onclick = () => { room.client.send({ type: 'leave' }); leave(); };

  async function copy(text) {
    try { return await navigator.clipboard.writeText(text); } catch { /* 許可されない環境では、古いやり方で */ }
    const area = document.createElement('textarea');
    area.value = text; area.className = 'copyArea'; area.readOnly = true;
    document.body.append(area);
    area.select(); area.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    area.remove();
    if (!ok) throw new Error('copy');
  }
  const copyWith = async (button, text) => {
    const label = button.dataset.label ??= button.textContent;
    try { await copy(text); button.textContent = 'コピーした'; } catch { button.textContent = 'コピーできない'; }
    setTimeout(() => { button.textContent = label; }, 1500);
  };
  $('lobbyCopy').onclick = () => copyWith($('lobbyCopy'), room.code);
  $('lobbyInvite').onclick = () => {
    const url = inviteUrl(location, room.code);
    if (navigator.share) navigator.share({ title: '争いのない世界（仮）', url }).catch(() => {}); // やめたときも失敗扱いで来る
    else copyWith($('lobbyInvite'), url);
  };

  /* ---------- 画面に戻ったとき、招待リンクで開いたとき ---------- */
  const wake = () => { if (!document.hidden) room?.client.wake(); };
  document.addEventListener('visibilitychange', wake);
  addEventListener('pageshow', wake);
  addEventListener('online', wake);
  function openLink() {
    const code = codeFromHash(location.hash);
    if (!code || code === room?.code) return;
    leave();
    const token = store.token(code);
    openForm(code);
    if (token) enter(code, token);
  }
  addEventListener('hashchange', openLink);
  openLink();

  return { active: () => room !== null, open: () => openForm(), leave };
}
