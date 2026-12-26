import { useState } from "react";
import { createRoot } from "react-dom/client";
import { createCompiledRuntime, type FlowIr, type ScreenIr } from "@screen-spec/core/runtime";
import "../../src/themes.css";
import "./review.css";

import { useScenario } from "./scenario";
import { SourceButton, SourceDialog, useReviewLocation } from "./navigation";
import type { Revision } from "./compare";
type Example<T> = Revision<T> &
  ({ ir: T; diagnostic?: never } | { ir: null; diagnostic: { message: string; line?: number } });
type WeeklyIr = { format: "array-v1"; editable: string };
declare const __EXAMPLES__: {
  csv: Example<FlowIr>;
  weekly: Example<WeeklyIr>;
  catalog: Example<ScreenIr>;
};
const examples = __EXAMPLES__;
const labels = {
  csv: "CSV取り込み",
  weekly: "週別アサイン",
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

const apply = examples.csv.ir?.rules.find((rule) => rule.kind === "input" && rule.name === "apply");
const applyLine =
  apply && uniqueLine(examples.csv.source, `input apply from ${apply.from.join(" ")} -> ${apply.to}`);
const guardLine = apply?.positive && uniqueLine(examples.csv.source, `when ${apply.positive} > 0`);
const editableLine =
  examples.weekly.ir?.editable === "inPeriod"
    ? uniqueLine(examples.weekly.source, "editable inPeriod")
    : undefined;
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

function ApplyReason({ state, count }: { state: string; count: unknown }) {
  if (apply && !apply.from.includes(state)) {
    return (
      <Reason
        name="csv"
        line={applyLine}
      >{`現在は ${state} です。反映できる状態は ${apply.from.join("、")} です。`}</Reason>
    );
  }
  if (apply?.positive === "count" && count === 0) {
    return (
      <Reason name="csv" line={applyLine && guardLine && guardLine > applyLine ? guardLine : undefined}>
        候補が0件です。反映には1件以上必要です。
      </Reason>
    );
  }
  return <p>反映できない理由を特定できません。</p>;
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

function csvSession(ir: FlowIr) {
  const flow = createCompiledRuntime(ir);
  let replace = false;
  function observe() {
    const count = flow.received("count");
    return {
      状態: flow.snapshot().state,
      受信した候補数: count === undefined ? "未観測" : String(count) + "件",
      反映操作: flow.available("apply", { replace }) ? "操作可能" : "操作不可",
      入替: replace ? "あり" : "なし",
    };
  }
  function read(result: number | "failure" | "cancel") {
    const request = flow.input("read", { csv: "sample" });
    if (!request || !request.id) return "読込要求なし";
    const id = request.id;
    if (result === "cancel") {
      if (flow.cancel(id, "cancelRead") === false) return "取消を拒否";
      const late = flow.reply(id, "success", { candidate: "late", count: 2 });
      return late === false ? "取消後の遅延応答を拒否" : "遅延応答を受理";
    }
    const reply =
      result === "failure"
        ? flow.reply(id, "failure", { error: "invalid" })
        : flow.reply(id, "success", { candidate: "sample", count: result });
    return reply === false ? "応答を拒否" : result === "failure" ? "読込失敗" : "読込完了";
  }
  return {
    flow,
    observe,
    read,
    get replace() {
      return replace;
    },
    change(value: boolean) {
      replace = value;
      return value ? "入替を選択" : "入替を解除";
    },
    apply() {
      const out = flow.input("apply", { replace });
      return out ? out.name + " " + JSON.stringify(out.args) : out === false ? "反映を拒否" : "要求なし";
    },
  };
}

function Csv({ ir }: { ir: FlowIr }) {
  const { session, perform, last, history } = useScenario(ir, examples.csv, csvSession);
  const { flow, replace } = session;
  const count = flow.received("count");
  const available = flow.available("apply", { replace });
  return (
    <>
      <Facts values={session.observe()} />
      <div className="actions">
        <button onClick={() => perform("0件を受信", (s) => s.read(0))}>0件を受信</button>
        <button onClick={() => perform("2件を受信", (s) => s.read(2))}>2件を受信</button>
        <button onClick={() => perform("読込失敗", (s) => s.read("failure"))}>読込失敗</button>
        <button onClick={() => perform("取消後に成功応答", (s) => s.read("cancel"))}>取消後に成功応答</button>
      </div>
      <label>
        <input
          type="checkbox"
          checked={replace}
          onChange={(e) => {
            const checked = e.target.checked;
            perform(checked ? "入替を選択" : "入替を解除", (s) => s.change(checked));
          }}
        />{" "}
        入替（テスト引数）
      </label>
      <button disabled={!available} onClick={() => perform("反映を試す", (s) => s.apply())}>
        反映を試す
      </button>
      {!available && <ApplyReason state={flow.snapshot().state} count={count} />}
      <p role="status">{last ?? "読込結果を選んでください。"}</p>
      {history}
      <p>入替の表示条件は統合待ちです。反映は要求の内容まで確認でき、外部への送信は行いません。</p>
    </>
  );
}

const key = ["a", "w1"] as const;
const percent = (value: unknown) => (value === undefined ? "空欄" : String(value) + "%");
function Weekly({ ir }: { ir: WeeklyIr }) {
  const { session, perform, history, count } = useScenario(ir, examples.weekly, (input) => {
    const cells = createCompiledRuntime(input, [
      { member: "b", week: "w1", standard: 70, inPeriod: true },
      { member: "a", week: "w1", standard: 80, inPeriod: false, override: 50 },
    ]);
    return {
      cells,
      observe: () => ({
        期間: cells.get(key, "inPeriod") === true ? "期間内" : "期間外",
        表示値: percent(cells.get(key, "display")),
        下書き: percent(cells.get(key, "override")),
        実効値: percent(cells.get(key, "effective")),
        編集: cells.editable(key) ? "編集可能" : "編集不可",
        "別の行 b / w1": percent(cells.get(["b", "w1"], "effective")),
      }),
    };
  });
  const { cells } = session;
  const editable = cells.editable(key);
  const inside = cells.get(key, "inPeriod") === true;
  function edit(value: number | "") {
    perform(value === "" ? "空欄に戻す" : value + "を入力", (s) =>
      s.cells.edit(key, value) ? "下書きの編集を受理" : "編集を拒否",
    );
  }
  return (
    <>
      <p>対象 a / w1　標準 {percent(cells.get(key, "standard"))}</p>
      <Facts values={session.observe()} />
      <div className="actions">
        <button
          onClick={() => {
            perform(inside ? "期間外にする" : "期間内に戻す", (s) => {
              s.cells.setField(key, "inPeriod", !inside);
              return "対象 a / w1 の期間を変更";
            });
          }}
        >
          {inside ? "期間外にする" : "期間内に戻す"}
        </button>
        <button disabled={!editable} onClick={() => edit(0)}>
          0を入力
        </button>
        <button disabled={!editable} onClick={() => edit(50)}>
          50を入力
        </button>
        <button disabled={!editable} onClick={() => edit("")}>
          空欄に戻す
        </button>
      </div>
      {!editable &&
        (examples.weekly.ir?.editable === "inPeriod" && cells.get(key, "inPeriod") === false ? (
          <Reason name="weekly" line={editableLine}>
            期間外のため編集できません（inPeriod = false）。
          </Reason>
        ) : (
          <p>編集できない理由を特定できません。</p>
        ))}
      <p role="status">
        操作回数 {count}　現在は{inside ? "期間内" : "期間外"}です。
      </p>
      {history}
      <p>全行の反映と画面遷移の同時確定は統合待ちです。</p>
    </>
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
      return examples.csv.ir && <Csv ir={examples.csv.ir} />;
    case "weekly":
      return examples.weekly.ir && <Weekly ir={examples.weekly.ir} />;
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
        <code>{example.path}</code>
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
        操作の可否はRuntimeで確認しています。理由と定義行は、この3例の観測値とコンパイル結果を原文と照合したものです。
      </p>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Review />);
