# 操作条件の照合（#105）

[送信画面](complete.screen)と[独立した期待表](cases.json)で、接続・処理中・送信対象の3条件を調べる。公開Viewerの画面一覧には追加しない。

## 初期化と観測を分ける

- 新規セッションの `createCompiledRuntime`・`trace`・`verifyIr` は宣言した初期値を使う。`pending: bool = false` は省略時も既知の false になる。未取得なら送信を止めたいホスト提供値には `data { pending: bool? }` を使い、`pending != null` で確認する。処理中を表す `action名.pending` や利用者のチェックボックスとは別の値。
- 現時点の観測には `@screen-spec/core/runtime` の `prepareButtonObservation(ir, "complete", "idle")` を一度呼び、返った関数に各入力を渡す。対象は同一版のコンパイラが出力した通常画面の同期ボタン。ボタンIDは親を含む。CLIの `verify` は操作IDを取り、対応するボタンで同じ判定を行う。各評価は独立で実際の送信はしない。
- 判定前に全データ・下書きの自分自身のプロパティと型を検査する。入力は bool、string、int、money とその任意型。数値は安全な整数のみ。型変換はしない。省略と明示的な undefined は異なる。入力不備は式の短絡より先に報告する。
- 状態・表示条件・操作条件をRuntimeで評価する。論理積と論理和は左から短絡。型が合わない比較や未知の参照はRustでコンパイル時に拒否する。配列・モデル値、APIを含む画面、未宣言の状態やボタンはこの観測関数の準備時点で拒否する。権限、非同期応答、到達可能性は保証しない。

| 観測入力 | 結果 | verifyの終了値 |
| --- | --- | --- |
| connected、pending、todoがreadyの順に101 | selected、savingに遷移可能 | 3（禁止という仮説に反例） |
| その他7通り、または明示したnullのpending | denied | 0 |
| pendingキーなし | inconclusive / missing-input | 4 |
| pendingが文字列、明示的なundefinedなど | inconclusive / type-mismatch | 4（undefinedはJSのみ） |

`selected` のときだけボタンを有効にする。新規セッションでpendingを省略した場合はnullに初期化して拒否する。観測で省略した場合は証拠不足のため判定不能になる。型違いの新規セッションは初期化エラーで、verifyIrの検証済み件数は0。

## 再現

リポジトリ直下で依存導入・パッケージのビルド後に実行する。実行例はLinux。

```sh
cargo build --manifest-path crates/screen-model/Cargo.toml --bin screen-check --locked --offline
export SCREEN_SPEC_COMPILER="$PWD/crates/screen-model/target/debug/screen-check"
export SCREEN_CHECK="$SCREEN_SPEC_COMPILER"
node --test --test-name-pattern='M35:' packages/cli/test/screen.e2e.mjs
pnpm --filter @screen-spec/viewer run build
pnpm --filter @screen-spec/viewer run check:dsl
node experiments/m35-conditions/bench.mjs packages/core/dist
```

Viewerの検査にはPlaywrightのChromiumが必要。ローカルの索引応答にコンパイル済みの画面と入力だけを渡し、320px・1280pxで実際のボタンと判定表示を照合する。期待値はブラウザに渡さない。CLI結合試験では条件を1つずつ除き、001、111、100がそれぞれ追加で許可されることも検査する。

計測は比較するビルド済みcoreのdistを引数に並べる。各版の同じ操作でガードのみ単一比較に差し替えた対照と、元の複合条件を比較する。準備済みの判定を許可・拒否交互に1万回、ウォームアップ1回、順序を反転しながら9回。プロセス起動・コンパイル・描画は対象外。

## 互換性

#73 の公開・互換性確定は保留。旧YAMLの #101 はパースできても `createScreenRuntime` の評価範囲が単一の等価・不等価比較に限定される。論理積は8件とも unsupported-expression で、denied として集計しない。この変更で旧形式の実行範囲や公開DSLの構文は増やさない。
