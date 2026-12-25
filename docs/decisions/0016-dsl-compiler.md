# ADR 0016 — 次世代DSLのコンパイラをRustで段階的に導入する

- ステータス　Accepted（技術選定。移行は未完了）
- 決定日　2026-12-25
- 関連　[M19 #58](https://github.com/itwillrain/screen-spec/issues/58) ／ [ADR 0014](0014-npm-package-boundary.md)

## 決定

新しい画面仕様の記述には専用DSLを採用する。Rustで解析、型検査、参照解決と検証を実装し、CLIとブラウザ向けWasmで共有する。記述形式と実行側の間には言語に依存しない中間表現を置く。検証用の期待値は実行規則から分離する。試作の構文や中間表現のバイト列は公開仕様として固定しない。

TypeScriptのRuntime、React連携、Viewerを継続利用する。アプリは生成済みのコードを使う。ブラウザでの編集や検証に必要な場合だけWasmを読み込む。利用者はnpm経由で導入でき、Rustの準備はコンパイラ本体の開発者に限る設計とする。

## 判断の根拠

[記法比較 #75](https://github.com/itwillrain/screen-spec/pull/75) と [規模別試験 #77](https://github.com/itwillrain/screen-spec/pull/77) で、独自DSLから既存の評価処理を利用できた。TypeScriptで実装した試作でも300項目の変更画面の検査は1ms未満だった。現行coreを一括移植する根拠はない。

[GoとRustの比較 #79](https://github.com/itwillrain/screen-spec/pull/79) では両方が同じ中間表現と診断を返した。判断に最も影響したのはブラウザへの配布量と初回利用の待ち時間だった。

| 限定文法の試作 | Rust | Go |
| --- | ---: | ---: |
| Wasmと接続用JSのgzip合計 | 17,049 B | 779,050 B |
| Chromium初回300操作、通信を除く | 2.8 ms | 22.9〜26 ms |
| CLI起動込み300操作 | 2.23〜2.62 ms | 2.70〜4.15 ms |

[初回ログ](https://github.com/itwillrain/screen-spec/actions/runs/51727185827/job/159907489111) ／ [再計測](https://github.com/itwillrain/screen-spec/actions/runs/51727407968/job/159908201617)

GoはJSとの接続が簡潔で、変更なしのビルドはキャッシュを利用できる。Rustではメモリの受け渡し、OS別ビルド、Wasm配布の保守を引き受ける。試験対象はLinux x64とChromiumの小型実装。完全な言語、他OS、Safari、同条件でのTypeScript版との比較は未検証。

## 移行と見直し

1. [M20 #59](https://github.com/itwillrain/screen-spec/issues/59) の週別アサインを先行例とする。メンバーIDと週をキーに、並べ替え後も同じセルを編集できることを確かめる。空欄で週指定を消すと標準80%、明示0は0%、期間外では50%を保持して0%を表示する。下書きと反映値を別々に照合する。元の[判定例](../../examples/yabane/README.md)を参照する。
2. 同じ入力と独立した期待値で、既存の評価器と新しい生成物を比較する。既存のYAML仕様とCLIは維持し、同じ画面の正本を二重に管理しない。差が出た画面は切り替えず既存経路を使う。
3. 配布前に対応OSでのnpm導入、ブラウザ初回起動、変更時の診断、生成物の性能を再測定する。実際の文法で配布や保守の負担が便益を上回る場合は採用範囲を再検討する。

本決定でv0.1の構文、公開API、npmパッケージの境界は変わらない。
