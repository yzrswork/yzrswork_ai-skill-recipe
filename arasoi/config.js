// ネット対戦の接続先。独自ドメインへ移すときは、この1行だけを書き換える。
export const SERVER_URL = 'https://arasoi.yzrs-game.workers.dev';

// 手元で動かしているときだけ、?server=http://localhost:8787 で接続先を変えられる。
// 公開ページでは無視する（細工したリンクで、よそのサーバーへつながせない）
export function serverFor({ hostname, search }) {
  return (hostname === 'localhost' && new URLSearchParams(search).get('server')) || SERVER_URL;
}
