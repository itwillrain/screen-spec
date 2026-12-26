# 管理系8画面の移行前チェック（#116）

リポジトリ直下で `pnpm run build:core` と `cargo build --manifest-path crates/screen-model/Cargo.toml --bin screen-check --locked --offline` の後に実行する。通常のCLI結合試験でも、8種類の変更の検出とOpenAPIパスの必須条件を確認する。

```sh
node experiments/admin-migration/check.mjs
node experiments/admin-migration/check.mjs candidate.json
```

引数なしでは現在の画面定義とOpenAPIを照合する。新規作成時にIDを省略できる notification-edit が、必須の notificationId を要求する PUT に接続されているため、現時点では missing に1件を出し終了値1になる。この例に新規作成APIはない。通常CIでは既知の1件を明示して検出し、増減時は業務上の扱いを再確認する。

引数ありでは移行候補の画面契約を配列で渡す。各要素は screen の内側に相当するオブジェクト。id で照合し、fields、events、states、data、route、params、design、layout、ui、transitions、apiBindings、accessControl、fieldBindings の追加・欠落・変更箇所を changed に返す。画面の順番は不問。画像やレイアウト内部の順番は区別する。差分または必須パスの不足があれば終了値1。候補は移行作業中に生成し、複製を正本として保存しない。

対象はサンプルのインラインのパス引数と、全APIで一意な operationId。OpenAPIのパス共通引数と操作単位の引数を両方調べる。外部参照の解決、実際の遷移元が渡す値、認可、画像の描画、API実行は保証しない。照合用DSLの実行結果は別途、監査ログとRoleのCLI結合試験で確認する。これだけで公開先を切り替えない。

#116 の9例は毎回1か所だけ変え、画面IDと元のJSON Pointerまで確認する。項目の入力種別・上限・固有画像、送信失敗のHTTP status、保存分岐の順序も対象。これは記述上の比較で、同じ参照先の内容変更や実行結果の同等性は別途検証する。候補から項目や操作が未取得の場合も欠落として扱う。

## Role 検索

通常画面の string.length は読み取り専用の int。HTML の maxlength と同じ UTF-16 コード単位で数える（「確」は1、🌸は2）。Role 一覧は入力途中の値を保持し、50を超えると検索・並べ替え共通の fetchRoles を拒否する。50以下に戻すと再試行できる。

## Role 一覧から詳細への移行試験

共通 DataTable の行キー・列・ソートイベントとコンパイル後の repeat を照合し、画像の参照先・10個の対応先・矩形の範囲を検査する。openRole 後の selectedId を詳細の必須 roleId に渡す。URL のみパス要素をエンコードし、API には元の ID を渡す。再検索・並べ替えで選択を解除した後は遷移できない。

roles.mjs は移行試験専用。遷移情報を未取得（unavailable）、未定義または不完全（undefined）、明示的に0件（none）、取得済み（known）に分ける。未取得のときは空配列を補わない。

## 公開版

Role 2画面は examples/pages/permissions/*.screen が操作の正本。contracts.tsv と共にコンパイルし、project.mjs が共通表・API・遷移を接続する。画像・配置・説明は *.design.json、列・行キー・条件・応答の割り当てはIRから取得。旧画面YAMLの読み込みなしで動作する。Viewer の *.view.json はビルド生成物。変更はDSLまたはデザイン元に加える。

?screen=role-list で検索・並べ替え・選択、?screen=role-detail&roleId=R2 で模擬応答を確認する。ID省略時はR2。未割当のR1は利用者0人。空結果は初期状態に戻して再検索する。Users APIの3値に任意のRole IDを変換する規則が未定のため、利用者一覧は明示的に絞り込みなしで開く。

## 監査ログ

公開用の管理画面は examples/pages/compile.mjs に登録する。監査ログは audit/log.screen と contracts.tsv をコンパイルし、audit/project.mjs で OpenAPI の dateFrom（date）と共通UIを解決する。開始日はDSLでは文字列。Viewerは日付入力で受け付け、空欄を指定なしとして扱う。API側の形式変更、検索引数の取り違えは生成時にエラーになる。

?screen=audit-log では模擬データ22件を20件ずつ表示する。日時で並べ替え、2ページ目のまま失敗させて表示が残ること、再検索で先頭に戻ること、該当なし、ユーザー一覧への移動を確認できる。管理画面の詳細JSONは生成物で、旧画面YAMLは不要。CLIの横断検査は生成した3画面と残る5画面を合わせて検査する。
