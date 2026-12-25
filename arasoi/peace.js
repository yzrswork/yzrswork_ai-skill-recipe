// 裏エンディングと「平和に解決した！」の判定。結果の見せ方だけに使い、勝敗には触らない。画面に触らない。
import { CARDS, START_GOLD } from './engine.js';

const decked = (...kinds) => Object.values(CARDS).filter(c => kinds.includes(c.kind)).reduce((sum, c) => sum + c.count, 0);
const ARMS = decked('attack', 'event', 'defense');

// 全員が最後までお金の山札だけを引いたか。
// お金の山札は1手番に1枚しか減らないので、手番の数がはじめの山札の枚数と同じなら、ほかの行動は1回もない。
// 山札がなくなった時点で、お金カードは全部だれかの手札にある（2人戦で抜いた分を除く）
export function isPeace({ reason, turns, table }, startGold = START_GOLD) {
  const all = table.reduce((sum, p) => sum + p.gold.length, 0);
  return reason === 'empty' && turns === all - table.length * startGold;
}

// 攻撃と守備の山札から引いた枚数。はじめに配る守備1枚ずつは数えない
export const armsDrawn = ({ decks, players }) => ARMS - players.length - decks.attack - decks.defense;

// 攻撃があったかを、届いた出来事から覚える。seen は対局ごとに空で始める。同じ出来事を2回渡してもよい
export function watchPeace(seen, { type }) {
  if (type === 'start') seen.start = true;
  else if (type === 'attack') seen.attack = true;
}

// 結果の見出しを「平和に解決した！」にするか。条件を変えるときはここだけ
// 始まりを見ていないとき（長い対局の途中で開き直したとき）は、攻撃がなかったと言い切れないので出さない
export const isSettled = ({ reason }, seen) => reason === 'empty' && seen.start === true && !seen.attack;
