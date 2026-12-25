# M17　Yabane の CSV 取込を React で試す

[画面仕様](../../examples/yabane/exchange.screen.yaml) の範囲は取込モード、既存タスクあり、同時読込なし。[元の Exchange.tsx](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/exchange/Exchange.tsx) の run と onSave に合わせ、読込開始時に候補を消し、失敗後に古い候補を適用できないようにする。成功時の追加・入替は計画の更新を依頼した時点で観測を終える。保存完了は保証しない。

## 組み込み

[サンプル](../../apps/viewer/examples/exchange.ts) は Viewer 本体の配信対象外。M16 の[生成物](../../packages/core/test/fixtures/exchange.generated.ts) をテストと共有する。アプリでは[生成手順](typescript-runtime.md)に従い、生成先から import する。画面ごとに一度ストアを作り、React に渡す。

```tsx
const [store] = useState(() => createExchange({
  read: selectAndParseCsv,
  apply: updatePlan,
}));
return <Exchange store={store} />;
```

- read は候補名の配列を返す非同期関数。解析失敗時は reject する。apply は選択された append または replace と候補を受け取る同期関数。実際のファイル処理や計画の更新は呼び出し側が担う。
- React は useSyncExternalStore で変更を購読する。読込中は再選択できない。イベントハンドラでも現在の観測入力で評価するので、再描画前に連打しても二度目の反映は通らない。
- 表示条件 visibleWhen、活性条件 enabledWhen、追加・入替の分岐の3つを UI に転記する必要がなくなる。visibleWhen は項目の式だけを判定し、判定不能なら例では非表示。権限の確認は別途必要。
- 手書きで残るのは初期状態、選択に対応する3イベントの列挙、候補の消去と件数への変換、外部結果とイベントの対応、分岐名と反映処理の接続、描画。今回の導入量はストアと描画で83行、外部関数2つ、追加依存0。既存 React と生成物を利用した試作で、実アプリ移行の人時は未計測。

[テスト](../../apps/viewer/examples/exchange.test.ts) ではストア操作と React の静的描画を照合する。実ブラウザの操作、CSV 解析、元アプリの実行は含まない。候補0件の反映不可は Screen Spec 側で追加確認する境界例。

## 計測

ルートで pnpm run build:core の後、`node --import tsx apps/viewer/examples/measure-exchange.ts` を実行。Node v24.24.0、1万回のウォームアップ後、10万回ずつ9組の中央値。

| 操作 | 1回あたり |
| --- | ---: |
| 手書きの正常系で追加・入替を選択 | 0.010 µs |
| 同じ入力で生成モジュールの apply を評価 | 0.175 µs |
| ストアの入替チェック切替、再評価、購読者1件への通知 | 0.236 µs |

上2行は preview で候補1件、入替の真偽を交互に渡す。手書きは比較用の最小実装。共通評価の追加コストは約0.165 µs。下段は別の操作で、React の再描画や I/O は含まない。代表操作では条件の重複を避けるため共通 Runtime を使う。大規模画面と実際の描画負荷は未検証。
