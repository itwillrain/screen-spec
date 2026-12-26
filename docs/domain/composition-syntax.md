# CSVと週別で見直す画面DSLの書き方

[統合設計 #186](screen-composition.md) のA案に基づく記法レビュー。[移行 #116](https://github.com/itwillrain/screen-spec/issues/116) の対象。画面仕様の編集先は[CSV](../../examples/yabane/screens/exchange.screen)と[週別](../../examples/yabane/screens/weekly.screen)。以下の2画面は自動転載。変更後はリポジトリ直下で `node experiments/m34-2-composition/sync.mjs --write` を実行する。

## 項目は 名前: 型、初期値は = で書く

型を一度書けばよい場所では field を省く。draft は編集中の値を識別するため残す。文字列は string、真偽値は bool で揃える。型と初期値が別の意味を持つときは片方を省略しない。

| 用途               | これまで                        | 推奨                             |
| ------------------ | ------------------------------- | -------------------------------- |
| フローの件数       | `field count count 0`           | `count = 0`                      |
| フローの任意文字列 | `field candidate text? null`    | `candidate: string?`             |
| フローの要求引数   | `csv:text`                      | `csv: string`                    |
| 配列の外部入力     | `field inPeriod boolean`        | `inPeriod: bool`                 |
| 配列の下書き       | `draft override percent?`       | `draft override: percent?`       |
| 画面の下書き       | `draft { agreed bool = false }` | `draft { agreed: bool = false }` |
| モデルの配列       | `items Item[]`                  | `items: Item[]`                  |

**型を省けるのはフローの初期値が一意に型を決める場合だけ。** 非負整数は count（0〜4,294,967,295）、真偽値は bool、引用符で囲む文字列は string。名前には依存しない。型を明示するなら `amount: count = 0` と書く。null だけでは型が決まらない。フローの任意項目は初期値を省くと null になる。内部の初期値は受信済みの値に数えない。

配列の `percent?` は週指定なしを表す。null の代入は受け付けない。画面や配列では同じ0が int、money、percent などを表せるため型を明示する。既存の単体構文も読み取れる。実行時の型タグと生成形式は維持する。

単体の[CSV](../../examples/yabane/exchange.screen)・[週別](../../examples/yabane/weekly.screen)と通常画面の型宣言は実行できる。統合例では画面直下に flow・array を置く。内部の宣言や操作は1行に1つずつ書く。

## CSV取り込み

**「候補がある」と「反映できる」を分ける。** チェックボックスと操作が参照する件数条件は hasTasks に一度だけ書く。状態と引数の検査は apply の呼び出しに任せる。

```text
screen Exchange "CSV取り込み" {
  draft { replaceExisting: bool = false }

  flow importCsv {
    state { initial idle, reading, preview, failed, applied }
    candidate: string?
    count = 0
    error: string?
    rules { hasTasks = count > 0 }

    input read from idle, preview, failed, reading -> reading
      reset candidate, count, error
      start parseCsv reject csv: string

    input edit from preview, failed -> idle
      reset candidate, count, error

    input refresh from reading -> reading
      start parseCsv latest csv: string

    cancel cancelRead from reading -> idle

    outcome success from reading -> preview
      copy candidate, count

    outcome failure from reading -> failed
      copy error

    input apply from preview -> applied
      require hasTasks
      request updatePlan candidate replace: bool
  }

  group import {
    label candidateTaskCount "読込候補のタスク数" = importCsv.received.count
    checkbox replace "既存の計画を入れ替える" bind replaceExisting when importCsv.hasTasks
    button applyButton "計画に反映" -> importCsv.apply(replaceExisting)
  }
}
```

ファイル選択・再要求・取消はホストから届く。画面要素は既存の取り込み例の3項目。最初の read は処理中の重複を拒否し、明示的な refresh は最新要求に差し替える。結果は要求IDが一致するときだけ受け取る。既存タスクありの取り込みモードを想定し、replaceExisting の初期値は追加を提案する。読込開始・入力編集で候補と件数を消し、入替を解除する。同名ファイルも新候補。読込中の編集は cancelRead で取り消す。再描画・拒否された要求・古い応答では選択を変えない。件数の正値で表示し、同じフローのボタン引数にも渡すチェック欄だけを対象に、受理した入力でその件数を明示的に0に戻したとき、下書きを宣言時の値に戻す。単なる非表示や他の下書きには適用しない。

| 書き方の判断                              | 理由                                                                                                                          |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 表示に when、操作に require               | 既存の画面アクションと同じ読み方に揃える。状態リストはカンマで区切る                                                          |
| 3行の set を reset に束ねる               | 列挙した項目だけ宣言時の初期値に戻し、受信記録も消す。新しい項目まで勝手に消さない。初期値と異なる値を入れるときは set を使う |
| copy は同名項目をまとめる                 | 片方でも欠損・型違いなら全体を拒否し、要求を保持する。応答の全項目を自動コピーしない                                          |
| received.count を残す                     | 内部値は初期状態でも0。受信前は値なし、0件成功時は数値0。どちらでも入替欄は非表示                                             |
| hasTasks を共用する                       | 正数でも反映後は再実行不可。操作可否をそのまま可視性に使うと引数や状態に表示が引きずられる                                    |
| importCsv と replaceExisting を省略しない | 入力の所属と、クリック時に渡す引数を一行で特定できる。replace: bool はフロー入力の型、replaceExisting は画面の下書き          |
| reject と latest を明示する               | 同じ解析先でも多重操作の扱いが異なる。updatePlan は通知のみで、applied は要求発行までを表す                                   |

## 週別アサイン

**「書き込む先」と「表示する値」を一行で読めるようにする。** キーは配列に一度だけ書く。表示と試算は別々に下書きを参照する。

```text
screen Weekly "週別アサイン" {
  state { initial editing, applied }

  array assignments key (member, week) {
    standard: percent
    inPeriod: bool
    draft override: percent?
    editable inPeriod
    derive shown = if inPeriod then override else 0
    derive effective = if inPeriod then (override ?? standard) else 0
  }

  group allocation when editing {
    repeat cell in assignments {
      number weeklyRate "稼働率" bind cell.override display cell.shown
    }
    button applyButton "計画に反映" -> applyPlan
  }

  action applyPlan: editing { apply assignments -> applied }
}
```

- key の宣言順で行を識別する。既存の [複合キーの決定](language-handoff.md)に合わせ、文字列連結はしない。配列側にキーがない通常の repeat では省略できない。
- shown は現行の display に相当する派生値。表示の指定と値の名前を区別した。表示先の指定を省略すれば bind の値をそのまま読む。値の名前から編集先を推測しない。
- 括弧内の既定値選択は配列の式に限定する。現行の chosen は中間値に展開できる。共通式への if と ?? の追加、業務固有の予約語は不要。既存の chosen や display を参照する利用元は切替前に確認する。
- `apply assignments -> applied` は最新の試算が成功した場合だけ反映し、反映成功時だけ遷移する。従来の `require assignments.previewReady { apply assignments on success -> applied }` も同じ意味。試算はホストが行う。未試算・失敗・古い版では開始できない。apply は全行のローカル反映で、成功時だけ値と状態を一緒に確定する。失敗時は editing のまま下書きを保持。保存処理は含まない。
- group の when は画面の表示範囲。action の editing は外部から直接呼ばれても守る開始状態。反映後に編集欄を閉じるのは例示のための仮定で、既存画面の保証範囲は反映成功まで。

### 最短の式を採用しない理由

```text
derive shown = if inPeriod then override else 0
derive effective = shown ?? standard
```

現在の条件では同じ結果になる。ただし「期間外にも保持値を表示する」と変えた場合、標準80・週指定50の期間外セルで試算値まで0から50に変わる。表示だけの変更で工数が変わるのを防ぐため、試算側にも期間の扱いを残す。共通の期間判定は外部入力 inPeriod に集約する。

## 変更をどこに書くか

| 変更                               | 編集する箇所        | 維持する結果                              |
| ---------------------------------- | ------------------- | ----------------------------------------- |
| 入替欄と反映の件数条件を一緒に変更 | hasTasks の定義のみ | 受信前と0件を区別する。反映後は再実行不可 |
| 入替欄だけ表示条件を変更           | checkbox の when    | apply の成立条件は変わらない              |
| 期間外も保持値を表示               | shown のみ          | 編集不可、試算0、期間復帰で下書きを保持   |
| 標準値の採用条件を変更             | effective のみ      | 空欄と明示0の表示は変わらない             |
| ボタンの文言を変更                 | ボタンの文字列のみ  | 操作ID、引数、遷移先は変わらない          |

## 誤記と互換性

- reset、copy の重複項目、同じ操作内の二重代入、未宣言項目は該当語で診断する。received はフローの受信経路、previewReady は版付き試算の状態として型で解決する。同名の利用者定義と衝突する場合は曖昧な参照を拒否する。全域の予約語は増やさない。
- 画面の bind は書込可能な値だけを許す。display は入力欄と型が合う読取式だけを許す。表示値からの逆算や範囲外の値の暗黙補正はしない。
- CSVでは既存の画面項目ID replace を保ち、下書きに replaceExisting と名付ける。週別の shown と一時値 chosen の変更も公開前の検討対象。

## 現行のコンパイラで確かめた範囲

[統合設計のビルド手順](screen-composition.md#再現方法と限界)の後、リポジトリ直下から以下を実行する。

```sh
node experiments/m34-2-composition/syntax.mjs crates/screen-model/target/debug/screen-check
```

[比較用スクリプト](../../experiments/m34-2-composition/syntax.mjs)は正本の2画面を直接Rustでコンパイルし、出力中の各コンポーネントを単体版と比較する。

- CSVは初期値への代入、応答のコピー、名前付き条件を展開すると、[従来のフロー](../../examples/yabane/exchange.screen)と生成したJSONが一致した。表示と入力はCLI経由の実行テストで検証する。
- 週別は期間内外2通り × 標準値101通り × 週指定102通り（未指定と0〜100）で計20,604通り。[現行](../../examples/yabane/weekly.screen)、推奨案、最短案の編集可否・表示値・試算値をそれぞれ期待値と照合した。すべて一致したが、表示だけを変える追加試験で最短案が試算にも影響した。

## 統合画面を動かす

compile の出力は内部形式 composition-v1。flows は名前と flow-v1 の組、arrays は array-v1 のリスト。views に項目ID・表示名・グループ・表示状態・ソース行・結合先、actions に反映先と遷移を持つ。単体ファイルの出力形式は変わらない。

- CSVは `createCompiledRuntime(ir)` で開始。ホストが `input("importCsv", "read", {csv})` の要求IDを `reply("importCsv", id, "success", {candidate, count})` に返す。`read("candidateTaskCount")` で受信値を読み、`send("replace", {value: true})` で選択し、`send("applyButton")` で通知を取得する。
- 週別は `createCompiledRuntime(ir, {assignments: rows})` で開始。`send("weeklyRate", {key: [member, week], value: 0})` で編集。`requestPreview("assignments")` のIDを `resolvePreview(id, true)` に返した後、`send("applyButton")` のIDを `finishApply(id, true)` に返す。再試算・編集・外部入力更新は古いIDを無効にする。失敗時は同じ試算で再試行できる。
- 操作の可否は available、表示は visible で取得する。拒否された操作は false を返す。外部処理はホストが実行する。trace では `{"component":"importCsv","plan":{"steps":[]}}` の形で対象を選び、単体の計画を再生する。

## 通常画面との組み合わせ

model・data・draft・rules・group・action は通常画面と同じ文法を使う。週別の group を次のように変更すると、下書きのチェックを外した間は通常のメモ欄と週別の数値欄が一緒に閉じる。反映を待つ間に閉じた場合は古い結果を破棄する。

```screen
draft { editingEnabled: bool = true note: string = "" }
rules { open = editing && editingEnabled }
checkbox enable "編集する" bind editingEnabled
group allocation when open {
  text memo "メモ" bind note
  repeat cell in assignments {
    number weeklyRate "稼働率" bind cell.override display cell.shown
  }
  button applyButton "計画に反映" -> applyPlan
}
```

通常項目は通常画面と同じパス（例 `allocation.memo`）で read・send する。コンポーネント項目は従来のID（例 `weeklyRate`）を維持する。IRの screen に通常部分を格納し、状態と下書きは共有する。通常の call は compile 時に外部契約が必要。返答は replyScreen に渡す。

エディタは flow 内の reset・copy で列挙済みの名前を除外し、received ではコピーされる項目を提示する。配列行では bind は下書き、display は数値の候補に絞る。定義移動は解析成功時に利用できる。

画面全体の再生とViewerへの受け渡しは[画面実行契約 v1](viewer-ir.md)を参照。通常の repeat の内側へのコンポーネントの入れ子、任意の式からのフロー内部値の参照、旧YAMLの撤去は含まない。

### Yabane への固定同期

CSVの正本は [exchange.screen](../../examples/yabane/screens/exchange.screen)。変更後にルートで次を実行し、生成差分を一緒にレビューする。

```sh
crates/screen-model/target/debug/screen-check examples/yabane/screens/exchange.screen --ir > packages/core/test/fixtures/exchange.composition.generated.json
```

CLIの結合試験が正本のコンパイル結果と照合する。Yabane は同じコミットの生成IRと flow-runtime.ts を同期し、createBoundFlow を使う。候補の識別子だけをフローに渡し、CSV本文・実際の計画・保存処理はホスト側に置く。同期前のアプリには変更が届かないため、更新時に再読込と再選択を両側の独立した期待値で検査する。


## 行の編集条件を変更する

[週別アサイン](../../examples/yabane/screens/weekly.screen)で、標準稼働率が0%の週だけ編集を禁止する場合は、配列内の1行を変更する。

```diff
-    editable inPeriod
+    editable inPeriod && standard > 0
```

期間内で標準0%、週指定30%なら、表示値・実効値は30%のまま編集を拒否する。標準を1%に戻すと再び編集できる。期間外の表示は従来どおり0%。React側で編集用の入力を追加する必要はない。

- 同じ行の bool の名前、または percent の名前と整数（0〜100）の `>` 比較を、1個以上 `&&` で結ぶ。派生値も型が一致すれば使える。比較対象の percent? は、先に `??` で代替値を決める。括弧・論理和・他の比較演算子は対象外。
- 単一の bool は従来どおり文字列のまま出力する。複合条件の array-v1 は `"editable": [["flag","inPeriod"],["gt","standard",0]]` を出力する。新しい条件には対応版のRuntimeが必要。旧Runtimeは配列形式を拒否する。
- Rustのコンパイラをビルド後、リポジトリ直下で `node --test --test-name-pattern="weekly editable" packages/cli/test/screen.e2e.mjs` を実行すると、両仕様の20,604通りを比較できる。事前に `pnpm run build:packages` を実行する。
