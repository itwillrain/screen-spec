# M16　TypeScript から画面仕様を使う

[Issue #33](https://github.com/itwillrain/screen-spec/issues/33) では型と操作評価に必要なデータをビルド時に生成する。実行時は専用のエントリ `@screen-spec/core/runtime` で M7 の条件評価・操作可否・分岐選択を共有する。追加依存はない。

## 使い方

リポジトリのルートで core をビルドし、次のコードを Node の ESM で実行する。入力は検証・参照解決済みの単一画面とする。

```js
import { writeFileSync } from "node:fs";
import { resolveDocument, validateDocument } from "@screen-spec/core/node";
import { generateScreenModule } from "@screen-spec/core";

const path = "examples/yabane/exchange.screen.yaml";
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
