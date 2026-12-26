# M7 に渡す評価規則

以下は検証用モデルの入力と期待結果。v0.1 の文書形式、公開 API、既存の検証結果は変更しない。[用語集](../../CONTEXT.md) と [テスト入力](../../packages/core/test/evaluation-cases.ts) を併せて参照する。

## どこで判定するか

1. 操作対象を特定し、現在状態、権限、表示・活性など、その操作に必要な条件を確認する。実行不可が確定した場合はここで止める。画面で操作を制限してもサーバー側の認可は別途必要である。
2. 実行可能な場合だけ、分岐を上から順に評価する。最初の一致で確定する。判定不能な先行条件を飛ばして後続の分岐や Fallback を選ばない。
3. 条件がすべて偽で Fallback がなければ No Match。実行不可や入力不足とは区別する。未対応の比較、型不一致、未解決の参照は理由を伴う判定不能にする。

## ユーザー編集

[画面例](../../examples/pages/users/edit.screen) の viewing 状態で edit を実行する。表では他の前提は満たしている。操作者の実行権限と、対象ユーザーの role の値を別々に与える。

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
- M7 の比較は `fields.<id>` と文字列・真偽値・有限数・null の等価／不等価に限定する。型が異なる比較は判定不能。空文字・0・false・null は未指定とは別の値。`&&` は等価・不等価の比較を左から結合する。偽が確定しても残りの入力検査は省略しない。欠損・型違い・未対応は最初に見つかった理由で判定不能とし、拒否の証明に使わない。null と真偽値の比較も型違いとなる。専用DSLで明示的に null を拒否する場合とは区別する。検証時に未対応式を警告する。論理和、大小比較、他の参照 root、Component の Event、旧形式の権限は未対応として判定不能を返す。
- 共有 Event の操作 Field が一意でなければ呼び出し側が指定する。Yabane の期間・試算・保存処理は評価器に移植しない。結果は画面仕様の単一 Event に関するものであり、UI 実装やサーバー認可、API 呼出後の遷移を検証したものではない。

## M8 の有限定義域と分岐診断

`screen-spec diagnose <screen.view.json> <eventId> <domain.json>` は、検証済みの単一画面の Branched Event を対象に、明示された Input Domain の直積を列挙する opt-in コマンド。既存の v0.1 YAML や Fixture に新しいキーは追加しない。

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

## M9 の観測点と不変条件の検証

[ユーザー編集](../../examples/pages/users/edit.screen) の submit を題材にする。[基礎契約テスト](../../packages/core/test/submission-invariant.test.ts) では既存評価器で次の観測点を確認する。

| 観測点 | 状態の根拠 | 送信操作 |
| --- | --- | --- |
| 実行前 | 現在状態 editing | 可（Actor admin） |
| 実行直後 | submit.to = submitting | 不可 |
| API 成功後 | onSuccess.to = viewing | 不可 |
| API 失敗（既定）後 | onError.to = error | 不可 |
| API 失敗（入力エラー）後 | onError.cases の to = editing | 可 |

不変条件は「submitting にあるとき、指定した送信操作を開始できない」。成功・失敗後のすべての状態で操作不可であることではない。実行開始時の状態から到達する経路だけを調べると、誤って submit.from を submitting にした仕様では実行開始できず、反例を見落とす。指定状態を直接観測する試験も必要。

評価規則:
- M8 の Input Domain の列挙と探索上限を再利用する。まず単一 Event、明示した状態・Actor・Field 値に限定する。
- 操作開始可否を Branch の選択と切り分ける。No Match は操作不可ではない。条件が評価できなければ理由を返す。
- 実行直後は Event / 選択 Branch の to、API 結果後は該当する onSuccess / onError の遷移を観測する。API 自体は実行せず、結果が未指定なら推定しない。expects は期待値であって観測値には使わない。
- 検証結果を反例あり、指定範囲で確認済み、判定不能に区別する。反例には Event ID、状態、Actor、解決済み Field 値、期待する操作可否、実際の評価を含める。

### M9 の実行方法

`screen-spec verify <screen.view.json> <eventId> <domain.json>` は、Input Domain の `state` を観測状態とし、指定した Event の操作開始が不可能であることを検証する。例えば [送信中の定義域](../../packages/cli/test/fixtures/submission.domain.json) を使って submit を検証する。YAML の `expects` とは独立した事前条件であり、新しい YAML キーは追加しない。

- M7 の Operation Availability を再利用し、分岐選択前に評価する。操作可能が確定していれば No Match や選択の判定不能でも反例。操作可否自体が判定不能なら、理由と入力例を返す。
- 全入力で操作不可なら `verified`。操作可能な入力が1つでもあれば `counterexample`（探索上限に達していても反例を保持）。それ以外は `inconclusive`。判定結果と、列挙した範囲の `exhaustive` は別々に報告する。
- 反例には解決済み仕様の JSON Pointer、Event ID、入力、操作可否の期待値と評価値、M7 の選択結果（Branch ID・遷移先または理由）を含む。複数の観測状態・操作者は定義域を分けて検証する。
- CLI の終了コードは確認済み0、文書・入力エラー1、引数エラー2、反例3、判定不能4。0/3/4では JSON を標準出力へ返す。従来の validate / testgen / diagnose は変えない。

このコマンドは観測状態を推定しない。実行前と直後の遷移先、API 成功・失敗の観測点は上の表と基礎契約テストで確認し、各状態の不変条件を必要に応じて別々に検証する。固定状態や単一 Event の検証であり、全経路、複数 API の競合、実装レベルでの二重送信防止は保証しない。

## M10 の分岐網羅率

`screen-spec coverage <screen.view.json> <eventId> <coverage.json> <fixtures.yaml> [<fixtures.yaml> ...]` で指定した単一 Branched Event の Branch Coverage を算出する。[ユーザー編集の設定例](../../examples/pages/users/edit.edit.coverage.json) を使う。

```json
{
  "domain": {
    "state": "viewing",
    "actor": "admin",
    "fields": { "role": ["admin", "editor", "viewer"] }
  },
  "fixtureFields": { "role": ["user", "role"] }
}
```

- `domain` は M8 と同じ Input Domain。Actor、現在状態、操作対象、外部判定は全 Fixture で固定する。Fixture の実効値候補を定義域から推定しない。
- `fixtureFields` は Domain の全 Field と、Fixture の **given 内** のパス（キーの配列）の対応。上の例は `given.user.role` を解決済み Field 値として評価するという明示的な射影である。API や Binding、既定値の実行を再現するものではない。Fixture の `expected.fields` や `expects` から値を補わない。入力不足・非スカラーは判定不能、既知の候補外の値は定義域外として扱う。
- M8 で実際に選択可能と確認した異なる Branch の数を分母、M7 が定義域内の Fixture で実際に選択したその Branch の数を分子とする。重複 Fixture、同じ Branch に到達する別 Fixture は分子を増やさない。分母ゼロなら `ratio: null`。
- `domainComplete` は探索上限や判定不能が残っていないかを示す。false の場合の率は**既知の選択可能 Branch だけ**の割合であり、仕様全体の網羅率として扱わない。列挙上限の先にある Branch を Fixture が選択した場合は `outsideDiagnosed` に別掲する。
- M8 の診断・未確認 Branch の選択入力例、各 Fixture の操作結果を返す。No Match、操作不可、判定不能、定義域外は区別する。未確認の入力例はテスト候補で、期待結果はレビューで確定する。
- CLI は計算結果の JSON を終了コード0で出力する。文書・設定エラーは1、引数エラーは2。Fixture は Viewer と同様に原文の given の明示値を読む。テストデータ文書全体の構造検証は既存 `validate` を用いる。
- Viewer はテスト項目タブの「分岐網羅率（仕様モデル）」で Event と同じ JSON を指定し、読み込み済みの該当画面の Fixture を評価する。画面ファイルの隣に `<画面ファイル名>.<eventId>.coverage.json`（例: `edit.edit.coverage.json`）があれば「同梱の設定例を読む」で読み込める。計算はボタン操作時のみで、画面表示時に列挙しない。

既存のユーザー編集 Fixture（admin / editor）では 1/2、viewer の Fixture を追加すると 2/2。これは指定定義域における仕様モデルの確認であり、UI 実装・実際のテスト実行の網羅率ではない。v0.1 YAML に新しいキーは追加しない。
