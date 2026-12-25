# 共通IRで禁止操作を調べる

[実装](../../packages/core/src/verify-ir.ts) ・ [3形式の例](../../packages/core/test/verify-ir.test.ts) ・ [FORMS](forms.mjs)

信頼できるコンパイラが生成した画面 version 1、CSV flow-v1、週別 array-v1 を直接渡す。検証専用に条件式を書き換えず、createCompiledRuntime が実際に受理した操作と発行した要求を観測する。次は室内機器の例。電源変更を要求した直後に、電源操作と再取得が拒否されるかを調べる。

```ts
import { verifyIr } from "@screen-spec/core";

const choices = [{ send: "power" }, { send: "refresh" }];
const report = verifyIr(roomIr, {
  steps: [choices, choices],
  check(trace) {
    if (trace.length !== 2 || !trace[0].requests.includes("Lab.setPower")) return undefined;
    return !trace[1].accepted;
  },
});
```

## 結果の読み方

- steps は位置ごとの候補。例では長さ1の2列と長さ2の4列を再生し、条件に該当した2列を検査する。拒否された操作も1手。最初に見つかる反例は指定範囲で最短。同じ長さでは候補順に調べる。
- check は純粋関数として外部の要件を記述する。true は合格、false は反例、undefined は対象外。例外はテストの誤りとして呼び出し元に返る。verified は指定した有限集合のうち条件を適用した範囲だけを保証する。evaluated は再生した列数、checked は判定した列数。
- counterexample の trace に操作、受理結果、要求名、観測値が残る。画面とCSVの応答は request で要求発行元の手順を0始まりで指定する。同時に複数発行した場合は index で選ぶ。毎回新しいRuntimeで再生するので、実行ごとの要求IDを期待値に書く必要はない。週別は対象キーの編集可否と反映値を観測する。
- 空の候補、参照できない要求、未知の操作先、検査数0、探索上限などは inconclusive。既定上限は1万列、最大10万列、深さ64まで。観測の一致だけで状態を併合しない。再生コストは各列の長さの合計に依存する。入力値や行キーに対するRuntimeの拒否も観測されるため、前提となる操作が成功したことを明示的に検査する。
- 外部通信は行わない。要求への応答は候補に含める。未指定の入力、任意長の操作、サーバーの一意性やRuntime自体の正しさは保証しない。反例には入力データも含まれるので実データを共有しない。

## FORMSの追試

リポジトリ直下で依存導入後に実行する。#165 の固定セットを参照し、別ブランチに同じファイルを複製しない。main がローカルにない場合は先に取得する。

```bash
(
  set -eu
  pnpm exec vitest run packages/core/test/verify-ir.test.ts packages/core/test/compiled-runtime.test.ts
  (cd crates/screen-model && cargo build --locked --offline --example check_screen --target-dir target)
  cases=$(mktemp)
  trap 'rm -f "$cases"' EXIT
  git show ccc92a84be1f3b7c18e5b0d9ad0af4fc0a9dc90f:experiments/m34-evaluation/cases.json > "$cases"
  node --import tsx experiments/ir-verification/forms.mjs "$cases"
)
```

#166 の 398d118 に対して、#165 と同じ違反5件で反例、注文の latest 指定1件はRustの policy 診断。基準版と文言だけの3変更で誤検出なし。R3 は数量変更と価格変更の両方に波及。P1 は価格変更の応答直後に再計算要求が出ない時点で検出する。実行中の画面はDSLから生成し、期待条件は独立に定義する。手順を固定したFORMSと、操作の組み合わせを列挙する単体テストを区別する。

Node 24.24.0 と Rust 1.90 でコンパイル済みの check_screen を使用。FORMSのプロセス全体を5回測り中央値295ms、最大615ms。通常CIに別ブランチの取得や時間の閾値を加えていない。

## 変更前後で振る舞いが変わる最短の手順を探す

同じ形式のコンパイル済みIRを `compareIr(before, after, { initial, steps, limit })` に渡す。各操作列を両版で独立して再生する。手順の長さ、次に候補の記載順で最初の差分を返す。比較範囲はシナリオごとに指定する。要件への適合は別に verifyIr で判定する。

- `changed` は最初に異なる操作列 path、差分の種類 changes、その時点の before と after を返す。受理結果、状態、要求名と順序・引数、データ、実行時メッセージ、CSVの受信値、週別の対象行の導出値を比較する。要求IDとオブジェクトのキー順は除く。
- `unchanged` は指定した操作後の観測がすべて一致したことを示す。初期表示だけの違い、表示ラベル、非表示条件だけの変更、指定していない行や操作、実通信は対象外。初期値の差が最初の操作で消えた場合も検出できない。
- `inconclusive` は未判定。空の候補、探索上限、IR形式の不一致、操作先の削除などを含む。再生エラー時は失敗した版と操作列も返す。途中で止めた場合、残りの候補は未確認。

### 2ファイルを比較する

依存導入後にリポジトリ直下で実行する。before と after は信頼できるコンパイラの生成物を使う。版が分かるファイル名を付け、name はテストやレビュー項目と対応させる。以下は同一IRを比較する動作確認。変更後のファイルを2番目に渡すと変更を調査できる。

```sh
room=crates/screen-model/tests/room.generated.json
plans=$(mktemp)
printf '%s\n' '[{"name":"電源を連打","steps":[[{"send":"power"}],[{"send":"power"}]]}]' > "$plans"
node --import tsx experiments/ir-verification/compare.mjs "$room" "$room" "$plans"
rm -f "$plans"
```

JSONの results に各例の結果を残す。終了コードは一致0、差分3、未判定あり4（差分より優先）。入力や引数が出力されるため、機密データは使わない。

### FORMSで確認したこと

上の forms.mjs は検証と差分検出の両方を実行する。出力の DIFF は変更ID、シナリオID、最初に分岐した手数、観測した差分の種類の順。

|変更|比較で最初に分かれた点|独立した期待値に違反したシナリオ|
|---|---|---|
|R1 搬入確認漏れ|4手目に確認操作が通り、reviewing に遷移|R1|
|R3 再計算時に同意済みにする|全6例の1手目で同意の値が変わる|R3とP1|
|P1 価格変更時に再計算しない|7手目で見積要求が出ず、旧金額が残る|P1|
|P2 失敗後も同意済み|7手目に同意が残る|P2|
|U1 成否不明から再送可能|7手目に checking から ready へ遷移先が変わる|U1|
|U2 注文の競合規則|Rustが拒否し、比較用IRは生成されない|静的診断で検出|

文言変更3件は各6シナリオで実行差分なし。Node 24.24.0 で room のタイトルだけを変更し、power と refresh を各手の候補として深さ5まで62列を比較した。1回のウォームアップ後5回の中央値8.54ms、最大12.89ms。コンパイル、起動、ファイル読込を除く。

### 購入を再開できるか、注文後に何が表示されるか

同じコマンドで [復帰の検査](recovery.mjs) も実行する。[採点表](../m34-evaluation/scoring.md) のうち、商品一覧からの引き継ぎ（S1）を除く10問が対象。各問で新しいRuntimeを作り、基準版と文言変更3版に同じ期待値を適用する。

- S2 は4脚への入力拒否と、上限超過の明細を復元して他の購入条件を満たしても確認に進めないことを別々に調べる。
- Q1・Q2 は古い失敗応答の破棄、失敗時の金額と案内、見積再取得後の同意を確認する。
- R1〜R3 は搬入確認の追加、確認画面から戻った後の入力保持、数量変更後の再同意を経て、確認画面まで進む。
- P1・P2 は再同意後、価格変更なら更新後の見積ID、通常の失敗なら元の見積IDで再注文し、成功応答を返す。
- U1 は再送の拒否と履歴確認の案内、U2 は連打時の要求数と初回成功後の完了表示を確認する。

次の4変更は [事前に固定した6件](../m34-evaluation/cases.json) とは別の追加実験。各変更を単独でコンパイルし、従来の6列では差分も禁止条件違反も出ないこと、次に復帰の検査で下表の設問だけが失敗することを照合する。成功時に `Recovery violation` に続いて変更箇所と検出した設問IDが出る。

| 追加した変更 | 検出した設問 |
| --- | --- |
| 購入条件から数量範囲の判定を削除 | S2 |
| 戻ると編集画面でなく結果確認中になる | R2 |
| 成否不明時に再注文を案内する | U1 |
| 成功後に編集画面に戻る | P1・P2・U2 |

表示の判定にはRuntimeの読み取り値とメッセージを使う。案内の文言を変える際は期待する表現も確認する。ブラウザでの描画、実際の注文、履歴画面への遷移、初見の人が根拠を見つけるまでの時間は測っていない。
