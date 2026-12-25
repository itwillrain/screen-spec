# M15　画面の API Binding と OpenAPI の照合

[Issue #32](https://github.com/itwillrain/screen-spec/issues/32) の検証は core の TypeScript API から明示的に実行する。画面の参照は先に解決し、呼び出し側が specRef に対応する OpenAPI 文書を渡す。

```ts
const issues = checkApiBinding(screen, "updateUser", usersApi);
for (const { at, code, detail } of issues) console.log(at, code, detail);
```

## 設計レビューでの利用例

[ユーザー編集](../../examples/pages/users/edit.screen.yaml) の更新操作には、[Users API](../../examples/openapi/users.yaml) のパス共通引数 userId が必要。画面の request.path に画面ルートの userId を結び、画面が扱う 400 をサンプルの PUT 応答に明記した。[テスト](../../packages/core/test/api-contract.test.ts) では修正前の状態をコピー上で再現し、次の2箇所を特定する。

- missing-required — `/screen/apiBindings/updateUser/request/path/userId`
- undeclared-status — `/screen/events/submit/onError/cases/0/when/status`

[Yabane の保存テスト](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/workspace/save.test.ts) を基に revision・400・409 に限定した検証用の画面と API をテスト内に定義した。409 の処理を外すと unhandled-status が保存イベントの onError を指す。競合処理を戻すと解消する。共通エラー遷移があればステータスは処理済みとみなすため、競合後の上書き防止など業務上の正しさは別途検証する。

## 照合範囲

- operationId で操作を検索し、パス共通と操作固有の引数を統合する。送信は path・query と JSON 本体直下の明示プロパティが対象。fields、screen.route、screen.query の単一参照を扱う。API 必須項目に対して、対応付けの欠落と、送信元に必須指定も非 null の既定値もない場合を区別する。
- 受信は先頭の 2xx JSON のドット区切りオブジェクトパスをたどる。画面の fields と data への型を確認する。画面の入力必須性から応答の必須性は推論しない。
- 内部参照に対応する。text・email・select は文字列、checkbox は真偽値、integer と number は数値として比較する。配列は外側の型だけを確認する。明示型を取得できない場合などは unsupported。整数制約、範囲、列挙、null 許可、複合スキーマ、外部参照は保証範囲外。
- イベントと各分岐の apiCall を照合する。個別ステータスの宣言は同じ番号、範囲、default の順に許容する。明示された 4xx・5xx の処理漏れを検出する。特定のエラーコードだけの遷移はステータス全体の処理とみなさない。遷移先の存在は既存の画面解析が担当する。

空配列は上記の対象で診断なしを表す。CLI の通常検証、Viewer、DSL は変更していない。追加依存・通信はなく、呼び出しごとに対象操作を検索する。Node v24.24.0 の型除去実行でユーザー取得と更新の2件を1組として1,000組の準備後、1万組を7回測定した中央値は約21.6 µs/組。YAML 読み込みと画面の参照解決は測定外。

## M26　変更箇所を両方の仕様で確認する

M15の範囲を拡張し、診断の at に解決済み画面、apiAt に OpenAPI の JSON Pointer を返す。未宣言のステータスなど、項目自体が存在しない場合は親の位置を示す。操作が特定できない画面側だけの診断では apiAt がない場合がある。

- 更新要求に revision を必須追加すると、画面の request/body/revision と UserInput の required 配列の該当位置を示す。パス共通と操作固有の引数は後者を優先する。
- response.mapping の全項目を各 2xx JSON に照合する。更新後の name を data.name から受ける例はテストで明示的に指定した。マッピングがない値の利用は推論しない。
- HTTP ステータスとコードを併記したケースでは JSON 直下の code が文字列かを確認し、enum があれば指定値の存在も検査する。列挙なしの文字列は値の実在までは保証しない。ステータスは個別、範囲、default の順に選ぶ。
- 検査対象の合成スキーマ、外部参照、循環、型が不明な場合は unsupported として扱う。OpenAPI 全体の妥当性検証、配列要素、数値の範囲、フォーマットの互換性は対象外。
