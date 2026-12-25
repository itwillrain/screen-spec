# M27　変更前後の操作とテストを比較する

対象は検証済みの画面仕様。変更前と変更後のそれぞれについて、参照解決した画面を画面IDごとに用意する。共有定義の参照関係には、解決前の文書から buildComponentUsageGraph で作成したグラフを渡す。

```ts
const impacts = compareSpecifications(
  { screens: oldScreens, graph: buildComponentUsageGraph(oldDocuments) },
  { screens: newScreens, graph: buildComponentUsageGraph(newDocuments) },
  [
    {
      id: "viewer-save",
      screen: "user",
      event: "save",
      input: { state: "editing", fields: { role: "viewer" } },
    },
  ],
);
```

[テスト例](../../packages/core/test/impact.test.ts) では user と team が保存ボタンを共有する。操作条件が「guest 以外」から「admin のみ」に変わると、両画面で viewer の入力例が selected から denied に変わる。共有していない other は結果に含めない。各行には画面ID、該当する項目・操作、変更された共有定義のID、テストIDと前後の入力・結果を格納する。テストの入力には機密情報を含めない。

| 分類 | 判定 |
| --- | --- |
| display | 項目の label だけの変更 |
| breaking | 画面・項目・操作の削除、型変更、必須化、null 許容の撤回。または以前成立した入力例で操作できなくなった、遷移先や分岐が変わった場合 |
| review | その他。入力例がない条件変更、外部判定待ち、例で違いが出なかった仕様変更も含む |

前後両方の共有定義の利用先を追う。項目と操作の対応は target、eventId、表示・活性・分岐条件の項目参照が対象。操作可否と遷移は既存の prepareOperation で再生する。テストは呼び出し側が渡した入力例に限る。任意のテストコードの自動発見、UI部品の描画差分、全入力での互換性の証明は含まない。APIの送受信は [M26 の照合](api-contract.md) を別途実行する。
