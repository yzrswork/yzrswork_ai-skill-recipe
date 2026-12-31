// 見張りの絵。その国の国民の代表として、町の様子（townOf の結果）だけから表情を決める。
// 実際の枚数や金額は知らない。守備0枚と1枚は townOf が同じ値にするので、絵も同じになる
const TENSE = 2; // お金があっても、兵隊がこの人数以上いると追い詰められた顔になる

// 貧乏、兵隊が多い、裕福、普通の順に見る
export const moodOf = ({ money, soldiers }) => money === 0 ? 'sad' : soldiers >= TENSE ? 'tense' : money === 2 ? 'joy' : 'calm';

const SKIN = '#f2b98a', WATER = '#a5e0f5', MOUTH = '#8c1f1a', TONGUE = '#f08a8a', DARK = '#22302f', WHITE = '#fffaf0', SHIRT = '#f6cf2c', RED = '#d0432b';
const line = (d, w = 1) => `<path d="${d}" fill="none" stroke-width="${w}"/>`;
const fill = (d, color, w = 1) => `<path d="${d}" fill="${color}" stroke-width="${w}"/>`;
const drop = (x, y, size = 1) => `<path transform="translate(${x} ${y}) scale(${size})" d="M0-4q4 5 0 7-4-2 0-7z" fill="${WATER}"/>`;
const eye = (x, y, r, pupil, dx, dy) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke-width="1.1"/><circle cx="${x + dx}" cy="${y + dy}" r="${pupil}" fill="${DARK}" stroke="none"/>`;
const teeth = (x, y, w, h, n) => fill(`M${x} ${y}h${w}l-1 ${h}h-${w - 2}z`, '#fff')
  + Array.from({ length: n - 1 }, (_, i) => line(`M${x + w * (i + 1) / n} ${y}v${h}`, .7)).join('');
const PALE = `<path d="M-13.5-11Q-19-4-18.7 4-9 .5 0 3 9 .5 18.7 4 19-4 13.5-11z" fill="#7fa6c6" stroke="none"/>${line('M-3-9v3M0-9.5v4M3-9v3', .8)}`;
const BLUSH = '<path d="M-16 3h5M11 3h5" stroke="#ec6a6a" stroke-width="3"/>';
const SHUT = line('M-13-4q4 3.5 8 0M13-4q-4 3.5-8 0', 1.6);

// 顔の中心が原点。[あごの長さ, 鼻とひげの下に描くもの, 上に重ねるもの]
const ASLEEP = {
  sad: [0, line('M-12-3q4 3.5 7 0M12-3q-4 3.5-7 0', 1.6) + line('M-12-7l7-2M12-7l-7-2', 1.8)
    + fill('M-12-1q-3 8-2 19h5q-1-10 1-19zM12-1q3 8 2 19H9q1-10-1-19z', WATER) + line('M-7 13q2-3 4-1t4-1 4 1 3 1', 1.6)],
  calm: [0, `${SHUT}${line('M-12-8q3-2 6-.5M12-8q-3-2-6-.5', 1.6)}<ellipse cx="1" cy="12" rx="2.8" ry="3.2" fill="${MOUTH}"/>`,
    `${fill('M-2 1Q-8 8-15 6-24 3-21-5-17-12-9-8-5-5-2 1z', '#cdeefa', 1.3)}<path d="M-18-3q1-4 5-4" fill="none" stroke="#fff" stroke-width="1.8"/>`],
  joy: [2, line('M-13-2q4-6 8 0M13-2q-4-6-8 0', 1.8) + BLUSH + fill('M-12 7Q0 10 12 7 12 19 0 19-12 19-12 7z', MOUTH) + fill('M-7 17.5q7-6 14 0-7 3-14 0z', TONGUE, .6),
    fill('M5 15q3 6 1 13-4 3-5-1 1-7-1-11z', WATER)],
  tense: [0, PALE + line('M-13-5l7 3-7 3M13-5l-7 3 7 3', 1.7) + teeth(-9, 8.5, 18, 6.5, 6), drop(-19, 3, 1.2) + drop(19, -1, 1.3) + drop(17, 10)],
  // 裏エンディングだけの寝顔
  smile: [0, SHUT + BLUSH + line('M-7 10.5q7 6 14 0', 1.8)],
  snore: [1, SHUT + fill('M-6 9Q0 7 6 9 8 17 0 17-8 17-6 9z', MOUTH) + fill('M-4 16q4-4 8 0z', TONGUE, .5)],
};
const AWAKE = {
  sad: [8, line('M-13-2l7-2M13-2l-7-2', 1.8) + line('M-12-7l7-2.5M12-7l-7-2.5', 1.9)
    + fill('M-11 25Q-15 7 0 7 15 7 11 25 5 22 0 24-5 22-11 25z', MOUTH) + fill('M-7 22.5q7-8 14 0-3.5-.8-7 .8-3.5-1.6-7-.8z', TONGUE, .6),
    fill('M-9-2Q-22-10-26 8q3 1 5-2 0 5 3 5-1-9 9-8zM9-2Q22-10 26 8q-3 1-5-2 0 5-3 5 1-9-9-8z', WATER)],
  calm: [0, `${fill('M-13-4h8q-1 4-4 4t-4-4zM5-4h8q-1 4-4 4t-4-4z', '#fff')}<g fill="${DARK}" stroke="none"><circle cx="-7" cy="-2.5" r="1.3"/><circle cx="11" cy="-2.5" r="1.3"/></g>`
    + line('M-14-7l9 2.5M14-9q-5-1-9 3', 2) + line('M-8 10q9 6 17-2', 1.8)],
  joy: [5, eye(-7.5, -5, 6.2, 1, 1, 1) + eye(7.5, -5, 6.2, 1, -1, -1) + fill('M-15 5Q0 10 15 5 14 23 0 23-14 23-15 5z', MOUTH)
    + fill('M-14.7 5.5Q0 10 14.7 5.5L13.5 11Q0 14.5-13.5 11z', '#fff') + line('M-9 7v5.5M-4.5 8v5.5M0 8.5v5M4.5 8v5.5M9 7v5.5', .7) + fill('M-8 21q8-7 16 0-8 3.5-16 0z', TONGUE, .6)],
  tense: [1, `${PALE}<g fill="#3f5a78" stroke="none"><ellipse cx="-9" cy="0" rx="7" ry="5.5"/><ellipse cx="9" cy="0" rx="7" ry="5.5"/></g>`
    + eye(-8.5, -4, 5, 1.1, -2, 1) + eye(8.5, -4, 5, 1.1, -2, 1) + teeth(-9, 9, 18, 7, 6), drop(-18, 5, 1.3) + drop(19, 0, 1.4) + drop(17.5, 11)],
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
const BLANKET = `${fill('M46 60Q48 46 66 48L98 46 102 60z', WHITE, 1.3)}<path d="M55 59l3-10M66 59l1-10M77 59V48M88 59V48" stroke="${RED}" stroke-width="4"/>`;
const GRIP = `<g fill="${SKIN}"><circle cx="70" cy="53" r="3.5"/><circle cx="96" cy="55" r="3.5"/></g>`;
const ZZZ = '<g transform="translate(70 26) scale(.85)"><g class="zzz"><path d="M-14-26l3 6-8-5q-13 0-13-9t13-9q12 0 12 9 0 6-7 8z" fill="#fff"/><path d="M-27-38h7l-7 8h7M-16-35h5l-5 5h5" fill="none" stroke-width="1.8"/></g></g>';
const lounge = (mood, color = RED) => `<path d="M108 62V2" stroke-width="2.4"/><path d="M62 5Q92-26 121 8 92-1 62 5z" fill="${color}"/><path d="M82 2Q85-11 93-13 102-10 104 3 93 1 82 2z" fill="${WHITE}"/>
  ${line('M47 60h52l14-24M54 60l-3 5M96 60l4 5', 2.6)}${mood === 'tense' ? BLANKET : LYING}<g transform="translate(86 36) rotate(8)">${head(ASLEEP[mood])}</g>${mood === 'tense' ? GRIP : ''}`;

// 守備が0〜1枚の国。パラソルの下で昼寝する
export const napping = mood => lounge(mood) + ZZZ;

// 守備が2枚以上の国。起きて、ミサイルの横に立つ
const ARMS = { sad: 'M-8-9q-7 3-6 9M8-9q7 3 6 9', calm: 'M-8-9q-9 5-1 8M8-9q9 5 1 8', joy: 'M-8-9L-27-20-27-37M8-9L25-20 24-39', tense: 'M-8-9q-6 6 4 6M8-9q6 6-4 6' };
const FACE_Y = { sad: 28, calm: 36, joy: 32, tense: 36 };
export const standing = mood => `<g transform="translate(62 62)"><path d="M-4 0v3M4 0v3" stroke-width="4"/>${line(ARMS[mood], 5.5)}<path d="${ARMS[mood]}" fill="none" stroke="${SKIN}" stroke-width="3"/>${fill('M-9-12H9L10 1H-10z', SHIRT, 1.3)}${binoculars(0, -4)}</g>
  ${mood === 'joy' ? `<path d="M33 18l-5-5M29 30h-6M95 17l5-5" stroke="${RED}" stroke-width="2.2"/>` : ''}<g transform="translate(62 ${FACE_Y[mood]})">${head(AWAKE[mood])}</g>`;

// 裏エンディング。参加した国の見張りが、草原に並んで昼寝する。[横幅, 中身]
const PARTY = [['calm', RED, '#c9654a'], ['joy', '#3b7ea1', '#5f8ea6'], ['snore', '#e8a92e', '#c9654a'], ['smile', '#4d8a54', '#5f8ea6']];
export function party(n) {
  const w = n * 80 + 4, all = PARTY.slice(0, n);
  const house = (x, roof) => `<g transform="translate(${x} 0)"><path d="M0 44V32h16v12z" fill="#fbf6e8"/><path d="M-3 33l11-10 11 10z" fill="${roof}"/><path d="M6 44v-7h5v7z" fill="#a9744a"/></g>`;
  return [w, `<circle cx="${w - 16}" cy="-20" r="8" fill="#f5d776"/><g fill="#fff" stroke="none" opacity=".9"><ellipse cx="${w * .22}" cy="-22" rx="15" ry="4.5"/><ellipse cx="${w * .22 + 6}" cy="-26" rx="8" ry="5"/><ellipse cx="${w * .62}" cy="-14" rx="13" ry="4"/></g>
    <path d="M-900 46Q${w * .25} 30 ${w * .5} 42T${w + 900} 40V140H-900z" fill="#a9cf8f"/>${all.map(([, , roof], i) => house(10 + i * 80, roof)).join('')}<path d="M-900 50H${w + 900}V140H-900z" fill="#7fae72"/>
    ${all.map(([mood, color], i) => `<g transform="translate(${i * 80 - 42} 12)">${lounge(mood, color)}</g>`).join('')}`];
}
