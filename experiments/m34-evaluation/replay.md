# CSVの遅延応答とFORMSの再同意を比較する

[#123](https://github.com/itwillrain/screen-spec/issues/123) ・ [実行コード](replay.mjs) ・ [回帰検査](replay.integration.mjs) ・ [評価版 d1db579](https://github.com/itwillrain/screen-spec/blob/d1db579bd4beee7ccb49b16b15355ad88808944f/experiments/m34-evaluation)

**同じ最終状態でも、途中の1手だけ危険な操作が許可されることがある。** FORMSでは数量変更時の同意解除を削ると、見積Bの成功後、再同意前に確認できてしまう。その後に再同意して確認まで進むと差は消える。

## 再現

依存導入済みのリポジトリ直下で、Node.js 24、Rust、Gitを使う。コンパイラは同じ版からビルドする。評価コードと信頼できる原本だけを使用し、外部サービスは呼ばない。

```sh
(cd crates/screen-model && cargo build --locked --example check_screen --target-dir target)
node --import tsx --test experiments/m34-evaluation/replay.integration.mjs
node --import tsx experiments/m34-evaluation/replay.mjs "$(git rev-parse HEAD)"
```

- 原本と変更案を別々にコンパイルし、各列で新しいRuntimeに同じ順序で入力する。変更案はメモリ内だけ。SHAは呼び出し時の記録で、未コミットの原本変更は含めないこと。
- `before` は手で固定した期待値と一致した実測値。基準の不一致、コンパイル失敗、手順の欠落は停止する。`after` は変更案の実測値。`first` は最初に観測値か受付結果が変わった手、`firstAvailability` は初めて反映・確認の可否が変わった手。差がないときは null。各手の `diff` に異なる項目を残す。
- 実測の対象はコンパイラとRuntime。画面の描画、実際の通信や注文、人の作業時間は未計測。別の版で再現するときはSHAと入力条件を添え、同じ項目が見えない場合は未観測とする。

## CSV

[統合画面の原本](https://github.com/itwillrain/screen-spec/blob/d1db579bd4beee7ccb49b16b15355ad88808944f/docs/domain/composition-syntax.md#L30-L65) を使い、[#177 の単体フローの検査](https://github.com/itwillrain/screen-spec/blob/d1db579bd4beee7ccb49b16b15355ad88808944f/packages/cli/test/screen.e2e.mjs) で固定した遅延失敗の前後を分けた。画面側は入替の既定値 false のまま。AとBは発行された別の要求IDに紐付ける。

| 手 | 基準版の期待値と実測 | refreshの latest を reject に変えた版 |
| --- | --- | --- |
| read A | reading、件数未受信、反映不可 | 同じ |
| refresh B | Bを発行 | Bを拒否。最初の差 |
| B success | preview、fresh、2件、反映可能 | 要求がなく応答未投入。reading、反映不可 |
| A failure | 拒否。エラーなし。Bの候補・2件・反映可能を維持 | Aが有効なため失敗を受理。failed、obsolete |
| apply | fresh・入替なしで updatePlan を1回要求、反映後は再実行不可 | 拒否 |

`accepted: null` は対応する要求が発行されず応答を渡せなかった場合。応答を渡して拒否された false とは区別する。件数の null は未受信で、0件とは異なる。

- pending はBの成功前にAが失敗。基準はAを拒否し、Bの成功後に反映できた。latest はB自身の失敗を受理し current を表示用データに保持。failure は単独のAの失敗、cancel は取消後のA失敗で、どちらも refresh の変更による差なし。
- zero だけは [件数条件](https://github.com/itwillrain/screen-spec/blob/d1db579bd4beee7ccb49b16b15355ad88808944f/docs/domain/composition-syntax.md#L55-L57) を外す。Bの0件受信時に反映可否だけが変化。label は件数ラベルだけの変更で動作差なし。
- [Viewer実験版](https://github.com/itwillrain/screen-spec/blob/d1db579bd4beee7ccb49b16b15355ad88808944f/apps/viewer/experiments/dsl-review/README.md) の0件比較と照合できる。反映ボタンは原本63行目、抽出画面34行目。ボタンの行と条件の行は別。読込と応答を1手にまとめた操作や取消後の遅延応答だけでは、AとBを分離した検証を代替できない。

## FORMS R3

[既存の搬入条件](../ir-verification/delivery.mjs) と[復帰検査11問](../ir-verification/recovery.mjs) を再利用。椅子2脚・上限3のカートから開始。Aは1,200、Bは1,800。初回の同意と搬入確認を済ませ、[数量変更と再計算](https://github.com/itwillrain/screen-spec/blob/d1db579bd4beee7ccb49b16b15355ad88808944f/docs/domain/action-grammar.md#L54-L85) の境界を観測する。確認可否は状態を進めない available で読み、最後に実際の確認操作も行う。

| 手 | 基準版 | keep（同意解除を削除） |
| --- | --- | --- |
| A要求 → A成功 → 同意 → 搬入確認 | 両方オン、確認可能 | 同じ |
| 3脚に変更 | 見積なし、同意オフ、搬入確認オン、確認不可 | 同意だけオンのまま。最初の差 |
| B成功 | 搬入確認を保持、再同意まで確認不可 | 再同意前に確認可能 |
| 再同意 → 確認 | reviewing | 同じ。途中の差は記録に残る |

- fixed は [事前固定のR3](cases.json) で、再計算時に同意を強制的にオンにする。初回A要求で既に差が出る。搬入未確認のため確認可否の最初の差はB成功時。keep は同意の保持だけを切り分けた追加実験。label はボタンの文言変更で動作差なし。
- 再計算中の同意は画面から隠れるため、内部の agreed と表示中のチェック値を混同しない。ViewerでR3を配布する前に、B成功後の両入力、確認可否、再同意後の復帰、定義位置を照合する。[初見レビュー](scoring.md) の対象IDは自動で増やさない。CSVと追加変更を固定違反6件の母数に含めない。

## #204 のViewer向け再生との照合

[①の e399334](https://github.com/itwillrain/screen-spec/blob/e3993343b252acd525e4983e29cc67eb3274de13/docs/domain/viewer-ir.md) を別コピーでコンパイルした。上記の比較結果は版番号を除き d1db579 と一致。さらに `toViewerIr` と `replayScreen` で [CSVの5手](trace-csv.json) と [Cartの8手](trace-cart.json) を実行し、[観測結果の検査](trace-check.mjs) に通した。ブラウザへの組み込みは含まない。

- CSVは4手目のA失敗が accepted=false、preview・2件・反映可能を維持し、5手目に updatePlan を発行。候補文字列・エラー本文は公開トレースの対象外。内部検査で補う。Bを発行しない reject 版にBの応答を渡すと無効な手順になるので、この計画をそのまま流用しない。
- Cartの基準版とkeep版は5手目に金額と同意欄が非表示。内部値の差が公開トレースで初めて見えるのは6手目。keep版を基準版として検査すると不一致になることも確認した。

#204 のAPIがある作業コピーで同じコンパイラをビルドし、評価ファイルを置いてから実行する。入力はテスト用の架空値だけ。下記では基準版とkeep版を個別に検査する。

```bash
set -o pipefail
for mode in csv cart keep; do
  node --import tsx --input-type=module - "$mode" <<'JS' | node experiments/m34-evaluation/trace-check.mjs "$mode" || exit 1
import { readFileSync } from "node:fs";
import { compile } from "./experiments/ir-verification/compile.mjs";
import { deliveryChange, edit } from "./experiments/ir-verification/delivery.mjs";
import { toViewerIr } from "./packages/core/src/viewer-ir.ts";
import { replayScreen } from "./packages/core/src/screen-replay.ts";
const mode = process.argv[2];
const csv = mode === "csv";
const plan = JSON.parse(readFileSync("experiments/m34-evaluation/trace-" + (csv ? "csv" : "cart") + ".json", "utf8"));
let source = csv
  ? readFileSync("docs/domain/composition-syntax.md", "utf8").replaceAll("\r\n", "\n").match(/^screen Exchange [\s\S]*?^\}/m)[0]
  : deliveryChange().source;
if (mode === "keep") source = edit(source, "agreed = false\n    call Store.quote", "call Store.quote");
console.log(JSON.stringify(replayScreen(toViewerIr(compile(source)), plan)));
JS
done
```
