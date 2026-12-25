# M28　未確認分岐と反例を再生する

リポジトリのルートで実行する。開発用の依存をインストール済みなら、Rust 環境は不要。

```sh
pnpm run build:core
pnpm exec playwright install chromium
node examples/test-generation/run.mjs
```

インストール済みの Chrome を使う場合はブラウザのインストールを省き、`REPLAY_CHANNEL=chrome node examples/test-generation/run.mjs`。Vitest だけなら `node examples/test-generation/run.mjs --unit-only`。

## 再生する入力と独立した期待値

| 入力の由来 | 操作列 | レビューした操作後の観測値 |
| --- | --- | --- |
| M10 ユーザー編集の未確認分岐 readOnly | admin が viewer を編集 | viewing |
| M25 失効した応答の反例 | read-A → refresh-B → success-A | reading:A → reading:B → reading:B |

[実行スクリプト](run.mjs) はユーザー編集仕様と既存 Fixture から未確認入力を求める。CSV の添字列は [M25 の検証テスト](../../crates/screen-model/src/flow/order.rs) が最短反例と照合する [共有データ](../../crates/screen-model/tests/stale.trace.json) を読む。操作 ID は M25 の候補と同じ順に与える。外部結果の配送も再現用のボタンとしてモデル化する。実アプリやネットワークの試験は含まない。

[デモ実装](driver.mjs) は要求IDの照合を無効にすると、3手目が preview:A になる。同一の生成物で Vitest と Playwright がそれぞれ CSV だけ失敗し、照合を戻すと両例が通ることを検査する。ブラウザ未導入やテスト未検出は成功とみなさない。生成時間は2ケース両形式を1組として1,000組の準備後、1,000組ずつ7回の中央値を μs で出す。

## アプリへの接続

core の branchCandidates、counterexampleCandidate は期待値なしの候補を返す。generateReplayTests に渡すと pending に候補IDが入り、両形式で test.skip になる。期待値は別途レビューし、各手順に対応する文字列の配列 expected として渡す。部分的な期待値はエラーになる。

戻り値の vitest と playwright は ESM ソース。実行スクリプトは一時ディレクトリに書き出し、終了時に削除する。プロジェクトに保存する場合は、生成ファイルと同じ場所に driver.mjs を置く。

- Vitest は start(initial) が返す dispatch(action) の観測文字列を比較する。
- Playwright は mount(page, initial) で準備し、各操作IDの data-testid をクリックする。観測用要素の data-testid は observation。処理完了後に data-value と1始まりの data-step を更新する。前後で同じ値を期待する手順でも更新完了を待つ。
- 入力項目は有限数・文字列・真偽値・null。初期入力は生成物に含まれるのでテスト用データを使う。ブラウザ側の操作IDは一意にし、期待値はドライバーへ渡さない。
