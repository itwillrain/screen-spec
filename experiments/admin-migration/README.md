# 管理系8画面の移行前チェック（#116）

リポジトリ直下で `pnpm run build:core` の後に実行する。通常のCLI結合試験でも、8種類の変更の検出とOpenAPIパスの必須条件を確認する。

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

roles.mjs は移行試験専用。遷移情報を未取得（unavailable）、未定義または不完全（undefined）、明示的に0件（none）、取得済み（known）に分ける。未取得のときは空配列を補わない。遷移・画像・共通 UI はまだ旧定義から取得する。画像の描画、ユーザー一覧の絞り込み引数、通常 Viewer の接続は未検証。
