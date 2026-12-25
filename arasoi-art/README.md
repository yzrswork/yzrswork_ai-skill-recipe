# arasoi の3Dの絵

`arasoi/img/` の絵を作り直すときに使う。ゲームの実行には要らない。

- `scene.html`: three.js で描く5場面（goal、turn、fight、town、ogp）。カードの面は `arasoi/art.js` の絵をそのまま貼る
- `ogp.html`: ogp の場面に題名を重ねる
- 作り直す: `npm install` のあと `npm run render`（Playwright と Chromium が要る）。`arasoi/img/` に直接書き出す

使っているもの: three.js（MIT）、M PLUS Rounded 1c（SIL Open Font License 1.1）。
