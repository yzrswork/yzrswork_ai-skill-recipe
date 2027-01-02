// 裏エンディングだけに出る、見張りたちの昼寝の絵。対局中のキャラは chara.js
const SKIN = '#f2b98a', WATER = '#a5e0f5', MOUTH = '#8c1f1a', TONGUE = '#f08a8a', DARK = '#22302f', WHITE = '#fffaf0', SHIRT = '#f6cf2c', RED = '#d0432b';
const line = (d, w = 1) => `<path d="${d}" fill="none" stroke-width="${w}"/>`;
const fill = (d, color, w = 1) => `<path d="${d}" fill="${color}" stroke-width="${w}"/>`;
const BLUSH = '<path d="M-16 3h5M11 3h5" stroke="#ec6a6a" stroke-width="3"/>';
const SHUT = line('M-13-4q4 3.5 8 0M13-4q-4 3.5-8 0', 1.6);

// 顔の中心が原点。[あごの長さ, 鼻とひげの下に描くもの, 上に重ねるもの]
const ASLEEP = {
  calm: [0, `${SHUT}${line('M-12-8q3-2 6-.5M12-8q-3-2-6-.5', 1.6)}<ellipse cx="1" cy="12" rx="2.8" ry="3.2" fill="${MOUTH}"/>`,
    `${fill('M-2 1Q-8 8-15 6-24 3-21-5-17-12-9-8-5-5-2 1z', '#cdeefa', 1.3)}<path d="M-18-3q1-4 5-4" fill="none" stroke="#fff" stroke-width="1.8"/>`],
  joy: [2, line('M-13-2q4-6 8 0M13-2q-4-6-8 0', 1.8) + BLUSH + fill('M-12 7Q0 10 12 7 12 19 0 19-12 19-12 7z', MOUTH) + fill('M-7 17.5q7-6 14 0-7 3-14 0z', TONGUE, .6),
    fill('M5 15q3 6 1 13-4 3-5-1 1-7-1-11z', WATER)],
  smile: [0, SHUT + BLUSH + line('M-7 10.5q7 6 14 0', 1.8)],
  snore: [1, SHUT + fill('M-6 9Q0 7 6 9 8 17 0 17-8 17-6 9z', MOUTH) + fill('M-4 16q4-4 8 0z', TONGUE, .5)],
};
const CURLS = '<g fill="#2b2322"><circle cx="-17" cy="-7" r="4"/><circle cx="17" cy="-7" r="4"/><circle cx="-18.5" cy="-3" r="3"/><circle cx="18.5" cy="-3" r="3"/></g>';
const NOSE = `${fill('M0 3Q-4 1-7 4-10 7-13 5-11 10-6 9-2 8 0 5.5 2 8 6 9 11 10 13 5 10 7 7 4 4 1 0 3z', DARK, .6)}<ellipse rx="6.2" ry="3.9" fill="#ef8f8f"/><path d="M-2-1.5q.5-1.5 2-1.5" fill="none" stroke="#fff" stroke-width="1.1"/>`;
const HAT = `<g transform="rotate(7 0 -10)">${fill('M-12-11Q-12-25 0-25T12-11z', WHITE, 1.5)}${fill('M-12-17.5Q0-14.5 12-17.5V-11H-12z', '#ee8a2a', .9)}<ellipse cy="-10.5" rx="20" ry="3.4" fill="${WHITE}" stroke-width="1.5"/></g>`;
function head([jaw, face, over = '']) {
  const b = 16 + jaw;
  return CURLS + fill(`M-14-11C-23-4-22 ${b - 2}-11 ${b}Q0 ${b + 3} 11 ${b}C22 ${b - 2} 23-4 14-11z`, SKIN, 1.5) + face + NOSE + over + HAT;
}

const binoculars = (x, y) => `<g transform="translate(${x} ${y})" fill="#4a5054"><path d="M-5-2h4v6h-4zM1-2h4v6H1zM-1-1h2v2h-2z"/></g>`;
const LYING = `<path d="M52 57l14-2" stroke="#4a3b35" stroke-width="7"/><ellipse cx="50" cy="54" rx="3.5" ry="5" fill="${DARK}"/>${fill('M62 60q-2-13 9-13l24 1 5 12z', SHIRT, 1.3)}${binoculars(70, 54)}`;
const lounge = (mood, color) => `<path d="M108 62V2" stroke-width="2.4"/><path d="M62 5Q92-26 121 8 92-1 62 5z" fill="${color}"/><path d="M82 2Q85-11 93-13 102-10 104 3 93 1 82 2z" fill="${WHITE}"/>
  ${line('M47 60h52l14-24M54 60l-3 5M96 60l4 5', 2.6)}${LYING}<g transform="translate(86 36) rotate(8)">${head(ASLEEP[mood])}</g>`;

// 裏エンディング。参加した国の見張りが、草原に並んで昼寝する。[横幅, 中身]
const PARTY = [['calm', RED, '#c9654a'], ['joy', '#3b7ea1', '#5f8ea6'], ['snore', '#e8a92e', '#c9654a'], ['smile', '#4d8a54', '#5f8ea6']];
export function party(n) {
  const w = n * 80 + 4, all = PARTY.slice(0, n);
  const house = (x, roof) => `<g transform="translate(${x} 0)"><path d="M0 44V32h16v12z" fill="#fbf6e8"/><path d="M-3 33l11-10 11 10z" fill="${roof}"/><path d="M6 44v-7h5v7z" fill="#a9744a"/></g>`;
  return [w, `<circle cx="${w - 16}" cy="-20" r="8" fill="#f5d776"/><g fill="#fff" stroke="none" opacity=".9"><ellipse cx="${w * .22}" cy="-22" rx="15" ry="4.5"/><ellipse cx="${w * .22 + 6}" cy="-26" rx="8" ry="5"/><ellipse cx="${w * .62}" cy="-14" rx="13" ry="4"/></g>
    <path d="M-900 46Q${w * .25} 30 ${w * .5} 42T${w + 900} 40V140H-900z" fill="#a9cf8f"/>${all.map(([, , roof], i) => house(10 + i * 80, roof)).join('')}<path d="M-900 50H${w + 900}V140H-900z" fill="#7fae72"/>
    ${all.map(([mood, color], i) => `<g transform="translate(${i * 80 - 42} 12)">${lounge(mood, color)}</g>`).join('')}`];
}
