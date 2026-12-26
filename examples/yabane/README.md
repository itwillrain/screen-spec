# Yabane で画面仕様を検証する

## 編集する画面定義

CSVと週別の仕様変更は次の2ファイルに集約する。各画面に表示項目、操作、失敗後の復帰をまとめている。

| 画面 | 正本 | 実行時に確認すること |
| --- | --- | --- |
| CSV取り込み | [screens/exchange.screen](screens/exchange.screen) | 未受信と0件、追加と入替、再読込・取消後の遅延応答 |
| 週別アサイン | [screens/weekly.screen](screens/weekly.screen) | 複合キー、空欄と明示0、期間外の保持、試算と反映 |

[CLIの準備](../../crates/screen-model/README.md)後にリポジトリ直下で実行する。

```sh
node packages/cli/dist/index.js validate examples/yabane/screens/exchange.screen examples/yabane/screens/weekly.screen
node packages/cli/dist/index.js compile examples/yabane/screens/weekly.screen --viewer
node experiments/m34-2-composition/sync.mjs --write
node --test packages/cli/test/screen.e2e.mjs
```

[画面例](../../docs/domain/composition-syntax.md)はViewer実験版と実務評価用に正本から一方向で同期する。CIは同期漏れを検出する。操作の入力例は[再生契約](../../docs/domain/viewer-ir.md)を参照。従来の [exchange.screen](exchange.screen) と [weekly.screen](weekly.screen) は単体の flow-v1・array-v1 を検査する固定例。画面の変更は転記しない。

## 旧画面YAMLの撤去判断（#116）

両方とも現時点では残す。[ViewerのYAML一覧](../../apps/viewer/scripts/copy-specs.mjs)とDSL索引は別経路。[#210](https://github.com/itwillrain/screen-spec/pull/210) の 1667b58 で、対象2画面だけを一時コピーし、旧画面を両方残す・片方ずつ外す・両方外す場合を検査した。DSL索引は常に2件、Fixture文書も2件。YAML一覧は2件・1件・0件と減る。削除時は[一覧テスト](../../apps/viewer/scripts/large-sample-manifest.node-test.mjs)と旧リンクの移行も必要。

| 旧画面 | 照合済み | 削除前に切り替える経路 |
| --- | --- | --- |
| [exchange.screen.yaml](exchange.screen.yaml) | 項目ID・種類・配置、既存2件の追加／入替要求、未受信と0件、失敗と取消 | Viewerの旧タブ・項目リンク・編集・診断、yabane-exchange のFixture参照 |
| [weekly.screen.yaml](weekly.screen.yaml) | 項目ID・種類・配置、既存5件の表示・編集可否・実効値、試算失敗と反映再試行 | Viewerの旧タブ・項目リンク・編集・診断、yabane-weekly のFixture参照 |

操作再生で観測した結果と、全入力の検証や網羅率は別に扱う。CSVの旧イベントが失敗後に期待する0と、DSLの受信記録なしは同じ意味にしない。週別の0〜100への入力補正と期間判定は引き続きホスト側で行う。

[v0.1 の固定入力](../../packages/core/test/fixtures/exchange-v01.yaml)は、旧形式の生成コード・遷移・性能比較の条件を維持するためのテスト専用データ。画面の変更は転記しない。

削除は画面ごとに行う。上記の経路を移し、[受入基準](https://github.com/itwillrain/screen-spec/issues/159)に沿う実際の表示・操作性能と回帰を確認してから旧画面とその参照を外す。Fixtures、検証入力、独立した期待値、別画面の [matrix.screen.yaml](matrix.screen.yaml) は削除対象に含めない。CSV・週別の verify、CSVの coverage、両画面の testgen、[エディタ実習と性能計測](../../packages/vscode/README.md)は旧画面YAMLを読まずに実行できる。FixtureのYAMLは独立したテストデータとして残す。

## 週別アサイン

**1セルの反映と、2名×2週の編集を別の例で確認する。** 佐藤の標準稼働率は80%。2026年12月14日（月）から始まる週を編集する。実装から読み取った挙動を記録した。業務上の正しさはレビューで判断する。

- [旧画面](weekly.screen.yaml) と [初期データ5件](weekly.fixtures.yaml) は Screen Spec v0.1 の文書。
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

**失敗経路の確認**　下書きの試算が失敗した場合は完了予定日が「未定」になり、反映ボタンを押せない。試算成功後に反映処理自体が例外を返す場合はエラーを表示する。どちらも YAML の成功経路には含めていない。`applied` はサンプルの観測終了点で、別画面やサーバー保存の完了を意味しない。

## 2名×2週で同じセルを追跡する

[画面](matrix.screen.yaml) と [初期データ](matrix.fixtures.yaml) はテスト用に4セルを固定した抜粋。実際のYabaneは8週を表示する。初回表示と最初の変更だけを扱う。

| メンバー | 12月14日週 | 12月21日週 |
| --- | --- | --- |
| 佐藤（a） | a14 は明示0、編集可 | a21 は空欄、実効80、編集可 |
| 鈴木（b） | b14 は期間外で0、保持値50、編集不可 | b21 は30、編集可 |

1. `original` と `reversed` をそれぞれ初期状態にする。配列の順序だけが違う。レイアウトの並べ替え機能は想定しない。
2. `openMatrix` の期待値で a14 と b14 の編集可否を確認する。別試験で鈴木の開始週を14日に変更すると b14 は50、編集可になる。
3. 初期状態から `changeWeek` に `{ memberId: "b", weekStart: "2026-12-21", rawValue: "65" }` を渡す。両方の並びで b21 だけが65になる。b14 の保持値は50のまま。
4. 再度初期状態から a21 に50を入力し、反映せずに消去する。実効値は80に戻り、元の計画は変わらない。

`eventContext` は受け渡す値の型を宣言する。具体的な値の供給、セル更新、前後比較は実装側の責務として残る。[検証結果と判断](../../docs/domain/yabane.md) も参照。

## リポジトリでの再確認

依存関係を導入済みの Screen Spec ルートで実行する。

```sh
pnpm run validate examples/yabane/matrix.screen.yaml examples/yabane/matrix.fixtures.yaml
pnpm run testgen examples/yabane/matrix.screen.yaml --test-data examples/yabane/matrix.fixtures.yaml --format markdown
node packages/cli/dist/index.js testgen examples/yabane/screens/weekly.screen --test-data examples/yabane/weekly.fixtures.yaml --format markdown
```

2名×2週の生成対象は遷移2件と初期表示2件。週別DSLの配列・操作の項目に初期表示5件が加わる。W01〜W06 は手動レビュー用であり、自動生成の件数には含まれない。

## CSV 取り込み（M11）

[旧画面](exchange.screen.yaml)・[Fixture](exchange.fixtures.yaml) は取り込みモード、既存タスクあり、同時読込なしを前提とした抜粋。候補数は実際の Yabane の候補概要から得る観測用の値。候補なしは 0、未観測は値なしとして区別する。既存の Event と Field を使い、読込開始・成功・失敗と反映方法の選択を確認する。

```sh
node packages/cli/dist/index.js testgen examples/yabane/screens/exchange.screen --test-data examples/yabane/exchange.fixtures.yaml
node packages/cli/dist/index.js verify examples/yabane/screens/exchange.screen apply examples/yabane/exchange.failed.domain.json
node packages/cli/dist/index.js coverage examples/yabane/screens/exchange.screen apply examples/yabane/exchange.apply.coverage.json examples/yabane/exchange.fixtures.yaml
```

失敗状態では候補数 0 / 1 と追加 / 入替の全4入力で反映不可。preview 状態の2つの Fixture では通知引数の網羅率 2/2 となる。旧画面の追加に対応するのが `replace=false`、入替が `replace=true`。これは明示した観測入力での評価であり、CSV 解析・値の消去・計画更新を実行した結果ではない。[判定表と検証限界](../../docs/domain/language-design.md) を参照。
