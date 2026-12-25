# 共通IRで禁止操作を調べる

[実装](../../packages/core/src/verify-ir.ts) ・ [3形式の例](../../packages/core/test/verify-ir.test.ts) ・ [FORMS](forms.mjs)

信頼できるコンパイラが生成した画面 version 1、CSV flow-v1、週別 array-v1 を直接渡す。検証専用に条件式を書き換えず、createCompiledRuntime が実際に受理した操作と発行した要求を観測する。次は室内機器の例。電源変更を要求した直後に、電源操作と再取得が拒否されるかを調べる。

```ts
import { verifyIr } from "@screen-spec/core";

const choices = [{ send: "power" }, { send: "refresh" }];
const report = verifyIr(roomIr, {
  steps: [choices, choices],
  check(trace) {
    if (trace.length !== 2 || !trace[0].requests.includes("Lab.setPower")) return undefined;
    return !trace[1].accepted;
  },
});
```

## 結果の読み方

- steps は位置ごとの候補。例では長さ1の2列と長さ2の4列を再生し、条件に該当した2列を検査する。拒否された操作も1手。最初に見つかる反例は指定範囲で最短。同じ長さでは候補順に調べる。
- check は純粋関数として外部の要件を記述する。true は合格、false は反例、undefined は対象外。例外はテストの誤りとして呼び出し元に返る。verified は指定した有限集合のうち条件を適用した範囲だけを保証する。evaluated は再生した列数、checked は判定した列数。
- counterexample の trace に操作、受理結果、要求名、観測値が残る。画面とCSVの応答は request で要求発行元の手順を0始まりで指定する。同時に複数発行した場合は index で選ぶ。毎回新しいRuntimeで再生するので、実行ごとの要求IDを期待値に書く必要はない。週別は対象キーの編集可否と反映値を観測する。
- 空の候補、参照できない要求、未知の操作先、検査数0、探索上限などは inconclusive。既定上限は1万列、最大10万列、深さ64まで。観測の一致だけで状態を併合しない。再生コストは各列の長さの合計に依存する。入力値や行キーに対するRuntimeの拒否も観測されるため、前提となる操作が成功したことを明示的に検査する。
- 外部通信は行わない。要求への応答は候補に含める。未指定の入力、任意長の操作、サーバーの一意性やRuntime自体の正しさは保証しない。反例には入力データも含まれるので実データを共有しない。

## FORMSの追試

リポジトリ直下で依存導入後に実行する。#165 の固定セットを参照し、別ブランチに同じファイルを複製しない。main がローカルにない場合は先に取得する。

```bash
(
  set -eu
  pnpm exec vitest run packages/core/test/verify-ir.test.ts packages/core/test/compiled-runtime.test.ts
  (cd crates/screen-model && cargo build --locked --offline --example check_screen --target-dir target)
  cases=$(mktemp)
  trap 'rm -f "$cases"' EXIT
  git show ccc92a84be1f3b7c18e5b0d9ad0af4fc0a9dc90f:experiments/m34-evaluation/cases.json > "$cases"
  node --import tsx experiments/ir-verification/forms.mjs "$cases"
)
```

#166 の 398d118 に対して、#165 と同じ違反5件で反例、注文の latest 指定1件はRustの policy 診断。基準版と文言だけの3変更で誤検出なし。R3 は数量変更と価格変更の両方に波及。P1 は価格変更の応答直後に再計算要求が出ない時点で検出する。実行中の画面はDSLから生成し、期待条件は独立に定義する。手順を固定したFORMSと、操作の組み合わせを列挙する単体テストを区別する。

Node 24.24.0 と Rust 1.90 でコンパイル済みの check_screen を使用。FORMSのプロセス全体を5回測り中央値295ms、最大615ms。通常CIに別ブランチの取得や時間の閾値を加えていない。
