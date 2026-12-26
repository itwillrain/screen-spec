# M16　TypeScript から画面仕様を使う

[Issue #33](https://github.com/itwillrain/screen-spec/issues/33) では型と操作評価に必要なデータをビルド時に生成する。実行時は専用のエントリ `@screen-spec/core/runtime` で M7 の条件評価・操作可否・分岐選択を共有する。追加依存はない。

## 使い方

リポジトリのルートで core をビルドし、次のコードを Node の ESM で実行する。入力は検証・参照解決済みの単一画面とする。

```js
import { writeFileSync } from "node:fs";
import { resolveDocument, validateDocument } from "@screen-spec/core/node";
import { generateScreenModule } from "@screen-spec/core";

const path = "packages/core/test/fixtures/exchange-v01.view.json";
const validation = await validateDocument(path);
if (!validation.valid) throw new Error(JSON.stringify(validation.issues));
const { screen } = await resolveDocument(path);
const source = generateScreenModule(screen, { candidateTaskCount: "number", replace: "boolean" });
writeFileSync("exchange.generated.ts", source);
```

アプリで画面を初期化し、同じインスタンスを操作ごとに再利用する。

```ts
import { createScreen, type Input } from "./exchange.generated.js";
const exchange = createScreen();
const input: Input = { state: "preview", fields: { candidateTaskCount: 1, replace: false } };
exchange.available("apply", input); // allowed
exchange.evaluate("apply", input);  // selected, append, applied
```

状態・イベント・項目の識別子は仕様から取得する。ラベルの表示形式だけでは実効値の型を決められないので、型が分かる項目に限り生成側でスカラー型を明示する。未指定の型は unknown。欠落時の判定不能を扱うため入力項目は省略可能。実行時に外部入力を受け取る場合は M12 の検査を利用する。型指定は実行時検証を追加しない。

[生成物](../../packages/core/test/fixtures/exchange.generated.ts) と再生成結果の一致を [テスト](../../packages/core/test/generate-screen.test.ts) で確認する。6イベントと8入力の48組で操作可否と遷移を照合し、追加、入替、候補なし、失敗、情報不足は独立した期待値でも確認する。状態やイベントの誤記と数値への文字列入力を型検査の対象に含めた。

## 計測と判断

Yabane の CSV 取込1画面。Node v24.24.0 で各処理を1,000回準備後、生成・初期化は1万回、操作は10万回ずつ7組実行した1回あたりの中央値。生成は解決済みオブジェクトから TypeScript 文字列を作るまでで約8.13 µs。

| 計測対象 | 画面全体の JSON を動的に読む | 生成モジュール |
| --- | ---: | ---: |
| 画面ごとのバイト数（gzip） | 1,997（839） | 1,221（452） |
| JSON 解析と全イベントの準備 | 16.51 µs | 9.59 µs |
| preview で追加を評価 | 0.168 µs | 0.177 µs |

転送量は概算。空白なしの JSON と、Node の型除去後に行頭末の空白と空行を除いた生成コードを gzipSync で比較した。両方式に共通の runtime・evaluate・expr のローカル計測用ソースは同じ型除去・整形後に結合して約4,450バイト（gzip）。実際のバンドル、通信、画面描画、YAML の解決、TypeScript のコンパイルは測定外。

この例では生成した方が画面ごとのデータと初期化時間が小さい。操作時間は近く、実行規則を一箇所に保つため共通 Runtime を採用した。画面別に評価ロジック自体を生成する方式は未計測。規模の異なる画面での判断は M18 に残す。

## 境界

入力は M7 の観測値。出力は操作可否と選択された遷移先であり、M13 の値更新や外部要求、React 描画は含まない。共通イベントの対象を明示する必要がある場合や未対応の条件は M7 の判定不能を引き継ぐ。生成時に式を JavaScript として評価せず、画面データは JSON 文字列として埋め込む。権限による表示制御はサーバー側の認可を代替しない。

## M29　値更新と外部要求

[Issue #68](https://github.com/itwillrain/screen-spec/issues/68) で第3引数にイベントごとの M13 の TransitionRule を追加した。上の生成例で source を次のように置き換える。

```ts
const source = generateScreenModule(screen, { candidateTaskCount: "number" }, {
  readFirst: {
    kind: "input",
    set: { candidateTaskCount: 0, candidate: null },
    request: { name: "parseCsv", arguments: { csv: "string" } },
  },
  readSucceeded: { kind: "outcome", copy: { candidateTaskCount: "number" } },
});
```

```ts
import { createTransitions } from "./exchange.generated.js";
const flow = createTransitions();
const result = flow.readFirst({ state: "idle", fields: {} }, {
  kind: "input", fields: { csv: "task,days\nUI,5" },
});
if (result.kind === "transition") {
  // ホストが result.requests を処理した後、ここでは成功例を渡す
  flow.readSucceeded(result.next, { kind: "outcome", fields: { candidateTaskCount: 1 } });
}
```

生成時にイベントの存在と代入の重複・非有限数を検査する。規則が空なら従来の出力を維持する。操作名は生成型で制限し、メッセージの値は実行時に検査する。検証器と同じ prepareTransition を使い、[8手順の照合](../../packages/core/test/transition.test.ts) では拒否時に入力を進めない。規則は呼び出し側が与える。Rust 試作の要求 ID や取消は対象外。

### バンドルと性能

ルートで `pnpm --filter @screen-spec/core run build` 後に `node scripts/runtime-performance.mjs` を実行する。Node v24.24.0、M18 の CSV 画面と apply を300件増やした画面。各 apply に値更新と updatePlan 要求を指定した。Vite の ESM 出力を gzip で比較し、判定のみを import した場合のコードが規則なしと完全一致することを検査する。

| 規模・利用機能 | 生成 µs | gzip B | 初期化 µs | 操作 µs | peak RSS MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| 小・規則なし | 11 | 3154 | 16.5 | 0.155 | 48.4 |
| 小・規則あり判定のみ | 41 | 3154 | 13.6 | 0.154 | 48.5 |
| 小・更新と要求 | 37 | 3736 | 12.3 | 0.813 | 48.0 |
| 大・規則なし | 842 | 7462 | 2470 | 0.172 | 182.6 |
| 大・規則あり判定のみ | 4180 | 7462 | 2189 | 0.155 | 181.6 |
| 大・更新と要求 | 3124 | 10321 | 2688 | 0.988 | 257.5 |

生成20回、初期化100回、操作10万回を各1組準備後、9組の1回あたり中央値。生成は解決後から TS 文字列まで。初期化は判定側で全イベント、更新側で規則のあるイベントだけを準備する。更新側の操作は引数検査・次状態・要求の作成を含み、通信と描画は含まない。未使用時も生成時の規則検査と出力コストは残る。RSS は各バンドルを実行した子プロセス全体の最大値。大規模の更新側は別の実行で187.6 MiB と変動が大きく、常駐メモリの増分は未確定。
