// 対局中の演出。どれも裏で流れ、進行は待たせない（待つ長さは main.js の wait が決める）
import { art } from './town.js';

const SHOT = { 2: ['stone', 22], 3: ['shell', 24], 4: ['rocket', 58] };
const BOOM = { 2: 34, 3: 52, 4: 78 };

// pace は演出の速さ（はやい、通信の追いつき）。still なら動きを出さない
export function makeFx({ pace, still }) {
  // 横は町の絵の真ん中に合わせる（自分の欄では、町が欄の真ん中とは限らない）
  const center = el => {
    const r = el.getBoundingClientRect(), town = (el.querySelector('.town') ?? el).getBoundingClientRect();
    return [town.left + town.width / 2, r.top + r.height * .62];
  };
  function sprite(name, [x, y], width) {
    const el = Object.assign(new Image(), { src: art(name), alt: '', className: 'fx' });
    el.style.cssText = `left:${x}px;top:${y}px;width:${width}px`;
    document.body.append(el);
    return el;
  }
  const play = (el, frames, options) => { el.animate(frames, { fill: 'both', ...options, duration: options.duration * pace(), delay: (options.delay ?? 0) * pace() }).onfinish = () => el.remove(); };
  // 山なりに飛ばす。turn なら進む向きに頭を向ける
  function arc(name, from, to, { width, duration, delay = 0, lift, turn = false, spin = 0 }) {
    const [x0, y0] = center(from), [x1, y1] = center(to), N = 10;
    const at = k => [(x1 - x0) * k, (y1 - y0) * k - Math.sin(Math.PI * k) * lift];
    play(sprite(name, [x0, y0], width), Array.from({ length: N + 1 }, (_, i) => {
      const k = i / N, [x, y] = at(k), [ax, ay] = at(k - .01), [bx, by] = at(k + .01);
      return { transform: `translate(-50%,-50%) translate(${x}px,${y}px) rotate(${turn ? Math.atan2(by - ay, bx - ax) : spin * k}rad)`, opacity: 1 };
    }), { duration, delay, fill: delay ? 'forwards' : 'both' });
  }
  const run = fn => (from, ...rest) => { if (!still && from) fn(from, ...rest); };
  return {
    shoot: run((from, to, power, duration) => {
      const [name, width] = SHOT[power];
      if (to) arc(name, from, to, { width, duration, lift: power === 4 ? 90 : 46, turn: power === 4, spin: power === 2 ? 9 : 0 });
    }),
    cash: run((from, to, count) => {
      if (to) for (let i = 0; i < Math.min(count, 6); i++) arc('cash', from, to, { width: 34, duration: 340, delay: i * 70, lift: 40 });
    }),
    // 当たった瞬間に少し止め、それから広がる
    boom: run((el, power) => {
      [1, 2, 3, 4].forEach((n, i) => play(sprite(`boom${n}`, center(el), BOOM[power] * [.6, .9, 1, 1][i]),
        [{ opacity: 1, transform: 'translate(-50%,-50%)' }, { opacity: 1, transform: `translate(-50%,${n === 4 ? -75 : -50}%)` }],
        { duration: [70, 70, 90, 220][i], delay: [0, 70, 140, 230][i], fill: 'none' }));
    }),
    wall: run(el => {
      play(sprite('wall', center(el), 74), [{ opacity: 0, transform: 'translate(-50%,20%)' }, { opacity: 1, transform: 'translate(-50%,-55%)', offset: .18 }, { opacity: 1, transform: 'translate(-50%,-50%)', offset: .85 }, { opacity: 0, transform: 'translate(-50%,-30%)' }], { duration: 950 });
    }),
    shake: run((el, px) => {
      el.animate([0, 1, -1, .6, -.4, 0].map(k => ({ transform: `translate(${k * px}px,${-k * px * .5}px)` })), { duration: 240 * pace() });
    }),
    clear() { document.querySelectorAll('.fx').forEach(el => el.remove()); },
  };
}
