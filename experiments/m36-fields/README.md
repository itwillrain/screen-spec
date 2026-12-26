# M36 メール項目を一度変更して影響先を照合する

#106 の検証用。既存の [EmailField](../../examples/components/fields.yaml) から型・必須・表示名を、参照先の [EmailFormat](../../examples/components/validations.yaml) から形式を取る。現行のメールに最大長はない。編集画面の50字制限は氏名用。公開版に新しい制約を加えず、`revision(50)` と `revision(100)` で共有定義にだけ最大長を設定して比較する。

[ユーザー編集](../../examples/pages/users/edit.screen.yaml) の実際の項目とリクエスト対応、新規作成の[入力部分の例](create.json) を使う。新規作成は既存の createUser に結び付けた検証用の抜粋で、公開画面ではない。両方とも純粋な参照を使い、新構文は不要。入力単位の DSL を生成し、形式・長さの判定を valid として渡す。#105 の観測時に欠損・null・型違いは判定不能、形式違反・長さ超過は拒否。入力から渡された valid は信用しない。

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
