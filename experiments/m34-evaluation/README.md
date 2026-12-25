# FORMSで購入条件の変更を評価する

[M34.7](https://github.com/itwillrain/screen-spec/issues/123) ・ [M34.8](https://github.com/itwillrain/screen-spec/issues/124) ・ [合格基準](https://github.com/itwillrain/screen-spec/issues/159)

**搬入確認欄を追加しても、購入条件に結び付け忘れると型検査を通る。** まず、見積に同意済みでも搬入未確認なら確認画面に進めないという期待値 R1 を、独立した操作テストとして残したい。文法を増やす前に、この例を検証から実行まで通す。

## M34.7 何が検出できたか

[固定版のCart](https://github.com/itwillrain/screen-spec/blob/7f242e051c65259622dd73ba483b8872d52eb1ba/docs/domain/action-grammar.md) に搬入確認を追加した。一つの要件変更で、下書きの初期値、入力欄、共有条件 canBuy の **3か所** を手で指定する。確認と確定は同じ条件を参照するので個別修正は0か所。実験ではこの変更をメモリ内で再現する。

[期待値11件と変更例](cases.json) を先に固定した。下表は仕様を読んだ結果と、各変更を単独で入れた際の M34.1 実験用 check の判定。実際の決済、画面操作、Rustや製品版の形式検証は実行していない。

|対象|仕様から追えた範囲|単独の変更と判定|
|---|---|---|
|S1・S2 商品選択|取得後の数量範囲、空カート、見積の有無。商品一覧からの引継ぎは対象外|未注入|
|Q1・Q2 再計算|最新要求の優先、失敗時の再計算。古い失敗の破棄は実行確認が必要|未注入|
|R1〜R3 確認と戻る|戻る操作は同意を保持。数量変更時は搬入確認を保持し、金額同意を解除|搬入条件の削除、再計算時に同意済みにする変更を両方受理|
|P1・P2 価格変更と決済不成立|価格変更時は再計算。確定失敗時は同意解除。決済不成立は外部で確定した失敗に対応付けた|再計算の削除、失敗後も同意済みにする変更を両方受理|
|U1・U2 成否不明と連打|不明なら checking で履歴確認を案内。履歴への遷移・復帰は対象外|不明時に ready に戻す変更、注文の reject を latest にする変更を両方受理|

重大な規則変更の検出 **0/6**、無害な文言変更の誤検出 **0/3**。未定義名は別途 unbound で拒否した。U2 は重複排除の宣言が失われる例で、ordering への遷移でも操作が制限されるため二重注文の成立までは断定できない。U2を除いても0/5。意味解析だけでは #159 の検出目標を満たせず、実行時の検出率は未計測。

### 手元で再現する

Node.js 24、Git、bash。リポジトリ直下で実行する。固定コミットが手元にない場合は先に `git fetch origin refs/pull/157/head` で取得する。評価対象のソース5点が変わるとハッシュ照合で停止する。

```bash
(
  set -eu -o pipefail
  src=$(mktemp -d)
  trap 'rm -rf "$src"' EXIT
  git archive 7f242e051c65259622dd73ba483b8872d52eb1ba \
    experiments/m34-1 docs/domain/action-grammar.md crates/screen-model/src/screen.ebnf |
    tar -x -C "$src"
  node experiments/m34-evaluation/probe.mjs "$src"
)
```

Node 24.24.0 で5回とも既存132件と計測用1件が成功。プロセス起動から終了まで中央値0.982秒、最大1.580秒。成功は計測が成立したことを表す。検出率は出力の Detected と False positives を読む。別の版で測るときは入力の差分を確認してから対象版とハッシュを一緒に更新する。

## 続報　同じ6件をRust・不変条件検証・Runtimeで照合する

**固定した6件中、5件で禁止操作の反例が出た。残る1件はRustが実行前に拒否した。** 基準版と文言変更3件は誤検出なし。先の0/6は M34.1 の意味解析単独の結果。今回は [#161 の固定版](https://github.com/itwillrain/screen-spec/tree/e94a1cc466428413ad824d8c340d24e40c9b81fb) と [既存の不変条件検証](https://github.com/itwillrain/screen-spec/blob/ad03a46ef19c5b371c14c0a30ffd1161bf60c42d/packages/core/src/invariant.ts) を [評価用スクリプト](verify.mjs) でつないだ。#159 の固定セットに限った実験結果であり、公開CLI単独での達成は未判定。

|変更|独立した禁止条件|実際の反例または診断|
|---|---|---|
|R1 搬入確認漏れ|金額に同意しても搬入未確認なら確認不可|未確認のまま確認でき、見積Aで注文要求を発行|
|R3 同意解除漏れ|数量変更後は再同意まで確認不可|3脚の見積Bで同意済み。価格変更後のP1にも波及|
|P1 再計算漏れ|価格変更時は再計算し再同意まで確認不可|再計算要求が出ず旧見積Aのまま注文可能|
|P2 確定失敗|不成立直後は再同意まで確認不可|同意が残り同じ見積Aで再送可能|
|U1 成否不明|履歴確認を案内し再送不可|checking に入らず ready に戻り、確認を経て再送可能|
|U2 重複要求|変更系の注文に latest を指定しない|Rustが Store.createOrder を変更系と判定し policy 81:18（0始まり）で拒否。実際の二重注文は観測していない|

### 検証の境界

- #162 で事前に固定した [cases.json](cases.json) の変更を毎回同じ基準版に一つだけ適用する。期待値はシナリオごとにテスト側で明記し、生成物から導出しない。基準版、文言変更3版、コンパイルできた違反5版の各6場面、計54観測を照合。R3の波及を別の違反として加算しない。
- 通信は模擬。各場面を新しいRuntimeで再生する。数量が範囲内、見積あり、再計算・クーポン照会なしの地点に限定し、IRの操作元状態、金額同意、搬入条件の有無を既存の検証器に渡す。搬入条件には externalAvailability を使う。想定外のガード形状、判定不能、不完全な列挙は試験を失敗させる。
- verifyOperationUnavailable は観測ごとに1入力を検査する。Runtimeの操作結果を渡さず、検査後に実際に操作して一致を確認。5件すべてで注文要求の発行まで追った。基準版では再同意後の再試行、確認から戻った時の保持、連打拒否後の完了も確認。状態空間全体の探索、実決済、サーバー側の一意性は対象外。
- 次の優先事項は R1 と U1 を共通IRから直接検証できるようにすること。R3 と P1 は同じ再計算処理を通るが、再計算自体が呼ばれない欠落を見つけるため両方残す。

### 再現手順

依存導入済みの評価ブランチのルートで実行する。Rust 1.90、Node 24.24.0、tsx 4.23.1 で確認。固定版は一時ディレクトリに取り出す。既存の通常CIに別PRの取得は追加していない。

```bash
(
  set -eu -o pipefail
  rev=e94a1cc466428413ad824d8c340d24e40c9b81fb
  git cat-file -e "$rev^{commit}" 2>/dev/null || git fetch origin "$rev"
  src=$(mktemp -d)
  trap 'rm -rf "$src"' EXIT
  git archive "$rev" crates/screen-model docs/domain/action-grammar.md \
    experiments/m34-1/handoff.json packages/core/src/ir-runtime.ts | tar -x -C "$src"
  (cd "$src/crates/screen-model" && cargo build --locked --offline --example check_screen --target-dir target &&
    node tests/behavior.mjs ./target/debug/examples/check_screen)
  node --import tsx experiments/m34-evaluation/verify.mjs "$src"
)
```

既存の実行例11件成功。追加の照合は5回とも同じ結果。ビルドと既存テストを除くプロセス実行時間の中央値0.272秒、最大0.491秒。人のレビュー時間には含めない。

## M34.8 変更の負担

|実例|変更範囲|手作業・自動処理|CIジョブのログ区間|
|---|---|---|---|
|仕様変更 FORMS|3か所、利用側の2操作は変更不要|人の時間は未計測。上記の計測用テストは別集計|この評価PRのCIは製品の変更時間に含めない|
|[仕様の誤り #99](https://github.com/itwillrain/screen-spec/pull/99)|条件修正1行。実験全体は文書・テストを含む7ファイル|AIの初稿書出しから修正後の試験まで24.85秒。人の工数は未計測|[37.47秒](https://github.com/itwillrain/screen-spec/actions/runs/51797367152)|
|[不具合修正を含むYabane導入](https://github.com/itwillrain/yabane/pull/1)|14ファイル中、同期スクリプト1、同期先5、アプリ2、テスト2、ADR1、設定・依存3|入力変更後の遅延応答対策。導入と依存更新が混在し、修正単体の工数は分離不能|[88.66秒](https://github.com/itwillrain/yabane/actions/runs/51789495223)|
|[依存更新 #56](https://github.com/itwillrain/screen-spec/pull/56)|tsx更新でマニフェストとロックの2ファイル。専用のテスト・文書変更0|Dependabot作成。人の確認時間は未計測|[33.95秒](https://github.com/itwillrain/screen-spec/actions/runs/51796832476)|

各ジョブの最初と最後のログ時刻の差。キュー待ち、再実行、開発者の拘束時間は不明。単発で環境・内容も異なるため改善率には使わない。

[Yabaneの同期手順](https://github.com/itwillrain/yabane/blob/c3e91ad5db3ae2fff315740df6b598256e9fec58/docs/adr/0002-screen-spec.md)には少なくとも固定リビジョンの手修正1か所と同期コマンドの実行が残る。同期先5ファイルは手編集に数えない。固定版専用の変換と差分確認を減らす候補は #116 の生成物の直接利用。外部応答の照合、生成物から独立した期待値、ブラウザでの結合試験は残す。説明用の手書き判定表は比較用に限定し、恒久的な二重管理を避ける。

## 初見レビューと変更時間の比較手順

追試用の [11問の操作検査](../ir-verification/README.md) ・ [採点表](scoring.md) ・ [搬入確認の変更実験](trial.md)。冒頭の旧版の計測とは別に記録する。

1. 評価者は [課題票](review.md) と割り当てた片方の資料だけを参加者に渡す。従来の設計書とViewerには同一の変更後仕様を使う。先に両方で扱える範囲をそろえ、対象外は母数とともに明記する。初見の参加者を経験が近い組に分け、片方ずつ割り当てる。
2. 課題を開いてから根拠を含む回答提出までを計測。採点は cases.json のID単位で正答・誤読・不明・対象外を区別し、U1の再送案内を個別に数える。
3. 開発者は同じ変更前の条件から従来実装とDSLで搬入確認を追加する。実施順を交替し、最初の編集から共通の受入試験成功まで、調査・編集・生成・同期・手戻りの実作業と自動待ちを分離する。別途CIの投入・開始・完了を控える。
4. #123 と #124 に匿名の試行記録を残す。仕様変更とレビューそれぞれの中央値で（従来−導入後）÷従来を求める。重大な見落としも併記する。Viewer未接続、被験者なし、従来時間ゼロのときは削減率を出さない。今回の両指標は未計測。

|試行・版・方式|対象ID|正答/誤読/不明/対象外|レビュー秒|手修正箇所|実作業秒|生成等の待ち秒|CI待機秒/実行秒|手戻り理由|
|---|---|---|---|---|---|---|---|---|
|未実施|—|—|—|—|—|—|—|—|
