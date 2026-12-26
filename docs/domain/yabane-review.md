# M31.5　CSV取込の設計評価

[導入PR](https://github.com/itwillrain/yabane/pull/1) と [評価課題](https://github.com/itwillrain/screen-spec/issues/90) に基づく。現行の操作判定は維持する。次に直す対象は同期手順とストアの共通部分。今回の結果から言語の変更や全画面への展開までは決めない。

## 一つの規則を追う

「再読込に失敗したら旧候補を反映できない」は二つの性質に分かれる。

- 反映の拒否は [v0.1 固定入力](../../packages/core/test/fixtures/exchange-v01.yaml) の apply.from が preview に限られることで決まる。件数が正でも failed なら拒否する。Yabane の Frame は生成物の操作可否を表示し、保存時にも同じ評価器を呼ぶ。表示と実行で二度評価しても、条件の定義元は一つ。
- 旧データの破棄は別の責務。YAML の expects は実行命令ではない。Yabane の createImportScreen が読込開始時に候補を消し、入力編集時に要求番号を進める。番号の古い応答を無視する実装は画面仕様から生成されていない。

[生成テスト](../../packages/core/test/generate-screen.test.ts) は初回成功、再読込失敗、反映拒否、再試行成功、追加・入替を同じ観測入力で評価器と生成物に与え、あらかじめ記した期待値とも照合する。実データの破棄は [Yabane のコンポーネントテスト](https://github.com/itwillrain/yabane/blob/c3e91ad5db3ae2fff315740df6b598256e9fec58/tests/exchange-screen.test.tsx) とブラウザで確認する。Rust の [.screen](../../examples/yabane/exchange.screen) は別モデル。取消と要求の差し替えも表現するため、この検証だけでは React の実装を保証できない。

## 観測した差

Yabane の efb60b3 と c3e91ad を同じ環境で比較した。100行の貼付確認からレイアウト取得まで各60回を2組、中央値は旧2.65 / 2.90 ms、新2.65 / 2.65 ms。取込単体の gzip は 3,157 B 増加。[条件と切り戻し](https://github.com/itwillrain/yabane/blob/c3e91ad5db3ae2fff315740df6b598256e9fec58/docs/adr/0002-screen-spec.md)を参照。

上記コンポーネントテストの Exchange を React Profiler で囲み、onRender の累計を採取した。初回成功・失敗・再試行後は両版とも4・6・8回。追加後は8→9回、入替後は9→10回。テスト用の apply は閉じないため、追加の1回は applied への更新を含む。実画面では親が閉じるので同じ増加とは断定できない。プレビュー中の再計算は候補ごとにメモ化した。

反映可否の変更元は旧TSXの1か所からYAMLの1か所へ移った。手修正箇所の削減は未実証。旧版の開発時間は記録がなく、速度改善も未判定。未配布のSDKを同期する際にソース変換が必要な点は導入コストとして残る。

## 次の判断

- 状態名の変換、開始イベント選択、要求の世代管理は次の導入例でも重複するか観察する。SDK配布時には型と生成物を一緒に提供し、ソース文字列置換を廃止する。
- CSVの検証、空の計画の初期グループ処理、永続化はYabaneに残す。React依存をコアに加えない。
- M31.6では、反映の禁止に加え、失敗状態から再試行・取消で戻れる経路があるかを調べる。実装との対応範囲をモデル別に明示する。
