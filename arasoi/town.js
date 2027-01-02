// 手札の様子を町の絵で見せる。受け取るのは engine.js の townOf の結果だけ（枚数そのものは知らない）
import { chara, lookOf } from './chara.js';
import { party } from './guard.js';

// 絵はすべてコードで描いた平らな SVG。町の様子（お金）を奥に、守備と兵隊（読み合いの手がかり）を手前に大きく描く
const MONEY = ['壊れた町', '平和な町', 'バブルな人々'];
const DEFENSE = ['守りはうすい', 'ミサイル設置', 'ミサイルと戦闘機'];
export const townText = t => [MONEY[t.money], DEFENSE[t.defense], t.soldiers ? `兵隊${t.soldiers}人` : ''].filter(Boolean).join('、');
export const SKY = ['#b9aeb0', '#bfe0e6', '#f3c98e'];
export const SKY_GONE = '#cfd3c8';

const INK = 'stroke="#22302f" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"';
const person = (x, color, pose = 'M-3-3l3-2 3 2') => `<g transform="translate(${x} 53)"><path d="M0-6v5M0-1l-2 4M0-1l2 4${pose}" fill="none"/><path d="M-1.8-1v-4.5h3.6V-1z" fill="${color}"/><circle cy="-8" r="2.2" fill="#f3d3b0"/></g>`;
const HANDS_UP = 'M-3.5-9l3.5 4 3.5-4';
const windows = (x, y, cols, rows) => Array.from({ length: cols * rows }, (_, i) =>
  `<path d="M${x + (i % cols) * 5} ${y + Math.floor(i / cols) * 6}h2.5v3h-2.5z" fill="#ffe48a" stroke="none"/>`).join('');
// 横に広い枠でも途切れないよう、地面は左右に長く敷く
const ground = color => `<path d="M-1500 54h3120v20h-3120z" fill="${color}"/>`;

const SCENE = [
  // 壊れた町
  `${ground('#8d857a')}<path d="M10 54V28l5 4 3-7 5 8 4-3v24z" fill="#a39a90"/><path d="M42 54V36l6-5 2 6 7-4 3 8v13z" fill="#b3a89a"/><path d="M80 54V22l4 6 5-3 2 9 5-2v22z" fill="#978f88"/>
    <path d="M16 40h4v5h-4zM47 43h4v5h-4zM86 38h4v5h-4z" fill="#4c4844"/><path d="M89 44l-3 4 3 5M54 40l3 5" fill="none"/><path d="M62 54l4-5 5 2 4 3zM28 54l3-4 5 4z" fill="#7a736b"/>
    <path d="M20 22q-5-5 0-9t-1-9M88 18q5-4 0-8t2-8" fill="none" stroke="#6d6a6a" stroke-width="3" opacity=".6"/>${person(36, '#8a8f8c')}`,
  // 平和な町
  `${ground('#7fae72')}<circle cx="104" cy="4" r="6" fill="#f5d776"/><path d="M12 54V38h22v16z" fill="#fbf6e8"/><path d="M9 39l14-12 14 12z" fill="#c9654a"/><path d="M20 54v-9h6v9z" fill="#a9744a"/>
    <path d="M70 54V36h24v18z" fill="#f3e3c0"/><path d="M67 37l15-13 15 13z" fill="#5f8ea6"/><path d="M75 42h5v5h-5zM85 42h5v5h-5z" fill="#a9d3dc"/><path d="M52 54v-9" stroke-width="3"/><circle cx="52" cy="37" r="9" fill="#5b9a62"/>${person(41, '#d98a4a')}${person(62, '#5f8ea6')}`,
  // バブルな人々
  `<path d="M20 54L-2-12h16zM100 54l22-66h-16z" fill="#fff3b8" stroke="none" opacity=".45"/>${ground('#c79a45')}<path d="M8 54V20h19v34z" fill="#6f6aa0"/><path d="M31 54V8h20v46zM41 8V1" fill="#4f7f99"/><path d="M72 54V14h18v40z" fill="#b8607a"/><path d="M93 54V26h18v28z" fill="#6f6aa0"/>
    ${windows(11.5, 24, 3, 4)}${windows(35, 13, 3, 6)}${windows(75, 18, 3, 5)}${windows(96, 30, 3, 3)}
    <g fill="#f4c33c" stroke-width="1"><circle cx="61" cy="12" r="3"/><circle cx="66" cy="27" r="3"/><circle cx="56" cy="34" r="3"/><circle cx="29" cy="14" r="2.5"/><circle cx="62" cy="-3" r="2.5"/></g>${person(56, '#d0432b', HANDS_UP)}${person(64, '#f4c33c', HANDS_UP)}${person(72, '#b8607a', HANDS_UP)}`,
];
const GONE = `${ground('#a9a58f')}<path d="M60 58V40" stroke-width="3"/><path d="M40 22h40v19H40z" fill="#fbf6e8"/><text x="60" y="36.5" text-anchor="middle" font-size="14" font-weight="900" fill="#22302f" stroke="none">更地</text>
  <path d="M20 58l2-5 2 5M96 60l2-5 2 5" fill="none"/>`;

const LAUNCHER = `<g transform="translate(99 61)"><path d="M-17 0h38v-7h-38z" fill="#56705a"/><path d="M12-7v-8h6l3 8z" fill="#7d9a80"/><g fill="#22302f"><circle cx="-11" cy="1" r="3.2"/><circle cx="1" cy="1" r="3.2"/><circle cx="14" cy="1" r="3.2"/></g>
  ${[-15, -5, 5].map(x => `<g transform="translate(${x} -7) rotate(18)"><path d="M-3 0v-20h6V0z" fill="#fbf6e8"/><path d="M-3-20q0-7 3-10 3 3 3 10zM-3 0l-2 2v-7l2-2zM3 0l2 2v-7l-2-2z" fill="#d0432b"/></g>`).join('')}</g>`;
const jet = (x, y) => `<g transform="translate(${x} ${y}) scale(1.35)"><g class="jet"><path d="M-30 1h16M-26 4h10" stroke="#fff" stroke-width="1.6"/><path d="M-12-1l-3-6h4l5 5h9q7 0 11 3-5 3-11 3h-14z" fill="#dfe7ec"/><path d="M-15-7h4l2 2h-5z" fill="#d0432b"/><path d="M-3 2l-7 7h4l9-7z" fill="#7f929f"/><path d="M4-2h3q3 0 4 2H4z" fill="#4f9fc4"/></g></g>`;
const JETS = jet(28, -3) + jet(90, -1);
// 守備が0〜1枚なら、ミサイルはない。どちらなのかは分からない
const guard = (t, look) => `${t.defense === 2 ? JETS : ''}${t.defense ? LAUNCHER : ''}<g transform="translate(58 63) scale(.76)">${chara(look)}</g>`;
const soldier = (x, y = 64) => `<g transform="translate(${x} ${y}) scale(2)" stroke-width=".75"><path d="M0-6v5M0-1l-2 1M0-1l2 1" fill="none"/><path d="M-2-1v-5h4v5z" fill="#5f7a4c"/><circle cy="-7.5" r="2" fill="#f3d3b0"/><path d="M-2.8-8q0-3.2 2.8-3.2T2.8-8z" fill="#45603a"/><path d="M3.4-12V-1" stroke-width=".9"/></g>`;
// 4人からは2列に並べ、キャラに隠れず人数を数えられるようにする
function army(n) {
  const front = n > 3 ? Math.ceil(n / 2) : n, step = Math.min(12, 26 / Math.max(1, front - 1));
  return Array.from({ length: n }, (_, i) => i < n - front ? soldier(5 + i * step, 49) : soldier(5 + (i - n + front) * step)).join('');
}

// 演出（fx.js）用の小さな絵。[幅, 高さ, 中身]。rocket は右向き
const burst = (fill, inner) => [40, 40, `<path d="M20 2l4 9 9-5-3 9 9 5-9 4 4 9-9-3-5 9-5-9-9 4 4-10-9-4 9-5-4-9 9 5z" fill="${fill}"/><circle cx="20" cy="20" r="7" fill="${inner}" stroke="none"/>`];
const SPRITE = {
  stone: [20, 20, '<path d="M3 12l3-8 8-2 4 7-3 8-8 1z" fill="#a7ada6"/>'],
  shell: [20, 20, '<circle cx="10" cy="10" r="8" fill="#3b4648"/><circle cx="7" cy="7" r="2" fill="#aab6b8" stroke="none"/>'],
  rocket: [44, 18, '<path d="M10 6L1 9l9 3z" fill="#f7a92c"/><path d="M10 5h22q7 0 11 4-4 4-11 4H10z" fill="#fbf6e8"/><path d="M32 5q7 0 11 4-4 4-11 4zM10 5L7 1h7l4 4zM10 13l-3 4h7l4-4z" fill="#d0432b"/>'],
  cash: [34, 20, '<path d="M2 3h30v14H2z" fill="#93b981"/><circle cx="17" cy="10" r="4" fill="#e8b54a"/><path d="M6 7v6M28 7v6" fill="none"/>'],
  wall: [74, 44, '<path d="M2 42V4h8v5h6V4h8v11h7v-4h7v4h7v-4h5V4h8v5h6V4h8v38z" fill="#9fb4ba"/><path d="M2 24h70M2 33h70M14 24v9M34 15v9M52 24v9M26 33v9M60 33v9" fill="none"/>'],
  boom1: burst('#f9b233', '#fff6c9'), boom2: burst('#f39a26', '#fff1a8'), boom3: burst('#d0432b', '#f9b233'),
  boom4: [40, 40, '<path d="M9 33q-8-2-5-9-3-8 6-9 2-9 11-8 9-2 11 7 8 2 5 10 2 8-7 9-10 5-21 0z" fill="#857d77"/>'],
};
const svg = (box, body, attrs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" ${attrs} ${INK}>${body}</svg>`;
export const art = name => {
  const [w, h, body] = SPRITE[name];
  return `data:image/svg+xml,${encodeURIComponent(svg(`0 0 ${w} ${h}`, body, `width="${w}" height="${h}"`))}`;
};

const MOTION = {
  up: [{ transform: 'translateY(22%) scaleY(.7)' }, { transform: 'scaleY(1.06)', offset: .7 }, { transform: 'none' }],
  down: [{ transform: 'translateX(-3%)' }, { transform: 'translateX(3%)' }, { transform: 'translateX(-2%) scaleY(.9)' }, { transform: 'none' }],
};
// 裏エンディングの絵。n は参加した国の数
export function partyArt(n) {
  const [w, body] = party(n);
  return svg(`0 -34 ${w} 116`, body, 'class="party" preserveAspectRatio="xMidYMax meet" aria-hidden="true"');
}
const layer = className => svg('0 -14 120 79', '', `class="${className}" preserveAspectRatio="xMidYMax meet" aria-hidden="true"`);

// 1つの国の町。同じ要素を使い回し、変わったところだけを描き直して動かす。update(null) は脱落
export function makeTown(still = false) {
  const el = document.createElement('span');
  el.className = 'town';
  el.setAttribute('role', 'img');
  el.innerHTML = layer('base') + layer('guard') + layer('army');
  const parts = [...el.children], now = [];
  // count は守備の枚数。自分の手札を見ている本人の画面だけが渡す
  return { el, update(t, count) {
    const look = t && lookOf(t, count);
    // [増えたか減ったかを比べる値, 絵, キャラの姿]。姿だけが変わったときは描き直すだけで、守備が動いたようには見せない
    [[t ? t.money : -1, () => t ? SCENE[t.money] : GONE], [t ? t.defense : -1, () => t ? guard(t, look) : '', look], [t?.soldiers ?? 0, () => army(t?.soldiers ?? 0)]].forEach(([next, draw, shape], i) => {
      const last = now[i];
      if (last && next === last.next && shape === last.shape) return;
      parts[i].innerHTML = draw();
      if (last && next !== last.next && !still) parts[i].animate(MOTION[next > last.next ? 'up' : 'down'], { duration: 380, easing: 'ease-out' });
      now[i] = { next, shape };
    });
    el.setAttribute('aria-label', t ? townText(t) : '更地');
  } };
}
