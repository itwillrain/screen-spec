# @screen-spec/cli

@screen-spec/core を使って Screen Specification を検証し、テスト項目候補を出力する CLI です。

## Install

```sh
npm install --save-dev @screen-spec/cli
```

## Usage

```sh
npx screen-spec validate examples/yabane/screens/weekly.screen
npx screen-spec testgen examples/yabane/screens/weekly.screen --format markdown
```

複数の画面とFixtureをまとめて `validate` に渡すと、画面間遷移やFixtureの参照も検査します。DSLの画面はコンパイラの共通IRから画面IDと項目IDを取り出します。指定していない画面や存在しない項目には警告を出します。混在入力で画面IDが重複するとエラーになります。

[コンパイラの準備](../../crates/screen-model/README.md)後、リポジトリ直下で実行します。

```sh
node packages/cli/dist/index.js validate examples/yabane/screens/*.screen examples/yabane/*.fixtures.yaml
```

外部契約は末尾の `--contracts <api.tsv>` でDSLだけに指定できます。単体のflow・arrayは画面IDを持たないため、Fixtureと分けて検証してください。

## 監査ログの移行検証

[監査ログの操作例](../../examples/pages/audit/log.screen) が公開Viewerの正本。既存の6イベント、検索条件、一覧行とページ情報を照合する。

```sh
node packages/cli/dist/index.js validate examples/pages/audit/log.screen --contracts examples/pages/audit/contracts.tsv
node packages/cli/dist/index.js trace examples/pages/audit/log.screen examples/pages/audit/search.json --contracts examples/pages/audit/contracts.tsv
node packages/cli/dist/index.js testgen examples/pages/audit/log.screen --contracts examples/pages/audit/contracts.tsv
```

ホストからの初回読込完了を `loadedButton` で模擬する。検索はOpenAPIの既定値1、ページ移動は指定ページ、並べ替えは現在ページを送る。APIに並べ替え条件の定義はない。失敗時は表示済みの行を保持し再試行できる案を検証する。実通信、日付形式の検査、共通UI・画像との対応、画面間遷移先の実行は対象外。

## .screen のテスト項目候補（試験版）

[ビルドと外部契約の手順](../../crates/screen-model/README.md)に従って SCREEN_SPEC_COMPILER を設定し、リポジトリ直下から実行する。

```sh
node packages/cli/dist/index.js testgen examples/yabane/screens/exchange.screen
node packages/cli/dist/index.js testgen examples/yabane/screens/weekly.screen --format csv --output weekly.csv
node packages/cli/dist/index.js testgen Cart.screen --contracts crates/screen-model/examples/contracts.tsv
```

Cart.screen には[架空ECの画面例](../../docs/domain/action-grammar.md)を保存する。生成元はコンパイル済みのIR。既存の Markdown と CSV の列を使い、操作名と分岐名から項目IDを決める。

- 画面では操作の開始条件、直接の効果、競合規則、成功・個別失敗・その他の失敗・成否不明を分ける。
- CSVでは遷移元、要求、更新項目、正数条件と0件の拒否を確認する。
- 週別では値の選択、未指定と明示0の扱い、編集可否を確認する。

生成した行は定義された分岐のレビュー用。表示項目の網羅、各分岐への到達、後続操作の最終状態は保証しない。独立した期待値や実行テストは別に維持する。画面には `--test-data` で初期表示のFixtureを追加できる。単体のflow・arrayには指定できない。Fixtureの `screen` は画面名を小文字のハイフン区切りにし、`<project>/screens/` 直下ではプロジェクト名を前置する（例 `yabane-weekly`）。期待する項目IDは共通IRと照合する。

## 観測入力で操作の可否を調べる

[CSV・週別の実行例](../../examples/yabane/README.md)を参照。コンパイラを設定し、画面DSLとJSONの定義域を渡す。旧画面YAMLの探索や代替読込は行わない。

- `verify` は全入力で開始不可なら終了0、開始できる反例があれば3、入力不足・型不一致・上限で判断が残れば4。状態と観測値を指定し、処理中の要求がない時点で評価する。そこに至る履歴は `trace` で確認する。
- [通常画面の例](../../docs/domain/quickstart.md)では、状態を宣言した同期画面のボタンを検査できる。全データ・下書きの名前を `fields` に指定する（bool、string、int、money とその任意型）。初期値は補わない。同じ操作を呼ぶボタンが複数ある場合は `"target":"footer.applyButton"` のように階層を含むIDを指定する。配列・flowとの混在、API呼出、権限の評価は対象外。
- CSVの `apply` はflowの状態、候補数、チェック値を使う。対応範囲は常時表示のボタンから呼ぶ真偽値付き通知。転送する文字列は、その状態に入る全遷移でコピーされるときだけ存在を仮定する。値の内容は検証しない。
- `diagnose` と `coverage` は通知引数の真偽を分ける。Fixtureは `given` の指定パスだけを射影する。選択可能な分岐がなければ比率はnull。入力を列挙し切れたかは `domainComplete` も確認する。
- 週別の `applyPlan` は `verify` に `{"state":"editing","fields":{"previewReady":[false]}}` を渡すと反映不可。trueは最新の試算が成功し、その後に編集していない状態を表す。反映の成否は外部応答なので分岐網羅率には含めない。

## CSVと週別の画面全体を再生する

[正本](../../examples/yabane/README.md)と[操作例](../../docs/domain/viewer-ir.md)を使う。CSV・週別それぞれの操作例を exchange.json・weekly.json として保存する。

```sh
node packages/cli/dist/index.js trace examples/yabane/screens/exchange.screen exchange.json
node packages/cli/dist/index.js trace examples/yabane/screens/weekly.screen weekly.json
```

## 単体の配列とフローを検査する固定例

リポジトリ直下で上記と同じコンパイラを指定する。次の例では期間外での編集拒否、期間復帰、明示0の反映、空欄への変更を順に確認する。

```sh
cat > weekly.trace.json <<'JSON'
{
  "initial": [{ "member": "m1", "week": "2026-12-14", "standard": 80, "inPeriod": false, "override": 50 }],
  "observe": ["display", "effective"],
  "steps": [
    { "key": ["m1", "2026-12-14"], "edit": 25 },
    { "key": ["m1", "2026-12-14"], "set": "inPeriod", "value": true },
    { "key": ["m1", "2026-12-14"], "edit": 0 },
    { "key": ["m1", "2026-12-14"], "apply": true },
    { "key": ["m1", "2026-12-14"], "edit": "" }
  ]
}
JSON
node packages/cli/dist/index.js trace examples/yabane/weekly.screen weekly.trace.json
node packages/cli/dist/index.js trace examples/yabane/exchange.screen crates/screen-model/examples/exchange.trace.json
```

週別の key は宣言順の複合キー。key だけのステップで現在値を観測できる。期間判定と反映の成否は外部から渡す。apply は全行に対する結果通知で、true のときだけ反映済みの値を更新する。accepted は通知や編集の受理を示す。最終行は display が未指定で省略され、effective は80、applied は0になる。未指定の applied は null。画面遷移や保存は行わない。

CSVでは received に count がなければ未観測、0なら受信済みの0件。要求の引数は出力しない。[結合テスト](test/screen.e2e.mjs)では既存の週別5件とCSV2件の入力・期待値を読み、画面YAMLを介さず表示値と追加・入替の要求を照合する。CSV解析と計画の更新は実行しない。

### Role一覧と詳細の移行確認（#116）

公開用の [一覧](../../examples/pages/permissions/role-list.screen) と [詳細](../../examples/pages/permissions/role-detail.screen) は CLI の結合試験で実コンパイルする。

```sh
for page in role-list role-detail; do
  node packages/cli/dist/index.js compile "examples/pages/permissions/$page.screen" --contracts examples/pages/permissions/contracts.tsv
done
```

一覧は初期取得済みの roleRows を受け取り、取得結果の有無に応じて onLoaded または onEmpty を送る。行の選択後、ホストが selectedId を詳細の roleId に渡す。詳細の取得完了は要求中でなく応答IDが一致した場合に限る。不一致の値は内部データに存在し得るため、表示には read を使う。利用者数が正の場合のみ「このRoleのユーザーを見る」を表示し、実行を許可する。

この例は API 通信や認可を行わない。検索語の50文字制限、選択ID、利用者0人の操作拒否を確かめる。

### お知らせ3画面の移行確認（#116）

[一覧](../../examples/pages/notifications/list.screen) → [詳細](../../examples/pages/notifications/detail.screen) → [編集](../../examples/pages/notifications/edit.screen) を公開用の正本とする。結合試験では一覧の行キーから選択したIDを詳細・編集の初期値に渡し、詳細の応答IDが違う場合の表示・操作拒否、アーカイブ済みの非表示、プレビュー中の保存拒否、保存失敗後の再試行と結果不明時の再送防止を確認する。

一覧からの新規作成はIDなしのPOST、詳細からの更新はID必須のPUT。操作と契約の対応を[外部契約の検査](../../experiments/admin-migration/README.md)で照合する。

公開Viewerでは予約日時を日本時間で指定し、現在以前の値を拒否する。即時公開に切り替えると予約日時を破棄する。API応答は模擬データで、実際の通知は送信しない。

### ユーザー一覧と編集の移行確認（#116）

[一覧](../../examples/pages/users/list.screen)・[編集](../../examples/pages/users/edit.screen) を正本とし、公開用データを生成する。

- 一覧で選択した行のIDとホストが取得した利用者のIDが一致するときだけ編集を開始する。ホストが既存の権限表から操作ごと・項目ごとの許可を渡す。未指定時は拒否。操作主体のロールと編集対象のロールを別々にして4×3通りを試す。
- VALIDATION_ERROR、一般の失敗、結果不明を分け、入力の修正・再試行・再送抑止を確認する。エラーコードとHTTPステータスの組合せはホストが確認する。予備メールは更新要求に含めない。
- 公開Viewerでは検索、選択ID、操作中の権限変更、取消時の下書き破棄、保存と再試行を検査する。実サービスではサーバー側の認可も必要。

### 更新対象を確定する手順（#233）

ユーザー更新、お知らせ更新・アーカイブは要求番号と対象IDの両方を検査する。DSL の成功処理から `run confirmTarget(result.data.id)` を呼び、対象IDとの一致を要求する。Runtime は一連の処理をまとめて確定するため、不一致なら `reply` は false になり、成功状態・表示・受信データは反映されない。

ホストでは古い要求番号の応答を破棄する。現行の更新要求で成功応答が拒否された場合は同じ要求番号で `{ kind: "unknown" }` を通知し、結果を確認するまで再送を止める。実サービスでは対象を再取得して確定する。Viewer の擬似応答は要求元から作成されるため、不一致の検査は CLI 結合試験で行う。新規作成は応答でIDを採番するため、更新時の一致条件を適用しない。
