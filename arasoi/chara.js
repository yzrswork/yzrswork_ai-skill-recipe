// 国ごとの白黒のキャラ。お金で服と体形、守備でポーズ、攻撃で表情が変わる。
// 絵は17個（体 3×4、顔 4、軍服 1）。組み合わせは 3×4×4 + 軍服 = 49通り
const UNIFORM_AT = 6; // 攻撃がこの枚数以上なら、お金と守備に関係なく軍服

const poseOf = defense => defense >= 5 ? 3 : defense >= 3 ? 2 : defense >= 1 ? 1 : 0;
const faceOf = attack => attack >= 4 ? 3 : attack === 3 ? 2 : attack >= 1 ? 1 : 0;
// 町の様子（townOf の結果）から姿を決める。守備の枚数を渡すのは、自分の手札を見ている本人の画面だけ。
// 渡さなければ町と同じ3段階（0〜1枚、2〜3枚、4枚以上）で描き、相手に新しい情報を見せない
const TOWN_POSE = [0, 2, 3];
export const lookOf = ({ money, defense, soldiers }, count) => soldiers >= UNIFORM_AT ? 'uniform'
  : [money, count === undefined ? TOWN_POSE[defense] : poseOf(count), faceOf(soldiers)].join('');

// 座標は、両足の間の地面が原点。背の高さは約100
const B = '#1b1b1b', W = '#fff';
const line = (d, w = 2, color = B) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}"/>`;
const shape = (d, color = W, w = 2.4) => `<path d="${d}" fill="${color}" stroke="${B}" stroke-width="${w}"/>`;
const path = points => `M${points.map(p => p.join(' ')).join('L')}`;
// 腕と脚。縁の線を太く描き、中の色を細く重ねる
const limb = (points, w, color = W, edge = B) => line(path(points), w + 4.4, edge) + line(path(points), w, color);
const mix = ([a, b], [c, d], t) => [a + (c - a) * t, b + (d - b) * t];

// 体形ごとの [肩幅の半分, 胴の幅の半分, 腕の太さ, 脚の太さ]
const BUILD = [[8, 6.5, 2.6, 3], [10.5, 10, 5, 6.5], [14, 20, 7, 9]];
// 関節の位置。s は肩幅、左（画面の左側）、右の順。腕は [ひじ, 手]、脚は [ひざ, 足]
const JOINTS = [
  { arms: s => [[[-s - 6, -35], [-5, -46]], [[s + 6, -35], [5, -46]]], legs: [[[-3, -12], [-10, -1]], [[3, -12], [10, -1]]], front: true },
  { arms: s => [[[-s - 6, -36], [-7, -51]], [[s + 4, -38], [s + 4, -25]]], legs: [[[-7, -13], [-6, -1]], [[4, -12], [8, -1]]], front: true },
  { arms: s => [[[-s - 4, -38], [-s - 4, -25]], [[s + 4, -38], [s + 4, -25]]], legs: [[[-6, -13], [-7, -1]], [[6, -13], [7, -1]]] },
  { arms: s => [[[-s - 11, -57], [-31, -75]], [[s + 11, -57], [31, -75]]], legs: [[[-14, -17], [-25, -12]], [[5, -13], [6, -1]]] },
];
const palm = ([x, y], open, r) => (open ? line([-35, 0, 35].map(a => {
  const t = (a + (x < 0 ? -25 : 25)) * Math.PI / 180;
  return `M${x} ${y}l${(Math.sin(t) * 8).toFixed(1)} ${(-Math.cos(t) * 8).toFixed(1)}`;
}).join(''), 2.4) : '') + `<circle cx="${x}" cy="${y}" r="${r}" fill="${W}" stroke="${B}" stroke-width="2.2"/>`;
function foot([x, y], side, money, kick) {
  const turn = kick ? `translate(${x} ${y}) rotate(62)` : `translate(${x} ${y})`, s = side * 1;
  return `<g transform="${turn}">${money ? shape(`M${-4.5 * s}-4.5Q${5 * s}-6 ${11 * s}-1.5Q${12 * s} 2 ${9 * s} 2H${-4.5 * s}z`, B, 1.6) + (money === 2 ? line(`M${-3 * s}-5H${4 * s}`, 1.1, W) : '')
    : shape(`M${-2.5 * s}-3Q${4 * s}-3 ${7 * s} 0Q${7 * s} 2 ${5 * s} 2H${-2.5 * s}z`, W, 2) + line(`M${3.5 * s} 2v-2`, 1.2)}</g>`;
}
// 服の汚れ。ななめの短い線を重ねる
const DIRT = (x, y) => line(`M${x} ${y}l3-3M${x + 1} ${y + 2}l4-4M${x + 3} ${y + 2}l3-3`, 1.2);

function body(money, pose) {
  const [s, w, arm, leg] = BUILD[money], { arms, legs, front } = JOINTS[pose], tux = money === 2;
  const hip = side => [side * (tux ? 7 : money ? 5 : 3.8), -25], cloth = tux ? B : W;
  const side = i => i ? 1 : -1;
  const lower = legs.map(([knee, ankle], i) => {
    const k = [knee[0] + side(i) * (tux ? 2 : 0), knee[1]], a = [ankle[0] + side(i) * (tux ? 2 : 0), ankle[1] - [1, 3, 6][money]];
    return limb([hip(side(i)), k, a], leg, cloth, tux ? W : B) + (tux ? line(path([hip(side(i)), k, a]), leg + 2, B) : '')
      // 短パン。ひざの上まで
      + (money ? '' : limb([hip(side(i)), mix(hip(side(i)), k, .62)], 6.5))
      + foot([a[0] - (pose === 3 && !i ? [1, 3, 6][money] : 0), ankle[1]], side(i), money, pose === 3 && !i);
  }).join('');
  const trunk = money === 0 ? shape('M-7-50L-7.5-24H7.5L7-50Q0-38-7-50z') + line('M-7.5-24H7.5', 2.4) + DIRT(-5, -33) + DIRT(0, -27) + line('M-8-15l3-1M7-9l3-1', 1.3)
    : money === 1 ? shape(`M-${s}-51Q0-46 ${s}-51L${w}-23H-${w}z`) + line('M-5-50Q0-45 5-50', 1.8)
    : `<path d="M-${s}-51Q0-54 ${s}-51 25-36 ${w}-23 0-15-${w}-23-25-36-${s}-51z" fill="${B}" stroke="${W}" stroke-width="1.2"/>${shape('M-6-52L0-27 6-52z', W, 1)}${line('M-7-51L-9-42-5-41 0-27 5-41 9-42 7-51', 1.3, W)}<g fill="${B}"><circle cy="-40" r="1"/><circle cy="-35" r="1"/></g>${line('M0-27V-20', 1.1, W)}${shape('M0-48L-6-51.5V-44.5zM0-48L6-51.5V-44.5z', B, 1.2)}`;
  const upper = arms(s).map(([elbow, hand], i) => {
    const shoulder = [side(i) * (s - 1), -48], all = [shoulder, elbow, hand];
    if (tux) return line(path(all), arm + 4.4, W) + line(path(all), arm + 2.2, B) + line(path([mix(elbow, hand, .68), mix(elbow, hand, .8)]), arm + 1, W) + palm(hand, pose === 3, 3.6);
    // Tシャツは半そで。手を顔に寄せるポーズでは、ひじから先をそでの手前に描く
    const sleeve = money ? limb([shoulder, mix(shoulder, elbow, .7)], arm + 2.5) : '';
    return (front ? sleeve + limb(money ? [elbow, hand] : all, arm) : limb(all, arm) + sleeve) + palm(hand, pose === 3, money ? 3.4 : 2.6);
  }).join('');
  const shake = pose ? '' : line(`M-${w + 15}-34l-3 3 3 3-3 3M${w + 15}-34l3 3-3 3 3 3M-17-14l-3 3 3 3M17-14l3 3-3 3`, 1.6);
  return { lower, trunk, upper, front, shake };
}

const HEAD = `<path d="M-22 0q-7-3-6 3t7 4M22 0q7-3 6 3t-7 4" fill="${W}" stroke="${B}" stroke-width="2.2"/><ellipse rx="23.5" ry="21" fill="${W}" stroke="${B}" stroke-width="2.6"/>`;
const HAIR = line('M-22.5-4L-18.5-5-16.5-12.5Q0-16.5 16.5-12.5L18.5-5 22.5-4', 2.2);
const dots = (dx, dy, r = 2.5) => `<g fill="${B}" stroke="none"><circle cx="${-8.5 + dx}" cy="${dy}" r="${r}"/><circle cx="${8.5 + dx}" cy="${dy}" r="${r}"/></g>`;
const STERN = line('M-15-6.5L-4-2.5M15-6.5L4-2.5', 3) + dots(0, 1.5) + line('M0 4l-1.5 3h2.5', 1.5);
const FACES = [
  // 少しはにかむ。目をそらし、ほほを染める
  line('M-14-4q4-4 8-2M14-4q-4-4-8-2', 1.9) + dots(2, 1) + line('M-18 9l3-5M-14 10l3-5M-10 10l2-4M9 10l2-4M12 10l3-5M16 9l3-5', 1.4) + line('M-5 10.5q6 5.5 11 0', 2.2),
  // 少し緊張。眉を寄せ、汗を1つ
  line('M-15-3l9-3.5M15-3l-9-3.5', 2.2) + dots(0, 1.5) + line('M-6 12.5q3-3 6 0t6 0', 2.2) + shape('M18-9q5 6 0 8-5-2 0-8z', W, 1.6),
  STERN + line('M-7 12.5H7', 2.8),
  // 傷と、少しの涙
  STERN + line('M-6 13.5Q0 9.5 6 13.5', 2.6) + line('M8 15L18 2', 2.2) + line('M9 8.5l5 4M12.5 4.5l5 4', 1.7) + shape('M-12 4.5q5 6.5 0 8.5-5-2 0-8.5z', W, 1.6),
];
// 架空の軍服。国や部隊のしるしは付けない
const UNIFORM = [[-6, -1], [6, 1]].map(([x, side]) => shape(`M${x - 4.5}-27h9V-10h-9z`) + shape(`M${x - 5}-13h10V-3l${side > 0 ? '3 4' : '0 4'}H${x - (side > 0 ? 5 : 8)}l${side > 0 ? '0-4' : '3-4'}z`, B, 1.4)).join('')
  + [-1, 1].map(side => limb([[side * 11, -48], [side * 15, -37], [side * 15, -24]], 5) + palm([side * 15, -23], false, 3.3)).join('')
  + shape('M-12-51Q0-47 12-51L11.5-22H-11.5z') + shape('M-11.5-31H11.5V-27H-11.5z', B, 1) + shape('M-9-43h6v5h-6zM3-43h6v5H3z', W, 1.6) + line('M0-48V-31', 1.5)
  + `<g transform="translate(0 -72)">${HEAD}${line('M-14-1h9M14-1H5', 3)}${dots(0, 4)}${line('M-5 13.5H5', 2.4)}${shape('M-20-9Q-29-20-20-23 0-30 20-23 29-20 20-9z')}${shape('M-21-12Q0-17 21-12V-6Q0-11-21-6z', B, 1)}${shape('M-16-7Q0-12 16-7 10 0 0-1-10 0-16-7z', B, 1)}</g>`;

// look は lookOf の結果。'uniform' か、お金、ポーズ、表情の3けた
export function chara(look) {
  if (look === 'uniform') return UNIFORM;
  const [money, pose, face] = [...look].map(Number), { lower, trunk, upper, front, shake } = body(money, pose);
  const dirt = money ? '' : line('M-17-9l4 2M13 13l4-2M-9 15l4 1', 1.3);
  const head = `<g transform="translate(${[0, -2, 0, 0][pose]} ${pose ? -72 : -69}) rotate(${[0, -7, 0, 5][pose]})">${HEAD}${HAIR}${dirt}${FACES[face]}</g>`;
  return lower + trunk + (front ? head + upper : upper + head) + shake;
}
