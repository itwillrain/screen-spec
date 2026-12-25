# M21　CSV再読込の操作列を検査する

[Issue #60](https://github.com/itwillrain/screen-spec/issues/60) の対象は、[CSVの比較用DSL](../../examples/yabane/exchange.screen)に記述した値更新と外部要求を、実行と検証で共有すること。M13で呼び出し側が補っていた set、copy、request をこの例では Rust の呼び出し側に転記しない。既存の YAML と TypeScript Runtime は変更しない。

## 実行例

| 手順 | メッセージ | 状態と観測値 | 要求または拒否 |
| --- | --- | --- | --- |
| 1 | read（first） | reading、候補なし、0件 | parseCsv（first） |
| 2 | success（old、2件） | preview、候補old、2件 | なし |
| 3 | read（next） | reading、候補なし、0件 | parseCsv（next） |
| 4 | read（duplicate） | 変更なし | 拒否 |
| 5 | failure（invalid） | failed、候補なし、エラーinvalid | なし |
| 6 | apply | 変更なし | 拒否 |
| 7 | read（retry） | reading、候補なし、エラーなし | parseCsv（retry） |
| 8 | success（new、1件） | preview、候補new、1件 | なし |
| 9 | apply（入替） | applied、候補new | updatePlan（new、true） |
| 10 | apply（追加） | 変更なし | 拒否 |

[独立した期待値](../../crates/screen-model/tests/exchange.rs)を使って状態と全項目、要求名と引数、拒否理由を照合する。候補消去だけを取り除くと手順3で候補oldが残り、最初の反例になる。手順6の拒否だけを検査するとこの差を見逃す。要求名の誤りは手順1で検出する。

## 試作の規則

- 最初の状態が初期状態。項目は初期値を必須とし、text、bool、count（符号なし32ビット整数）を扱う。型名末尾の ? は初期値と定数代入で null を許す。文字列定数は空白なしの引用符付きトークンに限定する。
- input は操作、outcome は外部結果。from は複数の遷移元を列挙できる。条件は必須の count 項目と0の比較（>）に限定する。0件成功時も preview に進み、反映は拒否する。
- set は定数、copy は同名の必須メッセージ値。重複代入は禁止。request は1操作につき最大1件。型付き引数はメッセージから、型なし引数は全代入後の同名項目から読む。未指定・null・型違いの引数を拒否し、途中の変更を残さない。
- [Session::dispatch](../../crates/screen-model/src/flow/mod.rs) は状態を確定して要求を返す。ホストが解析や反映を実行し、結果を次のメッセージにする。applied は要求を発行した時点。外部での成功や永続化は保証しない。
- Machine::verify は新規Sessionで指定された操作列を再生する。期待値は評価の入力に使わない。全経路の探索、実通信の重複防止は含まない。

## M22　応答が前後する場合

[Issue #61](https://github.com/itwillrain/screen-spec/issues/61) では、1セッションにつき追跡する操作を1種類、処理中の要求を1件に限定する。

- `start parseCsv reject csv:text` は処理中の二重読込を拒否する。`refresh` の `start parseCsv latest csv:text` は引数の検査が成功した時点で前の要求を失効させる。追跡中は通常の input を拒否し、latest のみ状態と条件に従って許可する。
- ホストは発行元の Session と Request.id を対で保持し、結果を同じ Session へ `Message::outcome("success", id, values)` などで返す。ID は1から開始し、失敗後に同じ CSV で read を再試行しても新しい番号になる。自動再送はしない。画面を作り直した場合は古い Session の応答を破棄する。
- `Message::cancel("cancelRead", id)` で idle に戻る。取消は論理的な失効であり、通信の中断はホストが担う。Aを取り消してBを開始すると、Bの処理中でも完了後でもAの成功・失敗・取消は StaleRequest となる。完了済みのBの重複応答も同様に状態を変えない。
- 応答の値が不正なら要求は処理中のまま残る。追跡しない `request updatePlan` の ID は None。今回の Rust 試作では従来の ID なし outcome 呼び出しを廃止した。既存の TypeScript API に変更はない。

## 再現

crates/screen-model ディレクトリで次を実行する。

```sh
cargo test --locked --offline --test exchange
cargo run --release --locked --offline --example measure_flow
```

[計測](../../crates/screen-model/examples/measure_flow.rs)は準備済みの規則を使い、初期化、読込、成功、再読込、失敗の4操作と結果確認を1組とする。1万組の準備後、1万組ずつ9回測った1組あたりの中央値を表示する。コンパイル、I/O、描画は含まない。
