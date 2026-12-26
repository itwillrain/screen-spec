# M17　Yabane の CSV 取込を React で試す

[v0.1 固定入力](../../packages/core/test/fixtures/exchange-v01.yaml) の範囲は取込モード、既存タスクあり、同時読込なし。[元の Exchange.tsx](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/exchange/Exchange.tsx) の run と onSave に合わせ、読込開始時に候補を消し、失敗後に古い候補を適用できないようにする。成功時の追加・入替は計画の更新を依頼した時点で観測を終える。保存完了は保証しない。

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

## M30　React Hooks とフォーム

[Issue #69](https://github.com/itwillrain/screen-spec/issues/69) の [Hooks](../../apps/viewer/examples/screen-hooks.ts) はソースとして利用する。npm 公開は行わない。M17 と同じストアを使い、画面全体の購読を項目ごとの購読に変更した。生成した評価器は表示条件と操作可否、分岐を担当する。外部の配列から件数への変換と Promise の成否からイベントへの対応はストアに残る。

```tsx
import { createExchange, useField, useEvent, useValue } from "./exchange.js";

function Controls({ store }: { store: ReturnType<typeof createExchange> }) {
  const count = useValue(store, "count");
  const replace = useField(store, "replace");
  const visible = useValue(store, "showReplace");
  const apply = useEvent(store, "apply");
  return <form onSubmit={e => { e.preventDefault(); apply.run(); }}>
    <output>{count}</output>
    {visible && <input type="checkbox" checked={replace.value}
      onChange={e => replace.set(e.currentTarget.checked)} />}
    <button disabled={!apply.allowed}>計画に反映</button>
  </form>;
}
```

別の画面では screenHooks の型引数にストア型を与え、編集可能なキーと更新関数、操作名と可否・実行関数をモジュールで一度だけ登録する。snapshot は変更まで同じ値を返す。SSR はリクエストごとにストアを分け、初回の値をクライアントに引き継ぐ。購読した値のいずれかが変わるとコンポーネント単位で再描画する。実例では件数・入替・読込を分離した。実行直前の再判定に加えて、非同期処理を始める前にストアで reading を確定する。

### 再現

ルートで `pnpm run build:core` の後、Chrome がある環境で `REPLAY_CHANNEL=chrome node scripts/react-browser.mjs` を実行する。Vite の本番ビルドで React を外部化した Hooks 単体は482 B、gzip 298 B。React DOM と検証用 UI を含む全体は gzip 62,094 B。追加依存なし。通常の Viewer 配信には含めない。

[ブラウザテスト](../../scripts/react-browser.mjs)は読込連打、失敗、再試行、成功、入替、送信連打を順に行う。解析の成否は手動で解決する Promise で制御し、実通信は行わない。件数のみを購読する要素の useLayoutEffect で初回と件数変化の2回のコミットを確認し、入替と送信で増えた場合に失敗する。React の中断されたレンダーは計数しない。
