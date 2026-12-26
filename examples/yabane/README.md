# Yabane で画面仕様を検証する

## 編集する画面定義

CSV・週別・2名×2週の仕様変更は次の3ファイルに集約する。各画面に表示項目、操作、失敗後の復帰をまとめている。

| 画面 | 正本 | 実行時に確認すること |
| --- | --- | --- |
| CSV取り込み | [screens/exchange.screen](screens/exchange.screen) | 未受信と0件、追加と入替、再読込・取消後の遅延応答 |
| 週別アサイン | [screens/weekly.screen](screens/weekly.screen) | 複合キー、空欄と明示0、期間外の保持、試算と反映 |
| 2名×2週 | [screens/matrix.screen](screens/matrix.screen) | 固定4セルの初期表示、初回変更、メンバーと週の識別 |

[CLIの準備](../../crates/screen-model/README.md)後にリポジトリ直下で実行する。

```sh
node packages/cli/dist/index.js validate examples/yabane/screens/*.screen examples/yabane/*.fixtures.yaml
node packages/cli/dist/index.js compile examples/yabane/screens/weekly.screen --viewer
node experiments/m34-2-composition/sync.mjs --write
node --test packages/cli/test/screen.e2e.mjs
```

[画面例](../../docs/domain/composition-syntax.md)はViewer実験版と実務評価用に正本から一方向で同期する。CIは同期漏れを検出する。操作の入力例は[再生契約](../../docs/domain/viewer-ir.md)を参照。従来の [exchange.screen](exchange.screen) と [weekly.screen](weekly.screen) は単体の flow-v1・array-v1 を検査する固定例。画面の変更は転記しない。

## 画面とテストデータの対応（#116）

CSV・週別・2名×2週の画面定義は上記のDSLだけを編集する。画面IDはディレクトリ名 `yabane` と宣言名から決まり、Fixtureの `screen` と一致する。検証時は画面とFixtureを同じ `validate` に渡す。正本を渡さなければ参照先が不明という警告が出る。

| 画面ID | 独立したテストデータ | 確認すること |
| --- | --- | --- |
| `yabane-exchange` | [CSV 2件](exchange.fixtures.yaml) | 追加・入替、未受信と0件、失敗と取消 |
| `yabane-weekly` | [週別 5件](weekly.fixtures.yaml) | 表示・編集可否・実効値、試算失敗と反映再試行 |
| `yabane-matrix` | [2名×2週](matrix.fixtures.yaml) | 別画面の [matrix.screen](screens/matrix.screen) で最初のセル変更までを確認 |

CSVの再読込で以前の受信値が消えた状態は、0件の受信とは区別する。週別の0〜100への入力補正と期間判定はホスト側で行う。

[エディタ実習と性能計測](../../packages/vscode/README.md)も正本を使う。[v0.1 の固定入力](../../packages/core/test/fixtures/exchange-v01.yaml)は従来のコード生成・遷移・負荷測定を再現するためのテスト専用データであり、画面の変更は転記しない。

## 週別アサイン

**1セルの反映と、2名×2週の編集を別の例で確認する。** 佐藤の標準稼働率は80%。2026年12月14日（月）から始まる週を編集する。実装から読み取った挙動を記録した。業務上の正しさはレビューで判断する。

- [週別画面](screens/weekly.screen) と [初期データ5件](weekly.fixtures.yaml) を使う。
- [ドメイン整理と未解決事項](../../docs/domain/yabane.md) は言語の変更を検討するための資料。
- [Yabane の参照版](https://github.com/itwillrain/yabane/tree/efb60b36dba213bed190936188129f7486b28543/src/features/assignment) と [画面テスト](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/assignment/Team.test.tsx) を基準にした。

## 最初に比較する3件

| Fixture | 入力欄の値 | 編集できるか | 週の実効稼働率 | 下書きの週指定 |
| --- | --- | --- | --- | --- |
| inherited | 空欄（ヒント80） | はい | 80% | なし |
| explicitZero | 0 | はい | 0% | 0 |
| beforeStart | 0 | いいえ | 0% | 50を保持 |

後ろの2件は表示値だけでは区別できない。開始週を対象週まで戻せば、保持していた50%が再び適用される。期間の両端は含む。`overridden` は開始週と終了週が対象週と同じ場合、`afterEnd` は終了後を確認する。

`given.member` は必要な値だけを抽出した前提データ。Yabane の保存 API へのリクエストには使えない。`expected.fields` に書いたのは初期の入力値だけで、活性、ヒント、実効値は上表で確認する。

## 操作シナリオ

各行は独立した試験。対象週は期間内で試算成功とし、別週に30%を設定して変更されないことも確認する。

| ID | 初期の週指定 | 操作 | 反映前の下書き | 反映前の元の計画 | 反映成功時の週指定 |
| --- | --- | --- | --- | --- | --- |
| W01 | なし | 50を入力 | 50 | なし | 50 |
| W02 | 50 | 消去 | 指定なし、実効80 | 50 | なし |
| W03 | 50 | 0を入力 | 0、実効0 | 50 | 0 |
| W04 | 50 | 101を変更処理へ渡す | 100 | 50 | 100 |
| W05 | 50 | −1を変更処理へ渡す | 0 | 50 | 0 |
| W06 | 50 | 49.5を変更処理へ渡す | 50 | 50 | 50 |

W04〜W06 は変更関数の入力例。ブラウザでのキー入力途中の挙動は別途確認する。週を編集すると個別の稼働率を使う設定が有効になる。既存の担当者別設定は維持する。

**失敗経路の確認**　下書きの試算が失敗した場合は完了予定日が「未定」になり、反映ボタンを押せない。試算成功後に反映処理自体が例外を返す場合はエラーを表示する。試算や反映の失敗は外部応答として再生する。`applied` はサンプルの観測終了点で、別画面やサーバー保存の完了を意味しない。

## 2名×2週で同じセルを追跡する

[画面](screens/matrix.screen) と [初期データ](matrix.fixtures.yaml) はテスト用に4セルを固定した抜粋。実際のYabaneは8週を表示する。初回表示と最初の変更だけを扱う。

| メンバー | 12月14日週 | 12月21日週 |
| --- | --- | --- |
| 佐藤（a） | a14 は明示0、編集可 | a21 は空欄、実効80、編集可 |
| 鈴木（b） | b14 は期間外で0、保持値50、編集不可 | b21 は30、編集可 |

1. `original` と `reversed` をそれぞれ初期状態にする。配列の順序だけが違う。レイアウトの並べ替え機能は想定しない。
2. Viewerは読込時に `openButton` から `openMatrix` を実行する。`ready` で a14 と b14 の編集可否を確認する。可変行を使う週別DSLの別試験で鈴木の開始週を14日に変更すると b14 は50、編集可になる。
3. 初期状態から `changeWeek` に `{ memberId: "b", weekStart: "2026-12-21", rawValue: "65" }` を渡す。両方の並びで b21 だけが65になる。b14 の保持値は50のまま。
4. 複数回の変更は週別DSLで確認する。再度初期状態から a21 に50を入力し、反映せずに消去する。実効値は80に戻り、元の計画は変わらない。

Viewerは `rawValue` を空文字なら null、それ以外は整数に変換して対象セルに送る。DSLが範囲と遷移を検査し、変更したメンバーと週を記録する。例として `{"observe":["b21"],"steps":[{"send":"openButton"},{"send":"b21","value":65}]}` を `matrix.json` に保存し、`node packages/cli/dist/index.js trace examples/yabane/screens/matrix.screen matrix.json` で再生する。固定例の `b14` は期間外表示専用。保持値・期間変更・再編集・試算は週別DSLを同じFixtureで照合する。[検証結果と判断](../../docs/domain/yabane.md) も参照。

## リポジトリでの再確認

依存関係を導入済みの Screen Spec ルートで実行する。

```sh
pnpm run validate examples/yabane/screens/matrix.screen examples/yabane/matrix.fixtures.yaml
pnpm run testgen examples/yabane/screens/matrix.screen --test-data examples/yabane/matrix.fixtures.yaml --format markdown
node packages/cli/dist/index.js testgen examples/yabane/screens/weekly.screen --test-data examples/yabane/weekly.fixtures.yaml --format markdown
```

2名×2週の生成対象は遷移2件と初期表示2件。週別DSLの配列・操作の項目に初期表示5件が加わる。W01〜W06 は手動レビュー用であり、自動生成の件数には含まれない。

## CSV 取り込み（M11）

[CSV画面](screens/exchange.screen)・[Fixture](exchange.fixtures.yaml) は取り込みモード、既存タスクあり、同時読込なしを前提とした抜粋。候補数は実際の Yabane の候補概要から得る観測用の値。候補なしは 0、未観測は値なしとして区別する。フローの入力と外部応答を使い、読込開始・成功・失敗と反映方法の選択を確認する。

```sh
node packages/cli/dist/index.js testgen examples/yabane/screens/exchange.screen --test-data examples/yabane/exchange.fixtures.yaml
node packages/cli/dist/index.js verify examples/yabane/screens/exchange.screen apply examples/yabane/exchange.failed.domain.json
node packages/cli/dist/index.js coverage examples/yabane/screens/exchange.screen apply examples/yabane/exchange.apply.coverage.json examples/yabane/exchange.fixtures.yaml
```

失敗状態では候補数 0 / 1 と追加 / 入替の全4入力で反映不可。preview 状態の2つの Fixture では通知引数の網羅率 2/2 となる。追加に対応するのが `replace=false`、入替が `replace=true`。これは明示した観測入力での評価であり、CSV 解析・値の消去・計画更新を実行した結果ではない。[判定表と検証限界](../../docs/domain/language-design.md) を参照。
