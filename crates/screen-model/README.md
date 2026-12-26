# screen-model

## M20　週別アサインで試す繰り返し項目

[Issue #59](https://github.com/itwillrain/screen-spec/issues/59) の未公開Rustライブラリ。[比較用DSL](../../examples/yabane/weekly.screen)を読み、[Yabaneの判定表](../../examples/yabane/README.md)を独立したテストで照合する。既存のYAMLとCLIはそのまま利用できる。この試作の文法は公開仕様として未確定。

## 値の扱い

配列の各要素は1セルを表すオブジェクト。週別では `Key::new("a", "2026-12-14")` のようにメンバーIDと週を宣言順に渡す。2つの文字列を別々に比較し、空キーや重複を拒否する。期間の判定結果 inPeriod は外部から渡す。週の書式やカレンダー計算は対象外。

| 入力または状況 | 表示 | 実効値 | 下書き |
| --- | --- | --- | --- |
| 初期レコードに週指定なし | 空欄 | 標準80 | なし |
| 50を消去 | 空欄 | 標準80 | なし |
| 0を入力 | 0 | 0 | 0 |
| 期間外、既存の50あり | 0 | 0 | 50を保持 |
| 期間内に戻す | 50 | 50 | 50 |

入力メッセージの未指定と null は別々のエラーとなり、既存の値を保持する。空文字だけが週指定の解除を意味する。数値入力は有限値を0〜100に制限して四捨五入する。初期データは範囲外なら拒否する。

## 実行の境界

- Model::compile は配列1つ、2列のキー、複数の必須項目、1つの任意の割合、編集可否と派生値を扱う。式は参照、定数0、未指定時の補完、条件による選択に限定する。前方参照は宣言順に依存しない。循環は未選択の分岐も含め、行番号と参照経路を返す。
- Model::bind はレコードをキーで索引化する。配列の表示順は呼出し側で保持する。編集時は該当する1レコードだけを再計算する。
- Table::apply(true) は現在の下書き全体を反映できたときに呼ぶ。false なら反映値を変更しない。永続化や非同期の競合処理は含まない。
- [テスト](tests/weekly.rs)では派生式だけを変えた場合に同じ入力データから新しい実効値を得られることも確認する。

## Rust開発者向けの検査

このディレクトリで以下を実行する。外部クレートは使用しない。フロントエンド利用者のセットアップに変更はない。

```sh
cargo test --locked --offline
cargo clippy --locked --offline --all-targets -- -D warnings
cargo build --release --locked --offline
```

## 編集速度の測定

`cargo run --release --offline --locked --example measure` で [計測例](examples/measure.rs) を実行する。コンパイルは1組1,000回。4・800・8,000セルで末尾セルに明示0と空欄を交互に入力し、派生値を再計算して実効値を照合する。編集は1組1万回。どちらも1組の準備後、9組の1回当たりの中央値をナノ秒で出力する。配列の初期化、全体反映、描画は編集時間に含まない。時間はCIの合否判定に使わない。

## M21・M22　状態遷移と非同期処理

[CSV再読込の操作列](../../docs/domain/exchange-flow.md)で、要求の発行・取消・再試行・応答の照合を検査する。

## M23　ユーザー一覧と確認モーダル

[画面間連携の例](examples/users.screen)を既存の Machine::compile で読み、Session::dispatch で操作する。Session::destination() で表示先名・種別・引数を取得する。画面遷移のない従来の仕様では None を返す。

| 操作 | 表示先と引数 | 下書きと一覧条件 |
| --- | --- | --- |
| 一覧で絞り込み | list(filter) | 絞り込みを更新 |
| 1人を選択 | edit(userId) | 選択したユーザーの値で下書きを開始 |
| 確認を開く | confirm(userId,draft) | 編集内容を提示 |
| 確認を閉じる、または保存失敗 | edit(userId) | 下書きと一覧条件を保持 |
| 編集を取り消す、または保存成功 | list(filter) | 下書きと選択IDを消去、一覧条件を保持 |

- page と modal を使う場合、各状態の表示先を1回ずつ宣言する。引数は宣言済みの同名項目から型を引き継ぐ。遷移先の括弧に必要な項目を列挙する。名前の区切りは空白なしのカンマ。引数不足・余分な引数・重複には、遷移を記述した行番号と項目名を返す。
- 引数には全代入後の値を使う。必須値が null なら遷移と要求発行をまとめて拒否する。画面をまたいで保持する値はセッション内に残り、表示先には宣言した引数だけを渡す。
- 保存要求を出した時点では確認画面に留まる。M22の要求IDが一致する saved を受けて一覧に戻る。モーダルは明示的な状態として扱い、履歴スタックやURL、描画、実際の保存処理はホストが担う。

再現コマンドは `cargo test --locked --offline --test navigation`。例の更新時にも専用CIで検査する。

計測は `cargo run --release --locked --offline --example measure_flow`。navigation_five_steps_ns は初期化、検索、編集開始、確認、保存要求、成功と各操作後の表示先取得を含む。1万組の準備後、1万組ずつ9回の1組あたりの中央値を表示する。I/Oや描画は含まない。

## M24　実行前の検査

このディレクトリで `cargo run --locked --offline --bin screen-check -- examples/users.screen` を実行する。対象は Rust 試作の array と screen。既存の TypeScript CLI は変更しない。

- 終了値 0 は検査範囲内で問題なし。1 は未定義、型の矛盾、到達不能など。2 は外部結果への依存か探索上限。1 と 2 が混在する場合は 1 を優先する。引数やファイルのエラーは 64。
- 診断はファイル名、1始まりの行番号、理由、対象を返す。例えば users.screen の29行目の failed は保存失敗の応答に依存するため unknown-event になる。array はコンパイル時の検査のみ。
- screen は初期状態から dispatch で探索する。状態名、要求の有無、各項目の null・0・その他、外部結果への依存を区別する。現在の条件は count > 0 のみで、入力の 0 を正数に替えても通れる経路は減らないため代表値 1 を使う。等値、否定、値に依存する分岐を追加する際はこの前提を見直す。
- 外部結果なしで通れる経路を優先し、どの経路でも通れない状態と操作を報告する。探索済み状態または待ち行列が上限に達して未検査の経路が残る場合は unknown-limit を返す。CLIの上限は各4096件。

## M25　応答順の検証

`cargo test --locked --offline flow::order` で [検証例](src/flow/order.rs) を実行する。Machine::check_order は入力と取消の順を保ち、発行済み要求の応答を任意の順に差し込む。同じ応答を複数指定すると重複配信になる。各要素の使用は1回まで。拒否された操作は実行可能な列から除外する。

不変条件は「失効した応答は StaleRequest で拒否し、画面、処理中の要求、発行番号を変更しない」。テスト専用の誤ったID付け替えでは read(A) → refresh(B) → success(A) が最短の反例になる。Violation の添字列を元の入力配列に適用して再生できる。通常の実装では同じ4要素から成立する2通りの応答順を検証する。

Report は試行数、完了した列数、最大試行深さを記録する。Verified は指定した有限集合での確認。試行予算や待ち行列4096件の上限による打ち切りは Cutoff、不正な入力値や完了列なしは Unknown。全入力、無限の再試行、実通信は検証範囲に含まない。

measure_flow の static_users_ns はコンパイル済みユーザー例の到達性検査、response_order_ns は4要素の応答順検証。どちらも1万回ずつ9組の中央値。

## M34.2　週別アサインをTypeScriptで実行する

[週別のDSL](../../examples/yabane/weekly.screen)をRustで解析し、複合キー、入力の型、編集条件、依存順に解決した派生値をJSONで出力する。[TypeScriptの実行処理](../../packages/core/src/array-runtime.ts)はこの生成物を読み、1セルの編集時にはそのセルだけを再計算する。画面YAMLの読込や式の再解析は行わない。現時点の対象は繰り返し項目だけで、画面の配置や非同期操作は含まない。内部形式と実行関数は試験用で公開APIには含めない。

リポジトリ直下で次の手順を実行する。RustのテストはCLI出力と保存した生成物の一致を検査する。生成物は手で編集しない。

```sh
cargo run --manifest-path crates/screen-model/Cargo.toml --locked --offline --bin screen-check -- examples/yabane/weekly.screen --array-ir > crates/screen-model/tests/weekly.generated.json
cargo test --manifest-path crates/screen-model/Cargo.toml --locked --offline
pnpm exec vitest run packages/core/test/array-runtime.test.ts
pnpm --filter @screen-spec/core run build
node crates/screen-model/examples/measure-array.mjs
```

日付から期間内かを判定し、入力を0〜100の整数に補正するのはTypeScript側の呼び出し元の責務。週指定なしは項目の省略、編集時の解除は空文字で表す。標準101通り、週指定102通り（指定なしを含む）、期間内外2通りの計20,604通りで表示値と実効値を検査する。日付計算や任意の操作列はこの全数検査の範囲外。

計測は上のRustの編集速度と同様に、4・800・8,000セルの末尾で0と空欄を交互に入力し、実効値を読む。TypeScriptでは正規化後の数値を渡す。どちらも初期化、全体反映、描画を含まない。

## M34.2　画面の検査と操作の再生

リポジトリ直下で実行する。CLIにはRustバイナリを同梱していない。同じリビジョンでビルドした実行ファイルを絶対パスで指定する。

```sh
cargo build --manifest-path crates/screen-model/Cargo.toml --bin screen-check --locked --offline
export SCREEN_SPEC_COMPILER="$PWD/crates/screen-model/target/debug/screen-check"
pnpm run build:cli
node packages/cli/dist/index.js validate examples/yabane/screens/weekly.screen examples/yabane/screens/exchange.screen
node packages/cli/dist/index.js compile examples/yabane/screens/weekly.screen --viewer
# 単体フローの回帰用入力。画面全体の再生例は docs/domain/viewer-ir.md を参照
node packages/cli/dist/index.js trace examples/yabane/exchange.screen crates/screen-model/examples/exchange.trace.json
```

`compile` は成功時に1画面のIRだけを標準出力に書く。`validate` は複数の .screen を個別に検査する。画面の診断は終了値1、引数やファイルの不備は2。YAMLは別の呼び出しで検査する。

[3画面の例](../../docs/domain/action-grammar.md)の最初の画面を Cart.screen に保存すると、次のコマンドで検査できる。

```sh
node packages/cli/dist/index.js validate Cart.screen --contracts crates/screen-model/examples/contracts.tsv
```

[外部契約の例](examples/contracts.tsv)は試験用。各行に操作名、read または change、戻り値の型、引数の型を順番にタブで区切って記す。引数は0個以上。型名には配列の [] と省略可能な値の ? をこの順で付けられる。重複定義や未登録の呼出先はエラー。型名は外部の不透明な型も許す。実際のAPI応答の構造を保証するものではない。

[再生例](examples/exchange.trace.json)は flow-v1 のイベント列。外部処理は行わず、reply と cancel の to で要求を出したステップ番号（1始まり）を指定する。各操作後に observe の受信値と probe の操作可否を返す。入力や要求の引数は出力しない。指定した受信値は出力するため、例には架空の値を使う。

| ステップ | 状態 | received.count | available.apply |
| --- | --- | --- | --- |
| 1・3・5 | reading | キーなし（未観測） | false |
| 2 | preview | 0 | false |
| 4 | preview | 2 | true |
| 6 | failed | キーなし（候補破棄） | false |

取消後の応答など、定義済みの操作が拒否された場合は accepted が false になり、状態を保持して次のステップを処理する。不明な操作名や存在しない要求への参照は再生例の誤りとして終了値2を返す。

### API応答を受け取るとき

Rustが各 call に契約の戻り値型を resultType として保存する。試験版の古い画面IRにはこの情報がないため、call を含む場合は同じ .screen と外部契約から再生成する。週別・CSVの形式は変更しない。

Runtimeは成功時に戻り値を使わない操作でも型を確認する。例えば Lab.setPower の結果が文字列の "true" なら再照会は始まらない。宣言済みモデルは必須項目と型を検査し、追加項目は許す。画面に構造の定義がない Receipt などはオブジェクトであることだけを確認する。内部の項目や業務上の正しさまでは保証しない。

形式が合わない返信は false を返す。状態、保留中の要求、メッセージを保持し、同じ要求IDに正しい返信を渡せる。注文の成立が不明なら、ホスト側で再送を避けて unknown を通知する。Runtimeは通信や自動再試行を行わない。
