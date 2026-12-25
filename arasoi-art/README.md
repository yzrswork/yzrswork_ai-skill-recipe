# arasoi の3Dの絵

`arasoi/img/` の絵を作り直すときに使う。ゲームの実行には要らない。

- `scene.html`: three.js で描く3場面（turn、fight、ogp）。カードの面は `arasoi/art.js` の絵をそのまま貼る
- `town.html`: 対局中の町と、演出用の小さな絵。斜め見下ろしで描いてから、縮めて色数を減らす。あそびかたの goal と town も、この絵を組んで作る。ここだけ作り直すなら `npm run render -- town`
- `ogp.html`: ogp の場面に題名を重ねる
- 作り直す: `npm install` のあと `npm run render`（Playwright と Chromium が要る）。`arasoi/img/` に直接書き出す

使っているもの: three.js（MIT）、M PLUS Rounded 1c（SIL Open Font License 1.1）。
