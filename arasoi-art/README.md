# arasoi の3Dの絵

`arasoi/img/` の絵を作り直すときに使う。ゲームの実行には要らない。

- `scene.html`: three.js で描く3場面（turn、fight、ogp）。カードの面は `arasoi/art.js` の絵をそのまま貼る
- 対局中の町と、あそびかたの町の絵は、ここではなく `arasoi/town.js` の SVG（以前の立体の町は git の履歴にある）
- `ogp.html`: ogp の場面に題名を重ねる
- 作り直す: `npm install` のあと `npm run render`（Playwright と Chromium が要る）。`arasoi/img/` に直接書き出す

使っているもの: three.js（MIT）、M PLUS Rounded 1c（SIL Open Font License 1.1）。
