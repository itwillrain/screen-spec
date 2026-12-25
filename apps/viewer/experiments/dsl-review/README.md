# 専用DSLの動作確認

#122 / #116 / #186 の合流前に、既存の単体IRとRuntimeから読める情報を確認するためのローカル実験。通常ViewerやPagesには含めない。3つの入力例の項目名・操作名を使うため、任意の画面を描画する機能はない。

## 起動

依存導入済みのリポジトリ直下で次を実行する。

```sh
pnpm --filter @screen-spec/core run build
cargo build --locked --manifest-path crates/screen-model/Cargo.toml --bin screen-check
pnpm --filter @screen-spec/viewer run review:dsl
```

表示されたローカルURLを開く。終了は Ctrl+C。実行時に各原本を `screen-check FILE --ir` でコンパイルし、原文と生成結果を実験用の dist に含める。定義を変更したら再起動する。信頼できるローカルの生成物だけを使う。既存のコンパイラを指定する場合は環境変数 `SCREEN_CHECK` に絶対パスを渡す。

## 表示の確認

| 原本 | 操作と期待値 | 現時点の境界 |
| --- | --- | --- |
| examples/yabane/exchange.screen | 未観測 → 0件 → 2件 → 読込失敗。再読込の失敗後は未観測。取消後の遅延応答は拒否。2件の反映では入替の引数を変更でき、反映後の2件は再実行不可。 | 受信有無は received、可否は available で読む。入替欄はテスト引数。表示条件は未接続。 |
| examples/yabane/weekly.screen | 期間外の表示0と下書き50を比較。期間内に戻して0を入力し、空欄に戻すと実効値80。別の行は70を保持。 | 配列の get と editable を使う。反映と画面遷移の同時確定は未接続。 |
| experiments/ir-verification/catalog.screen | 商品aとbに3を入力。aだけ拒否され、bを選ぶと選択先がbになる。 | 行キーと親を含む項目IDを渡す。事前の可否は推測せず、実際の操作結果を示す。 |

画面を切り替えるかリセットすると状態を破棄する。CSVは合成した応答を使い、外部APIを実行しない。生成結果と原文を展開して確認できる。次は共通IRの参照確定後に、表示・操作可否・拒否理由・宣言位置の対応を照合する。

## 自動確認

PlaywrightのChromiumを導入済みの環境で次を実行する。既存のChromiumは環境変数 `CHROMIUM_PATH` で指定できる。

```sh
pnpm --filter @screen-spec/viewer run review:dsl --check
```

320px幅で上記の手順と初期化、ソース・IRの表示、横はみ出しを確認して終了する。通常CIの実行対象には加えない。期待値はこの実験の回帰検査用。#123 の独立評価と性能計測は別途行う。
