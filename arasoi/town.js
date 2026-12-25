// 手札の様子を町の絵で見せる。受け取るのは engine.js の townOf の結果だけ（枚数そのものは知らない）
const MONEY = ['壊れた町', '平和な町', 'バブルな人々'];
const DEFENSE = ['', 'ミサイル設置', '戦闘機が飛行中'];
export const townText = t => [MONEY[t.money], DEFENSE[t.defense], t.soldiers ? `兵隊${t.soldiers}人` : ''].filter(Boolean).join('、');
export const SKY = ['#c8bdb9', '#bfe0e6', '#f7d59a'];
export const SKY_GONE = '#cfd3c8';

const BASE = ['ruins', 'peace', 'city'];
export const art = name => new URL(`img/town/${name}.webp`, import.meta.url).href;
// 初めて出る瞬間に遅れないよう、先に読んでおく
for (const name of [...BASE, 'gone', 'soldier', 'missile', 'jet', 'wall', 'stone', 'shell', 'rocket', 'cash', 'boom1', 'boom2', 'boom3', 'boom4']) new Image().src = art(name);

const picture = (name, className) => Object.assign(new Image(), { src: art(name), alt: '', className, draggable: false });
const MOTION = {
  up: [{ transform: 'translateX(-50%) translateY(22%) scaleY(.7)' }, { transform: 'translateX(-50%) scaleY(1.06)', offset: .7 }, { transform: 'translateX(-50%)' }],
  down: [{ transform: 'translateX(-53%)' }, { transform: 'translateX(-47%)' }, { transform: 'translateX(-52%) scaleY(.9)' }, { transform: 'translateX(-50%)' }],
};

// 1つの国の町。同じ要素を使い回し、変わったところだけを動かす。update(null) は脱落
export function makeTown(still = false) {
  const el = document.createElement('span'), base = picture('ruins', 'base'), army = document.createElement('span'), launcher = picture('missile', 'launcher');
  const jets = [picture('jet', 'jet'), picture('jet', 'jet second')];
  el.className = 'town'; army.className = 'army';
  el.setAttribute('role', 'img');
  el.append(base, ...jets, army, launcher);
  let level;
  return { el, update(t) {
    const next = t ? t.money : -1;
    if (next !== level) {
      base.src = art(t ? BASE[t.money] : 'gone');
      if (level !== undefined && !still) base.animate(MOTION[next > level ? 'up' : 'down'], { duration: 380, easing: 'ease-out' });
      level = next;
    }
    launcher.hidden = !t?.defense;
    for (const j of jets) j.hidden = !(t?.defense > 1);
    const soldiers = t?.soldiers ?? 0;
    while (army.children.length > soldiers) army.lastChild.remove();
    while (army.children.length < soldiers) { const s = document.createElement('i'); s.append(picture('soldier', '')); army.append(s); }
    el.setAttribute('aria-label', t ? townText(t) : '更地');
  } };
}
