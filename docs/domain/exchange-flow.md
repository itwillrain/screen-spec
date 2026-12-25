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
- Machine::verify は新規Sessionで指定された操作列を再生する。期待値は評価の入力に使わない。全経路の探索、実通信の重複防止、要求IDによる遅延応答の照合は含まない。単一読込と対応する応答1件を前提とし、競合はM22で扱う。

## 再現

crates/screen-model ディレクトリで次を実行する。

```sh
cargo test --locked --offline --test exchange
cargo run --release --locked --offline --example measure_flow
```

[計測](../../crates/screen-model/examples/measure_flow.rs)は準備済みの規則を使い、初期化、読込、成功、再読込、失敗の4操作と結果確認を1組とする。1万組の準備後、1万組ずつ9回測った1組あたりの中央値を表示する。コンパイル、I/O、描画は含まない。
