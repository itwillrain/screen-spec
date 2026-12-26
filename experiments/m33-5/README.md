# M33.5　AIが書いた操作条件を反例から直す

日程案が差戻し中でも共有できてしまう。初稿はスキーマと参照の検証を通ったが、禁止したい4通りのうち2通りで共有を開始できた。AIが修正したのは[固定入力](share.view.json)の共有ボタンの有効条件1行。修正後は、禁止4件と許可2件がすべて[事前の期待値](../../packages/core/test/ai-authoring.test.ts)に一致した。

## 実験の進め方

1. [要件](requirements.md)を読み、承認状態と共有先の全組合せを列挙する。仕様作成前にテストと[全入力](all.json)、[禁止入力](forbidden.json)を固定する。
2. 仕様作成役に要件を渡す。画面の YAML だけを編集対象とし、初稿では差戻しを見落とす誤りを意図的に入れる。
3. 通常の検証、分岐の診断、禁止条件の検証の順で実行する。反例の入力、開始できた操作、遷移先を読み、要件と食い違う最初の条件を特定する。CLI の結果だけでは業務要件の正否は決められない。
4. 修正後も同じ入力とテストを使う。禁止条件を満たしても、許可した2件が進めなかったり、確認先が逆だったりすれば失敗とする。

## 反例の読み方

初稿の `fields.approval != "pending"` は差戻しも許す。`verify` が返した最初の反例は、状態 `review`、承認状態 `returned`、社外向け `false`。期待は拒否だが、実際には `share` が `internal` を選び `confirmInternal` に進んだ。個別テストで社外向けにも同じ問題を確認した。両方の分岐に入る前の `enabledWhen` を `fields.approval == "approved"` に絞った。

| 承認状態 | 社外向け | 期待値 | 初稿 | 修正後 |
| --- | --- | --- | --- | --- |
| 承認待ち | オフ | 無効 | 無効 | 無効 |
| 承認待ち | オン | 無効 | 無効 | 無効 |
| 差戻し | オフ | 無効 | 社内確認 | 無効 |
| 差戻し | オン | 無効 | 社外確認 | 無効 |
| 承認済み | オフ | 社内確認 | 社内確認 | 社内確認 |
| 承認済み | オン | 社外確認 | 社外確認 | 社外確認 |

## 手元での再現

履歴を含むチェックアウトのルートで実行する。初稿の条件を現行の固定JSONに適用して一時ディレクトリに保存するため、作業中の仕様を上書きしない。初稿の `verify` だけは終了コード3が期待値。4は判定不能なので成功に含めない。

```sh
set -eu
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build:cli
dir=experiments/m33-5
cli=packages/cli/dist/index.js
tmp=$(mktemp -d)
trap 'rm -f "$tmp/draft.view.json" && rmdir "$tmp"' EXIT
node --input-type=module <<'NODE' > "$tmp/draft.view.json"
import { readFileSync } from "node:fs";
const doc = JSON.parse(readFileSync("experiments/m33-5/share.view.json", "utf8"));
doc.screen.fields.shareButton.enabledWhen = 'fields.approval != "pending"';
console.log(JSON.stringify(doc));
NODE

for spec in "$tmp/draft.view.json" "$dir/share.view.json"; do
  node "$cli" validate "$spec"
  node "$cli" diagnose "$spec" share "$dir/all.json"
  status=0
  node "$cli" verify "$spec" share "$dir/forbidden.json" || status=$?
  if [ "$spec" = "$tmp/draft.view.json" ]; then
    test "$status" = 3
  else
    test "$status" = 0
  fi
done
pnpm exec vitest run packages/core/test/ai-authoring.test.ts
git diff eb1f51a5 2a1b9fad --stat
git diff eb1f51a5 2a1b9fad -- "$dir/share.screen.yaml"
```

`diagnose` は6件のうち選択4・拒否2から選択2・拒否4に変わる。未選択と判定不能は両試行とも0件。`verify` は禁止対象だけを検証し、許可2・拒否2から許可0・拒否4に変わる。最終版は社内と社外の分岐が各1回選択される。

## 試行記録

同じAIが架空の課題、期待値、初稿、修正を担当した。人が行ったのはマイルストーンの指定で、試行中の条件修正への介入は0回。意図的な誤りを使った1課題なので、未知の要件に対するAIの正答率や自動修正の成功率は推定できない。再現できる範囲は保存した2版の挙動と検証手順で、AIの生成文にはばらつきがある。

| 試行 | validate | diagnose | verify | 事前テスト |
| --- | ---: | ---: | ---: | ---: |
| 1 初稿 | 368 ms | 493 ms | 398 ms | 1,317 ms・失敗 |
| 2 修正 | 562 ms | 747 ms | 498 ms | 1,101 ms・成功 |

Linux、Node.js 24.24.0。各コマンドを独立したプロセスで1回ずつ計測。初稿ファイルの書き出し直前から修正後のテスト終了まで24.85秒。途中の反例確認と初稿のコミット待ちを含む。課題設計、期待値作成、モデルの初稿生成、全体CIは含まない。

- `ea1d7e34` で要件、入力、期待値を先に固定した。`eb1f51a5` で初稿を追加し、`2a1b9fad` で YAML だけを変更。修正直後に4ファイルの SHA-256 が固定時と一致した。UI、生成物、評価器に変更はない。
- 後続の `f2da974b` は Oxfmt によるテストの折り返しだけ。空白を除いた内容が一致することを確認した。
- 「社内は例外あり」という[追加依頼](requirements.md)は判断保留。承認待ちと差戻しで誰が何を許可されるかを人が決めるまでは、この検証結果を例外の根拠に使えない。実際の送信処理やサーバーの認可も検証範囲に含まれない。
