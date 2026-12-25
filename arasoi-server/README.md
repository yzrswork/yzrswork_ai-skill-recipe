# 争いのない世界（仮） 部屋サーバー

ネット対戦の部屋サーバー。Cloudflare Workers + Durable Objects。本番は https://arasoi.yzrs-game.workers.dev 。
ルールは `../arasoi/engine.js` をそのまま使い、ここには書かない。

| ファイル | 役割 |
|---|---|
| `src/index.js` | 入口 Worker。Origin と経路を確かめて DO に渡すだけ |
| `src/room.js` | 部屋。1部屋 = 1 DO。認証、ロビー、対局、期限、配信 |
| `src/registry.js` | 部屋数の上限を守る台帳。全体で 1 DO |
| `src/config.js` | 版番号と上限値 |

```sh
npm ci --prefix arasoi-server                # リポジトリ直下で
node --test tests/arasoi-server.test.mjs     # 統合テスト（約25秒）
npm --prefix arasoi-server run dev           # ローカル起動
npm --prefix arasoi-server run check         # デプロイせずにビルドだけ確かめる
```

## HTTP

`Origin` は `https://yzrswork.github.io` と `localhost`（ポート自由）だけを通す。Origin はブラウザ以外なら偽れるので、本人確認には使わない。

| 要求 | 本文 | 成功（201） |
|---|---|---|
| `POST /rooms` | `{ name }` | `{ v, code, seat: 0, token }`。座席0がホスト |
| `POST /rooms/:code/join` | `{ name }` | `{ v, code, seat, token }` |

失敗は `{ error }`。`token` は復帰にも使う。サーバーは SHA-256 しか持たないので再発行できない。

## WebSocket `/rooms/:code/ws`

つないだら5秒以内に `{ v: 1, type: 'auth', token }` を送り、`snapshot` が届いてから次を送る。

| 送るもの | 内容 |
|---|---|
| `config` | `{ total: 2〜4, appeal: 真偽値 }`。ホスト（`room.host`）だけ、開始前だけ |
| `start` | ホストだけ。空席は CPU で埋まる |
| `again` | 同じメンバーでもう一回。終局後に最初に届くと、部屋がロビーに戻る。ロビーでは、その人が戻ったことになる。対局中なら何も変わらない |
| `leave` | ロビーから出る。席と token は残り、`again` で戻れる |
| `action` | `{ decisionId, actionId, action }`。`actionId` は操作ごとに作る8〜64字の英数字と `_-`。`action` は `arasoi/README.md` の `answer` |
| `ping`（JSON でない文字列） | `pong` が返る。DO を起こさない |

| 届くもの | 内容 |
|---|---|
| `snapshot` | 認証の直後に1回。今の状態と `log`（直近50件の公開イベント） |
| `update` | 状態が変わるたび。今の状態と `events`（その座席向け）。自分の操作が通ったときは `ack: actionId` |
| `error` | `{ error, actionId, decisionId }`。状態は変わっていない |

「今の状態」は `seq`（通し番号）、`now`（サーバー時刻）、`you`、`room`、`view`、`waiting`（誰の判断を待っているか。`by` が `cpu` なら CPU か代打）、`pending`（自分が打つ番のときだけ）。毎回すべて入っているので、差分を組み立てる必要はない。

`room.host` はロビーにいる人のうち席の番号が一番小さい人。`room.seats[].back` が `false` の人は、前の対局から戻っていないか、ロビーから出た人。その本人が結果を見ないまま戻ると、`last` に前の対局の `end` が入る。

切断コード: 4400 形が不正 / 4401 認証失敗 / 4404 部屋がない / 4406 版が違う / 4408 認証の時間切れ / 4409 別の接続に交代 / 4410 部屋の期限 / 4429 送りすぎ / 1003 文字列でない / 1009 4KB 超え

## 期限

- 自分の番は90秒、守備・募集・寄付は60秒。切れたら、その判断だけ CPU が打つ
- 切断しても判断の期限は延びない。切断から90秒たつと、期限の前でも代打になり、戻るまで続く
- 開始のときロビーにいない人（`back` が `false`）は、90秒を待たずに代打になる
- 代打が決まった判断は、本人が戻っても CPU が打つ。次の判断から本人に戻る
- 部屋はロビー30分（作成から）、対局は開始から6時間か終局から2時間の早い方で消える。`again` でロビーに戻ると、そこから30分を数え直す
- Alarm は1部屋に1本。認証待ち、判断の期限、代打、CPU の手番、部屋の期限のうち一番早いものに合わせる

## 作りの約束

- 部屋の状態をメモリに持たない。イベントのたびに SQLite から読むので、休止や再起動の後も同じ動きになる
- 「検証 → `stepGame` → 保存 → 配信」の間に `await` を入れない。書き込みが確定するまでの送信は、DO の output gate が止める
- 判断の番号（`decisionId`）は、同じ部屋なら次の対局でも続きから数える。前の対局の遅れた操作を、次の対局に通さないため
- `src/config.js` の `LIMITS` は環境変数で上書きできる。テストで時間を縮めるためのもので、本番では設定しない
- 保存する形を変えたら `STATE_VERSION`、通信の形を変えたら `PROTOCOL_VERSION` を上げる。エンジンの `RULES_VERSION` を上げるときも `STATE_VERSION` を上げる。版が違う部屋は使えなくなり、次の Alarm で消える
