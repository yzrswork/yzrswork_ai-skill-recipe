// 手札の様子を町の絵で見せる。受け取るのは engine.js の townOf の結果だけ（枚数そのものは知らない）
const MONEY = ['壊れた町', '平和な町', 'バブルな人々'];
const DEFENSE = ['', 'ミサイル設置', '戦闘機が飛行中'];
export const townText = t => [MONEY[t.money], DEFENSE[t.defense], t.soldiers ? `兵隊${t.soldiers}人` : ''].filter(Boolean).join('、');

const INK = 'stroke="#22302f" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"';
const person = (x, color, pose = '') => `<g transform="translate(${x} 53)"><path d="M0-6v5M0-1l-2 4M0-1l2 4${pose || 'M-3-3l3-2 3 2'}" fill="none"/><path d="M-1.800-1v-4.500h3.600V-1z" fill="${color}"/><circle cy="-8" r="2.200" fill="#f3d3b0"/></g>`;
const HANDS_UP = 'M-3.500-9l3.500 4 3.500-4';
const windows = (x, y, cols, rows, color) => Array.from({ length: cols * rows }, (_, i) =>
  `<path d="M${x + (i % cols) * 5} ${y + Math.floor(i / cols) * 6}h2.500v3h-2.500z" fill="${color}" stroke="none"/>`).join('');

const SCENE = [
  // 壊れた町
  `<g><path d="M-400 54h920v20h-920z" fill="#8d857a"/><path d="M10 54V28l5 4 3-7 5 8 4-3v24z" fill="#a39a90"/><path d="M42 54V36l6-5 2 6 7-4 3 8v13z" fill="#b3a89a"/><path d="M80 54V22l4 6 5-3 2 9 5-2v22z" fill="#978f88"/>
    <path d="M16 40h4v5h-4zM47 43h4v5h-4zM86 38h4v5h-4z" fill="#4c4844"/><path d="M89 44l-3 4 3 5M54 40l3 5" fill="none"/><path d="M62 54l4-5 5 2 4 3zM28 54l3-4 5 4z" fill="#7a736b"/>
    <path d="M20 22q-5-5 0-9t-1-9M88 18q5-4 0-8t2-8" fill="none" stroke="#6d6a6a" stroke-width="3" opacity=".6"/></g>${person(36, '#8a8f8c')}`,
  // 平和な町
  `<g><path d="M-400 54h920v20h-920z" fill="#7fae72"/><circle cx="104" cy="13" r="6" fill="#f5d776"/><path d="M12 54V38h22v16z" fill="#fbf6e8"/><path d="M9 39l14-12 14 12z" fill="#c9654a"/><path d="M20 54v-9h6v9z" fill="#a9744a"/>
    <path d="M70 54V36h24v18z" fill="#f3e3c0"/><path d="M67 37l15-13 15 13z" fill="#5f8ea6"/><path d="M75 42h5v5h-5zM85 42h5v5h-5z" fill="#a9d3dc"/><path d="M52 54v-9" stroke-width="3"/><circle cx="52" cy="37" r="9" fill="#5b9a62"/></g>${person(41, '#d98a4a')}${person(62, '#5f8ea6')}`,
  // バブルな人々
  `<g><path d="M20 54L2-4h14zM100 54l18-58h-14z" fill="#fff3b8" stroke="none" opacity=".45"/><path d="M-400 54h920v20h-920z" fill="#c79a45"/><path d="M8 54V20h19v34z" fill="#6f6aa0"/><path d="M31 54V8h20v46z" fill="#4f7f99"/><path d="M41 8V1" /><path d="M72 54V14h18v40z" fill="#b8607a"/><path d="M93 54V26h18v28z" fill="#6f6aa0"/>
    ${windows(11.500, 24, 3, 4, '#ffe48a')}${windows(35, 13, 3, 6, '#ffe48a')}${windows(75, 18, 3, 5, '#ffe48a')}${windows(96, 30, 3, 3, '#ffe48a')}
    <g fill="#f4c33c" stroke-width="1"><circle cx="61" cy="12" r="3"/><circle cx="66" cy="27" r="3"/><circle cx="56" cy="34" r="3"/><circle cx="29" cy="16" r="2.500"/></g></g>${person(56, '#d0432b', HANDS_UP)}${person(64, '#f4c33c', HANDS_UP)}${person(72, '#b8607a', HANDS_UP)}`,
];
const MISSILES = `<g transform="translate(100 53)"><path d="M-9 0h20v-4h-20z" fill="#56705a"/><circle cx="-5" cy="1" r="2" fill="#22302f"/><circle cx="7" cy="1" r="2" fill="#22302f"/>
  ${[-5, 1, 7].map(x => `<path d="M${x}-4l5-13 2.500-2 .5 3-5 13z" fill="#f4f1e6"/><path d="M${x + 5}-17l2.500-2 .5 3z" fill="#d0432b"/>`).join('')}</g>`;
const jet = (x, y) => `<g transform="translate(${x} ${y})"><path d="M-30 1h16M-26 4h10" stroke="#fff" stroke-width="1.600" opacity=".9"/><path d="M-12-1l-3-6h4l5 5h9q7 0 11 3-5 3-11 3h-14z" fill="#aebcc6"/><path d="M-3 2l-7 7h4l9-7z" fill="#7f929f"/></g>`;
const soldier = x => `<g transform="translate(${x} 63) scale(1.4)"><path d="M0-6v5M0-1l-2 3M0-1l2 3" fill="none"/><path d="M-2-1v-5h4v5z" fill="#5f7a4c"/><circle cy="-7.500" r="2" fill="#f3d3b0"/><path d="M-2.800-8q0-3.200 2.800-3.200T2.800-8z" fill="#45603a"/><path d="M3.500-12V-1" stroke-width="1.500"/></g>`;

export const SKY = ['#b9aeb0', '#bfe0e6', '#f3c98e'];
export function townSvg(t) {
  const step = Math.min(12, 104 / Math.max(1, t.soldiers - 1)), from = 7;
  return `<svg class="town" viewBox="0 0 120 65" preserveAspectRatio="xMidYMax meet" role="img" aria-label="${townText(t)}" ${INK}>${SCENE[t.money]}${t.defense ? MISSILES : ''}${t.defense > 1 ? jet(58, 7) + jet(84, 17) : ''}${Array.from({ length: t.soldiers }, (_, i) => soldier(from + i * step)).join('')}</svg>`;
}
