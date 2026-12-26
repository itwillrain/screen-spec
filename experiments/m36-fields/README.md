# M36 メール項目を一度変更して影響先を照合する

#106 の検証用。既存の [EmailField](../../examples/components/fields.yaml) から型・必須・表示名を、参照先の [EmailFormat](../../examples/components/validations.yaml) から形式を取る。現行のメールに最大長はない。編集画面の50字制限は氏名用。公開版に新しい制約を加えず、`revision(50)` と `revision(100)` で共有定義にだけ最大長を設定して比較する。

[ユーザー編集](../../examples/pages/users/edit.screen) の実際の項目とリクエスト対応、新規作成の[入力部分の例](create.json) を使う。新規作成は既存の createUser に結び付けた検証用の抜粋で、公開画面ではない。両方とも純粋な参照を使い、新構文は不要。入力単位の DSL を生成し、形式・長さの判定を valid として渡す。#105 の観測時に欠損・null・型違いは判定不能、形式違反・長さ超過は拒否。入力から渡された valid は信用しない。

## 変更前に固定した期待値

|変更|入力|リクエスト|再確認するテスト|
|---|---|---|---|
|50→100字|作成・編集の email|createUser.email、updateUserById.email|両画面の email.length|
|表示名のみ|同上|なし|両画面の email.label|
|変更なし|なし|なし|なし|

一覧の入力項目、編集の altEmail、取得API、両画面の email.format は対象外。一覧の表示列は入力項目の走査範囲外。#59 のデータモデルに派生値を増やさず、循環検出は resolveRefs に任せる。#66 の compareSpecifications で解決後の項目差を拾い、最大長と表示名の差を分類する。APIは request.body の直接参照から追う。実際の UserInput.email は上限なし。別のテストで50に固定し、100字版で2操作とも矛盾を検出して両定義の位置を返す。自動更新はしない。

対象はこの2変更とローカルの UserInput への直接参照に限定する。任意の OpenAPI 合成や形式変更の影響、画面全体の操作、公開 Viewer の検証は含まない。形式は既存の正規表現を使う。文字数は DOM と同じ UTF-16 コード単位で、照合は ASCII に限定した。ブラウザ固有のメール形式判定との完全一致は未確認。

## 再現

リポジトリ直下で依存関係を導入し、CLIとCoreをビルドしてから実行する。最初の2コマンドは通常CIでも実行。ブラウザ計測には Playwright の Chromium または環境変数 CHROMIUM で指定した実行ファイルを使う。

```sh
cargo build --manifest-path crates/screen-model/Cargo.toml --bin screen-check --locked --offline
node --test --test-name-pattern=M36 packages/cli/test/screen.e2e.mjs
SCREEN_SPEC_COMPILER=crates/screen-model/target/debug/screen-check node experiments/m36-fields/check.mjs
```

49・50・51・100・101字のうち、変更前は最初の2件、変更後は最初の4件を許可。Chromium の入力欄で元の値が全部入ったか、入力後の値が妥当か、元の値を直接送信できるかを別々に検査する。20通り成功。CLIの固定期待値では表示名変更も同じ5境界で確認する。

#119 の数え方で、両画面に個別に書いた場合の変更箇所は各変更2か所、共有後は1か所、画面間の手動転記は1→0。個別記述は比較用の仮定。既存の公開画面を2か所から削減した実績ではない。参照の指定は各画面に1つ残る。APIと独立したテスト期待値は別管理。

ローカルの準備済み判定1万回、正常と不正の交互、ウォームアップ後9回の中央値。50→100字版で作成45.50→45.49ms、編集47.34→42.81ms。コンパイル・描画を除く。対象テスト8件は約0.9秒。単一環境で速度改善や実務の工数短縮までは判断しない。

## M36.1　共通ルールと利用箇所の例外（#231）

`rules.mjs` は上記の純粋参照と送信先を解決してから、検証用の例外を適用する。例外を参照の隣に書く構文は追加しない。作成Aと編集Bは同じ項目IDを使う。Bだけ表示名と必須に理由付きの例外を置く。編集権限は #233 と同じ accessFor から取得する。送信はメール項目の差分までを扱う。公開の UserInput はメール必須なので、Bの省略は実験内の更新用スキーマだけで試す。実際のAPI契約を変更しない。

|正本の変更1か所|A|B|再確認する送信先とテスト|
|---|---|---|---|
|上限50→100|49・50に加え51・100も許可、101拒否|同左|createUser と updateUserById の email、各 length|
|標準表示名|変更|通知先を維持|Aの label のみ|
|形式で a.test を除外|対象だけ拒否|同左|両送信先の email、各 format|
|Bの例外を削除|維持|必須・標準名に復帰|Bの required と label、更新の email|

空欄はAで必須1件、Bでキーなし。Bも入力済み不正なら送信を止める。編集権限の未取得は unknown、既知の拒否は forbidden。ブラウザの入力切り詰めと、値を直接指定した際の検証は別に観測する。文字数はASCIIの検証例に限定。長さ判定はUTF-16単位で、OpenAPIのUnicode全域の意味と一致する保証はない。

- ビルド後に `node --test --test-name-pattern="M36.1" packages/cli/test/screen.e2e.mjs`。ブラウザを含める場合は CHROMIUM を指定する。CIはChromeを使用。生成結果・入力と送信差分・例外と診断・影響抽出9回の中央値と最大をログに出す。
- エディタのビルド後に `node experiments/m36-fields/measure.mjs`。既存の300画面試験を5プロセスで測る。項目2件からの影響抽出時間とは比較しない。
- 独立期待値は rules.node-test.mjs。取得APIは読取専用、一覧列は表示専用の対照、altEmail は別項目として扱う。ローカルの直接参照だけが対象。合成は未解析と報告する。画面の例外、送信キーとの対応、QA期待値は引き続き管理が必要。Reactへの手動転記はなく、#109 の注文フォームや公開UIは変更しない。

Chromiumでは、権限未取得時に入力を無効化し、直接送信も拒否する。許可後は入力制限と直接代入を別々に観測し、送信可能な値だけを模擬HTTPで照合する。宛先は参照先の operationId から引く。POST /users と PUT /users/B に送る検証用のメール部分だけを比較し、完全な UserInput の送信成功とは区別する。境界値12件とBの省略2件で計14件、不正値・権限未取得による追加要求は0件。
