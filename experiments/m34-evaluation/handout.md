# FORMS 11問の読解試行

[初見レビュー](scoring.md) の設問を変えずに、設計書とRuntimeの操作記録を別々に配布する。JavaScriptが動かないプレビューや紙でも読める。この比較で測れるのは固定資料の読解時間と誤読。通常Viewerの自力操作や [R3の8手再生](r3.md) とは別の試行とする。

## 生成と確認

依存導入済みのリポジトリ直下、Node.js 24、Rust、Gitを使う。原本とコンパイラは同じコミットに揃える。

```sh
dir=experiments/m34-evaluation
out=$(mktemp -d)
(cd crates/screen-model && cargo build --locked --example check_screen --target-dir target)
node --import tsx experiments/ir-verification/forms.mjs
node --import tsx --test "$dir/handout.integration.mjs"
node --import tsx "$dir/handout.mjs" "$out"
node "$dir/review.mjs" template "$out/handout-scope.json" > "$out/scores.json"
```

- FORMS-design.html は11問と設計書、FORMS-records.html は各問と対応する操作記録。どちらもスクリプト・外部通信なし。A4縦で印刷またはPDF保存できる。操作記録は設問ごとに改ページする。
- [商品一覧](../ir-verification/catalog.screen) で選んだ椅子2脚を評価コードで引き継ぎ、問ごとに新しいCartを起動する。各手の受付、表示値、注文確認の可否、新着メッセージ、注文要求の累計を記録する。拒否は失敗応答を受理する場合と区別する。S2の4脚入力は拒否される。上限超過の明細を復元する別ケースは既存の復帰試験だけで扱う。P2は不成立が確定した失敗。U1の履歴画面への遷移、実決済、サーバーの重複排除は対象外。
- [既存の11問](../ir-verification/recovery.mjs) が失敗したら配布資料を作らない。事前固定の重大な違反6件と正常対照3件は forms.mjs で確認する。設問数や手順数を違反の母数に加えない。

## 実施

初見で経験の近い2人を1組にし、同じ媒体で各人に片方だけ配る。採点表・比較版・回答例は渡さない。全問の資料を開いてから回答と根拠の提出までを外部の時計で計測する。資料や端末の不具合があれば試行を分けて記録し、未測定を0にしない。

採点表に従い、design に設計書、viewer に今回は静的な操作記録の結果を入力する。U1の再送推奨は誤読に含めて別記。評価者が匿名ID、各問の判定、再送推奨の有無、所要秒数を入力し、下記で集計する。出力の entry と対象IDを必ず併記する。既存の通常Viewer用の範囲ファイルは更新しない。

```sh
node "$dir/review.mjs" report "$out/handout-scope.json" < "$out/scores.json"
```

操作記録ではあらかじめ選んだ手順を提示するため、実際の画面で経路を探す負担を測れない。初見での実測が揃うまで短縮率は未判定。この試行だけで通常Viewerの30%目標を判定しない。
