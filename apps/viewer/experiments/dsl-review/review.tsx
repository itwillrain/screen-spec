import { useState } from "react";
import { createRoot } from "react-dom/client";
import { createCompiledRuntime, type CompositionIr, type ScreenIr } from "@screen-spec/core/runtime";
import "../../src/themes.css";
import "./review.css";

import { Scale } from "./scale";
import { Integrated } from "./integrated";
import { useScenario } from "./scenario";
import { SourceButton, SourceDialog, useReviewLocation } from "./navigation";
import type { Revision } from "./compare";
type Example<T> = Revision<T> &
  ({ ir: T; diagnostic?: never } | { ir: null; diagnostic: { message: string; line?: number } });
declare const __EXAMPLES__: {
  csv: Example<CompositionIr>;
  weekly: Example<CompositionIr>;
  catalog: Example<ScreenIr>;
};
const examples = __EXAMPLES__;
const labels = {
  csv: examples.csv.ir?.title ?? "CSV取り込み",
  weekly: examples.weekly.ir?.title ?? "週別アサイン",
  catalog: examples.catalog.ir?.title ?? "商品一覧",
};
type Name = keyof typeof labels;

// Fixture-only references until the compiler supplies source spans.
// Do not guess a location from an identifier occurrence or a stale line number.
function uniqueLine(source: string, declaration: string) {
  const lines = source.split(/\r?\n/).map((line) => line.trim().replace(/\s+/g, " "));
  const index = lines.indexOf(declaration);
  return index >= 0 && index === lines.lastIndexOf(declaration) ? index + 1 : undefined;
}

const product = examples.catalog.ir?.views.find((view) => view.kind === "repeat" && view.id === "product");
const quantity = product?.children.find((view) => view.kind === "number" && view.id === "quantity");
const [minimum, maximum] = quantity?.range ?? [];
const quantityLine =
  typeof minimum === "number" &&
  Array.isArray(maximum) &&
  maximum[0] === "get" &&
  maximum[1].join(".") === "product.limit" &&
  quantity?.bind?.join(".") === "product.quantity"
    ? uniqueLine(
        examples.catalog.source,
        `number quantity "${quantity.label}" bind product.quantity { range ${minimum}..product.limit }`,
      )
    : undefined;
const trialQuantity = 3;

function Reason({ name, line, children }: { name: Name; line?: number; children: string }) {
  return (
    <aside>
      <strong>{children}</strong>
      {line === undefined ? (
        <p>対応する定義を特定できません。</p>
      ) : (
        <SourceButton name={name} example={examples[name]} line={line} />
      )}
    </aside>
  );
}

function Facts({ values }: { values: Record<string, string | number> }) {
  return (
    <dl>
      {Object.entries(values).map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Catalog({ ir }: { ir: ScreenIr }) {
  const { session, perform, history, last } = useScenario(ir, examples.catalog, (input) => {
    const runtime = createCompiledRuntime(input, {
      products: [
        { id: "a", quantity: 1, limit: 2 },
        { id: "b", quantity: 1, limit: 4 },
      ],
      selected: null,
    });
    let rejected: string | undefined;
    return {
      runtime,
      get rejected() {
        return rejected;
      },
      quantity(id: string) {
        const refused = runtime.send("product.quantity", { key: [id], value: trialQuantity }) === false;
        rejected = refused ? id : undefined;
        return refused ? "商品 " + id + " の変更を拒否" : "商品 " + id + " の数量を変更";
      },
      select(id: string) {
        rejected = undefined;
        return runtime.send("product.add", { key: [id] }) === false ? "操作を拒否" : "商品 " + id + " を選択";
      },
      observe() {
        const snapshot = runtime.snapshot();
        return {
          状態: snapshot.state,
          選択した商品: (snapshot.data.selected as { id: string } | null)?.id ?? "未選択",
          "商品 a の数量": String(runtime.read("product.quantity", ["a"])),
          "商品 b の数量": String(runtime.read("product.quantity", ["b"])),
        };
      },
    };
  });
  const { runtime, rejected } = session;
  const snap = runtime.snapshot();
  const row = (snap.data.products as { id: string; limit: number }[]).find((item) => item.id === rejected);
  const selected = snap.data.selected as { id: string } | null;
  return (
    <>
      <Facts values={{ 状態: snap.state, 選択した商品: selected?.id ?? "未選択" }} />
      {["a", "b"].map((id) => (
        <div className="actions" key={id}>
          <strong>
            商品 {id}　数量 {String(runtime.read("product.quantity", [id]))}
          </strong>
          <button onClick={() => perform(`商品 ${id} に${trialQuantity}を入力`, (s) => s.quantity(id))}>
            商品 {id} に{trialQuantity}を入力
          </button>
          <button onClick={() => perform(`商品 ${id} を選択`, (s) => s.select(id))}>商品 {id} を選択</button>
        </div>
      ))}
      <p role="status">{last ?? "同じ数量を別の行にも試せます。"}</p>
      {row && (
        <Reason name="catalog" line={quantityLine}>
          {quantityLine
            ? `商品 ${row.id} の入力値は${trialQuantity}、定義範囲は${minimum}〜${row.limit}です。`
            : "数量の変更が拒否されました。"}
        </Reason>
      )}
      {history}
      <p>範囲の判定は操作時にRuntimeが行います。事前の操作可否は取得できません。</p>
    </>
  );
}

function Run({ name }: { name: Name }) {
  switch (name) {
    case "csv":
    case "weekly": {
      const example = examples[name];
      return example.ir && <Integrated name={name} ir={example.ir} example={example} />;
    }
    case "catalog":
      return examples.catalog.ir && <Catalog ir={examples.catalog.ir} />;
  }
}

function Review() {
  const { name, select, line, warning, close } = useReviewLocation<Name>(examples, "csv");
  const [reset, setReset] = useState(0);
  const example = examples[name];
  return (
    <main>
      <header>SCREEN SPEC　/　ローカル実験</header>
      <h1>専用DSLの動作確認</h1>
      <p>既存の3つの定義を個別に実行します。例を切り替えると初期状態に戻ります。</p>
      <nav aria-label="確認する例">
        {(Object.keys(labels) as Name[]).map((id) => (
          <button
            key={id}
            aria-pressed={id === name}
            onClick={() => {
              if (id !== name || warning) select(id);
            }}
          >
            {labels[id]}
            {examples[id].diagnostic && "（定義エラー）"}
          </button>
        ))}
      </nav>
      {warning && <p role="alert">{warning}</p>}
      <section key={name}>
        <div className="actions">
          <h2>{labels[name]}</h2>
          {example.ir && <button onClick={() => setReset((n) => n + 1)}>初期状態に戻す</button>}
        </div>
        <code>
          {name !== "catalog" && "docs/domain/composition-syntax.md 内の "}
          {example.path}
        </code>
        {example.diagnostic ? (
          <Reason
            name={name}
            line={example.diagnostic.line}
          >{`定義エラーで実行できません。 ${example.diagnostic.message}`}</Reason>
        ) : (
          <Run key={reset} name={name} />
        )}
        {line !== undefined && <SourceDialog key={line} example={example} line={line} close={close} />}
        <details>
          <summary>コンパイル元を確認</summary>
          <pre>{example.source}</pre>
        </details>
        {example.ir && (
          <details>
            <summary>コンパイル結果を確認</summary>
            <pre>{JSON.stringify(example.ir, null, 2)}</pre>
          </details>
        )}
      </section>
      <p>
        CSVと週別は統合DSLの項目行を開きます。行番号は抽出した画面内の位置です。商品一覧は単体IRと原文を照合します。
      </p>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  import.meta.env.MODE === "scale" ? <Scale /> : <Review />,
);
