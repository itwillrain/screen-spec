# M7 に渡す評価規則

以下は検証用モデルの入力と期待結果。v0.1 の文書形式、公開 API、既存の検証結果は変更しない。[用語集](../../CONTEXT.md) と [テスト入力](../../packages/core/test/evaluation-cases.ts) を併せて参照する。

## どこで判定するか

1. 操作対象を特定し、現在状態、権限、表示・活性など、その操作に必要な条件を確認する。実行不可が確定した場合はここで止める。画面で操作を制限してもサーバー側の認可は別途必要である。
2. 実行可能な場合だけ、分岐を上から順に評価する。最初の一致で確定する。判定不能な先行条件を飛ばして後続の分岐や Fallback を選ばない。
3. 条件がすべて偽で Fallback がなければ No Match。実行不可や入力不足とは区別する。未対応の比較、型不一致、未解決の参照は理由を伴う判定不能にする。

## ユーザー編集

[画面例](../../examples/pages/users/edit.screen.yaml) の viewing 状態で edit を実行する。表では他の前提は満たしている。操作者の実行権限と、対象ユーザーの role の値を別々に与える。

| 操作者 | 編集対象 | 結果 |
| --- | --- | --- |
| admin | admin または editor | editable → editing |
| admin | viewer | readOnly → viewing。操作後に警告を出す |
| viewer | admin | 実行不可。分岐に入らない |
| admin | 値を解決できない | 判定不能。readOnly に進まない |

## 週別アサイン

[週別アサインの判定表](yabane.md) に従い、セル編集には期間内か、反映には試算が成功したかを渡す。2つは独立した操作。期間外のセルがあるだけでは反映を禁止しない。明示0と期間外の0を入力値だけで判定しない。期間に制限がない場合と、期間判定の結果を取得できない場合も異なる。

## 既存の構文木と境界

[条件式の構文木](../../packages/core/src/expr.ts) は参照、リテラル、比較、論理演算を保持する。同じ式を入力ごとに再パースする必要はない。現在値の解決、操作可否、Branch の順序、遷移先は式単体から決まらない。解決済みの画面と操作ごとの入力を別に渡す。Yabane の期間判定や試算処理は core に移植しない。

M6.5 のテストは入力例と現行の契約の対応を確認する。M7 では同じ入力から評価器が導いた実際の結果を、独立して用意した期待結果と比較する。検証時間は構文解析と評価を分けて計測する。

## M7 の core 評価器

`packages/core/src/evaluate.ts` に opt-in の評価器を追加する。既存の validate、testgen、v0.1 の構文は変更しない。評価器自体は内部モジュール。M8 の診断から再利用する。

- `prepareOperation` は参照解決と仕様検証を済ませた単一画面の Event を対象にする。条件式を一度パースし、同じ準備済み操作を複数の入力に使う。線形 Event も操作可否の比較例として扱う。
- 入力の `fields` は **Effective Field Value** のスナップショット（既定値と Binding を解決した後）。評価器は原文の `default` を再適用しない。例えばユーザー編集の role が既定値に解決された場合は `viewer` を渡す。判定表の入力不足は、その解決を経ても値を取得できない時点を指す。
- 現在状態、Actor の画面閲覧・Event 実行権限、操作対象の閲覧権限（change 操作では編集権限も）、表示・活性の条件を確認する。業務側で得た操作可否が必要なら `externalAvailability` に真偽を渡し、未取得なら `unknown` を明示する。省略は外部判定が不要な場合に限る。
- 戻り値の `selected`（Branch ID・遷移先）、`denied`（操作不可と理由）、`no-match`、`inconclusive`（判定不能と理由・該当箇所）を区別する。期待値や API 結果を評価結果として扱わない。
- M7 の比較は `fields.<id>` と文字列・真偽値・有限数・null の等価／不等価に限定する。型が異なる比較は判定不能。空文字・0・false・null は未指定とは別の値。論理演算、大小比較、他の参照 root、Component の Event、旧形式の権限は未対応として判定不能を返す。
- 共有 Event の操作 Field が一意でなければ呼び出し側が指定する。Yabane の期間・試算・保存処理は評価器に移植しない。結果は画面仕様の単一 Event に関するものであり、UI 実装やサーバー認可、API 呼出後の遷移を検証したものではない。

## M8 の有限定義域と分岐診断

`screen-spec diagnose <screen.yaml> <eventId> <domain.json>` は、検証済みの単一画面の Branched Event を対象に、明示された Input Domain の直積を列挙する opt-in コマンド。既存の v0.1 YAML や Fixture に新しいキーは追加しない。

[定義域の例](../../packages/cli/test/fixtures/overlap.domain.json) は次の通り。

```json
{
  "state": "viewing",
  "fields": { "role": ["admin", "editor", "viewer"] }
}
```

- `state` は現在状態。任意の `actor`、`target`（共有 Event の操作 Field）、`externalAvailability`（true / false / "unknown"）はすべて入力間で固定する。複数の操作者・状態を比較する場合は別々の診断を実行する。
- `fields` は解決済み Effective Field Value の候補。候補は文字列・有限数・真偽値・null の重複しない非空配列で指定する。複数 Field は直積を取る。未指定の Field は既定値を再適用せず、条件から参照されたときは判定不能になる。空の fields は1入力を表す。Fixture や選択肢から定義域を推定しない。
- `maxInputs` は省略時10,000、指定可能範囲1〜100,000の整数。直積は全件を配列化せず、上限まで順次調べる。`totalInputs` は10進文字列、`evaluatedInputs` は調べた件数、`exhaustive` は定義域の全件を列挙したかを示す。判定不能がなかったこととは別。
- 操作可否を判定したうえで、各条件を独立に評価し、条件成立数と実際の選択数を集計する。後続の条件が真でも、先行 Branch が選ばれれば `shadowedCount` に数える。Fallback の条件成立数は null。
- Branch の `status` は、実際に選ばれた例があれば `selectable`。全件を調べ、操作可能な入力があり、選択・条件の判定不能がなく、選ばれる例がない場合は、隠蔽例があれば `shadowed`、なければ `unreachable`。それ以外は `inconclusive`。部分的な重なりは違反ではない。
- 選択例、隠蔽例（先行 Branch ID）、No Match、操作不可、判定不能の代表入力を返す。未対応式などにより後続条件の真偽が不明な場合は、その Branch の `unknownConditionExample` で理由を示す。
- CLI は機械可読な JSON を標準出力へ返す。診断実行自体の成功は終了コード0（No Match や判定不能も含む）、文書・入力エラーは1、引数エラーは2。これは入力された定義域内の仕様モデルの診断であり、全入力や実装の正しさを保証しない。
