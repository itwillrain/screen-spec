# M14　連続操作の検証

[Issue #31](https://github.com/itwillrain/screen-spec/issues/31) の [実行例](../../packages/core/test/transition.test.ts) では、CSV 取込に失敗した状態から反映操作が成立する遷移を探す。

```ts
const search = prepareSequenceSearch(screen, cases);
const report = search(initial,
  step => step.before.state === "failed" && step.eventId === "apply",
  { maxDepth: 8, maxEvaluations: 1000 },
);
```

各候補はイベント ID、任意の対象 ID、[M13 の規則](transitions.md)、メッセージの組。初期入力は解決済みの観測値を使う。候補と画面は固定し、違反判定には現在の1遷移から分かる情報だけを使う。過去の操作を区別する必要があれば、その情報を観測値に含める。判定中に入力を変更しない。

## Yabane の再読込

テスト内で再読込時の消去を省き、反映元を failed に変更する。実際の Yabane の不具合を示すものではない。

| 操作 | 遷移先 | 候補 |
| --- | --- | --- |
| readFirst | reading | なし |
| readSucceeded | preview | UI、1件 |
| readAgain | reading | UI、1件のまま |
| readFailed | failed | UI、1件のまま |
| apply | applied | append 分岐で旧候補を反映可能 |

正常なサンプルでは再読込開始時に候補が消え、反映は preview に限る。初期値と5候補を固定し、到達した5観測点で計25回試行して違反なし。読込中の成功・失敗は明示した外部結果の候補であり、CSV の中身との対応は仮定しない。実通信、並行処理、計画の保存は検証範囲外。

## 結果の読み方

- M13 を候補ごとに準備し、幅優先で next を探索する。同じ状態・Actor・外部可否・全 Field 値の組は一度だけ展開する。fields は列挙可能な自前の文字列キーと有限数・文字列・真偽値・null からなる平坦なレコードを使う。キー順を無視し、空欄・欠落・null・0 は区別する。再訪する辺も違反判定を行う。
- counterexample は最初に確認した違反までの操作列。親をたどって復元する。既知の経路で最短となり、同じ長さでは候補の配列順を優先する。メッセージや要求の引数を含むので、機密情報を含む結果をそのままログに出さない。
- visited は初期点を含む探索キューへの登録数、evaluated は拒否などを含む試行数、depth は成立した遷移の最大の探索深さ。拒否と No Match は次の状態を作らない。判定不能と不正な入力は unknown に数え、firstUnknown に最初の例を残して探索を続ける。
- maxDepth は既定32、maxEvaluations は既定10,000。いずれも1〜100,000の整数。未展開の点や未試行の候補が残ると stop に depth-limit または evaluation-limit を返す。最後の試行でも反例を優先する。反例がなくても上限による打ち切りや判定不能があれば inconclusive。全点を展開し判定不能がない場合だけ exhaustive が true となり、指定範囲で verified を返す。

## 性能

Node v24.24.0 の型除去実行で準備済みの探索を1,000回実行後、1万回ずつ7組計測。1探索あたりの中央値は反例ありで約15.46 µs、修正版で約11.89 µs。画面の読み込み、候補の準備、I/O は除く。追加依存なし。テストでは同じサンプルと探索関数を再利用する。探索キューと訪問済みキーのメモリは登録した観測点数と各点のデータ量に応じて増える。
