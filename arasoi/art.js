// カードの絵。すべてコードで描いた SVG（外部素材なし）。枠は 100 x 84。
import { CARDS } from './engine.js';

const note = (label, tone, extra = '') => `
  <rect x="8" y="16" width="84" height="52" rx="4" fill="${tone}"/>
  <rect x="13" y="21" width="74" height="42" rx="2" fill="none" stroke-width="1.4"/>
  <g fill="none" stroke-width="1" opacity=".45">
    <ellipse cx="50" cy="42" rx="33" ry="11"/><ellipse cx="50" cy="42" rx="33" ry="11" transform="rotate(24 50 42)"/>
    <ellipse cx="50" cy="42" rx="33" ry="11" transform="rotate(-24 50 42)"/></g>
  <circle cx="50" cy="42" r="15" fill="var(--paper)"/>${extra}
  <text x="50" y="47.5" text-anchor="middle" font-size="15" font-weight="900" fill="var(--ink)" stroke="none">${label}</text>`;

const flag = body => `<path d="M16 8v70" stroke-width="4"/><path d="M16 12q17-7 34 0t34 0v36q-17 7-34 0t-34 0z" fill="#dfe5dc"/>${body}`;

const ART = {
  // 攻撃: 石つぶて、大砲、ミサイル
  atk2: `<path d="M50 78V54M50 54Q30 50 30 22M50 54Q70 50 70 22" fill="none" stroke-width="8"/><path d="M50 78V54M50 54Q30 50 30 22M50 54Q70 50 70 22" fill="none" stroke="#a9744a" stroke-width="3.5"/>
    <path d="M30 24Q50 48 70 24" fill="none" stroke="var(--red)" stroke-width="4"/><circle cx="50" cy="32" r="9" fill="#b9bfb8"/>`,
  atk3: `<path d="M30 50L74 18l12 16L46 66z" fill="#5d6b69"/><path d="M70 14l20 24" stroke-width="7"/><circle cx="34" cy="60" r="17" fill="#a9744a"/><circle cx="34" cy="60" r="5" fill="var(--paper)"/>
    <path d="M34 43v34M17 60h34" stroke-width="2"/><path d="M14 46q-8-8-2-16" fill="none" stroke="var(--red)" stroke-width="4"/>`,
  atk4: `<g transform="rotate(38 50 42)"><path d="M40 62V26q0-14 10-24 10 10 10 24v36z" fill="#eef0e6"/><path d="M41 22q1-11 9-20 8 9 9 20z" fill="var(--red)"/><path d="M40 46L28 64h12zM60 46l12 18H60z" fill="var(--red)"/><circle cx="50" cy="34" r="4.5" fill="#8fb4c4"/><path d="M43 64l7 18 7-18z" fill="#e8b54a"/></g>`,
  // 守備: 板の盾、鉄の盾、城壁
  def1: `<path d="M24 14h52v34q0 20-26 30-26-10-26-30z" fill="#b98556"/><path d="M41 14v60M59 14v60" stroke-width="2"/><path d="M24 34h52" stroke-width="6"/><path d="M24 34h52" stroke="#d9b98c" stroke-width="2"/>`,
  def2: `<path d="M50 6q14 9 30 9v28q0 24-30 36-30-12-30-36V15q16 0 30-9z" fill="#7fa3b5"/><path d="M50 16q10 6 20 7v20q0 17-20 26z" fill="#a9c6d2" stroke="none"/><path d="M50 6v73M20 36h60" stroke-width="2.4"/><circle cx="50" cy="36" r="7" fill="#e8b54a"/>`,
  def3: `<path d="M8 76V26h12v8h10v-8h12v8h16v-8h12v8h10v-8h12v50z" fill="#93aab0"/><path d="M8 50h84M8 63h30M62 63h30M22 50v13M78 50v13M34 38v12M66 38v12" stroke-width="2"/><path d="M38 76V62q0-11 12-11t12 11v14z" fill="#4c4038"/><path d="M50 26V6l16 6-16 6" fill="#4f7f99"/>`,
  // イベント
  evNoWeapon: `<path d="M22 74L62 26" stroke-width="7"/><path d="M22 74L62 26" stroke="#aeb7b2" stroke-width="2.5"/><path d="M50 78q-4-24-2-34" fill="none" stroke="#6f9a62" stroke-width="4"/>
    <path d="M48 58q-18-2-20-16 17 0 20 16zM49 48q16-2 18-16-16 1-18 16z" fill="#9cc48b"/><g transform="translate(50 26)"><path d="M0-18q9 2 6 11 9-1 10 7-3 8-11 4 0 9-8 9-6-5-1-11-9 1-10-7 3-8 10-4-2-7 4-9z" fill="#fbf7ea"/><circle r="4.5" fill="#e8b54a"/></g>`,
  evDisaster: `<path d="M6 76L36 32h28l30 44z" fill="#8a7566"/><path d="M36 32h28l-7 13-7-6-7 8z" fill="var(--red)"/><path d="M34 26q-14 0-12-11Q32 2 44 8q8-9 19 0 15-2 14 11-4 8-14 7z" fill="#c9cfca"/><path d="M82 28l-9 14h9l-6 14" fill="none" stroke="#d99b2b" stroke-width="4"/>`,
  evNoHunger: `<path d="M20 42Q24 18 50 16q26 2 30 26z" fill="#fffaf0"/><path d="M12 42h76q-2 28-26 32H38Q14 70 12 42z" fill="#c9654a"/><path d="M34 32l5-2M48 26h5M60 33l5 2" stroke-width="2"/><path d="M38 10q-4-4 0-8M50 8q-4-4 0-8M62 10q-4-4 0-8" fill="none" stroke-width="2" opacity=".55"/>`,
  evAlien: `<path d="M36 44L22 80h56L64 44z" fill="#d8ecaa" opacity=".9" stroke="none"/><path d="M32 32q0-22 18-22t18 22z" fill="#c4e0e4"/><circle cx="50" cy="24" r="7" fill="#8fbf6a"/><circle cx="47.500" cy="23" r="1.300" fill="var(--ink)" stroke-width="1"/><circle cx="52.500" cy="23" r="1.300" fill="var(--ink)" stroke-width="1"/><ellipse cx="50" cy="38" rx="40" ry="11" fill="#97a5b5"/><g fill="#e8b54a" stroke-width="1.500"><circle cx="24" cy="39" r="3"/><circle cx="41" cy="42" r="3"/><circle cx="59" cy="42" r="3"/><circle cx="76" cy="39" r="3"/></g><path d="M42 70h16v-7l-8-5-8 5z" fill="#7fa3b5"/>`,
  // 金
  g10: note('1千', '#cfd8c0'),
  g50: note('5千', '#e2cfa0'),
  g100: note('1億', '#e8b54a'),
  gDebt: `<path d="M8 16h84v52l-9-6-9 6-9-6-9 6-9-6-9 6-9-6-9 6-9-6-13 6z" fill="#6b6472"/><circle cx="50" cy="38" r="17" fill="#2c2833"/><path d="M33 38q8-16 17-6t17 4M33 42q10 12 18 3t16-1" fill="none" stroke="#a79fb3" stroke-width="2"/><text x="50" y="43" text-anchor="middle" font-size="14" font-weight="900" fill="#fbf7ea" stroke="none">-1兆</text>`,
  gOut: flag('<path d="M37 20l26 22M63 20L37 42" stroke-width="6"/>'),
  gOil: flag('<path d="M50 17q-13 15-13 21a13 12 0 0 0 26 0q0-6-13-21z" fill="#38323a"/><path d="M44 38q0 6 5 7" fill="none" stroke="#e8b54a" stroke-width="2.500"/>'),
};

const SHORT = { evNoWeapon: '武器の無い<br>世界', evNoHunger: '飢餓の無い<br>世界', evAlien: 'エイリアン<br>襲撃', evDisaster: '天変地異', gOil: '非加盟国<br>（油田有）' };
const svg = body => `<svg viewBox="0 0 100 84" aria-hidden="true" stroke="var(--ink)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;

export function face(type) {
  const c = CARDS[type];
  const corner = c.power ? `<b class="pow">${c.power}</b>` : '';
  const label = c.power ? (c.kind === 'attack' ? '攻撃' : '守備') : SHORT[type] || c.name;
  return `${corner}${svg(ART[type])}<span class="lbl">${label}</span>`;
}

const BACK = {
  attack: '<path d="M26 66L70 18M74 66L30 18M22 54l16 16M78 54L62 70" fill="none" stroke-width="6"/>',
  defense: '<path d="M50 12q12 7 26 7v24q0 20-26 30-26-10-26-30V19q14 0 26-7z" fill="none" stroke-width="6"/>',
  gold: '<circle cx="50" cy="42" r="28" fill="none" stroke-width="5"/><path d="M38 26l12 16 12-16M50 42v20M39 46h22M39 54h22" fill="none" stroke-width="5"/>',
};
export const back = kind => svg(BACK[kind]).replace('var(--ink)', 'currentColor');
