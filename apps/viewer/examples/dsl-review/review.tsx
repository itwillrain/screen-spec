import { useState } from "react";
import { createRoot } from "react-dom/client";
import { createCompiledRuntime, type FlowIr, type ScreenIr } from "@screen-spec/core/runtime";
import "../../src/themes.css";
import "./review.css";

type Example<T> = { path: string; source: string; ir: T };
declare const __EXAMPLES__: {
  csv: Example<FlowIr>;
  weekly: Example<{ format: "array-v1" }>;
  catalog: Example<ScreenIr>;
};
const examples = __EXAMPLES__;
const labels = { csv: "CSV取り込み", weekly: "週別アサイン", catalog: examples.catalog.ir.title };
type Name = keyof typeof labels;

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

// Consecutive steps can return the same message with different runtime values.
function useStep(initial: string) {
  const [step, setStep] = useState({ message: initial });
  return [step.message, (message: string) => setStep({ message })] as const;
}

// One instance per example. Commands only run in user event handlers.
function Csv() {
  const [flow] = useState(() => createCompiledRuntime(examples.csv.ir));
  const [replace, setReplace] = useState(false);
  const [message, setMessage] = useStep("読込結果を選んでください。");
  function read(result: number | "failure" | "cancel") {
    const request = flow.input("read", { csv: "sample" });
    if (!request || !request.id) return setMessage("読込要求なし");
    const id = request.id;
    if (result === "cancel") {
      if (flow.cancel(id, "cancelRead") === false) return setMessage("取消を拒否");
      const late = flow.reply(id, "success", { candidate: "late", count: 2 });
      setMessage(late === false ? "取消後の遅延応答を拒否" : "遅延応答を受理");
      return;
    }
    const reply =
      result === "failure"
        ? flow.reply(id, "failure", { error: "invalid" })
        : flow.reply(id, "success", { candidate: "sample", count: result });
    setMessage(reply === false ? "応答を拒否" : result === "failure" ? "読込失敗" : "読込完了");
  }
  const count = flow.received("count");
  const available = flow.available("apply", { replace });
  return (
    <>
      <Facts
        values={{
          状態: flow.snapshot().state,
          受信した候補数: count === undefined ? "未観測" : String(count) + "件",
          反映操作: available ? "操作可能" : "操作不可",
        }}
      />
      <div className="actions">
        <button onClick={() => read(0)}>0件を受信</button>
        <button onClick={() => read(2)}>2件を受信</button>
        <button onClick={() => read("failure")}>読込失敗</button>
        <button onClick={() => read("cancel")}>取消後に成功応答</button>
      </div>
      <label>
        <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />{" "}
        入替（テスト引数）
      </label>
      <button
        disabled={!available}
        onClick={() => {
          const out = flow.input("apply", { replace });
          setMessage(
            out ? out.name + " " + JSON.stringify(out.args) : out === false ? "反映を拒否" : "要求なし",
          );
        }}
      >
        反映を試す
      </button>
      <p role="status">{message}</p>
      <p>入替の表示条件は統合待ちです。反映は要求の内容まで確認でき、外部への送信は行いません。</p>
    </>
  );
}

const key = ["a", "w1"] as const;
const percent = (value: unknown) => (value === undefined ? "空欄" : String(value) + "%");
function Weekly() {
  const [cells] = useState(() =>
    createCompiledRuntime(examples.weekly.ir, [
      { member: "b", week: "w1", standard: 70, inPeriod: true },
      { member: "a", week: "w1", standard: 80, inPeriod: false, override: 50 },
    ]),
  );
  const [version, refresh] = useState(0);
  const editable = cells.editable(key);
  const inside = cells.get(key, "inPeriod") === true;
  function edit(value: number | "") {
    cells.edit(key, value);
    refresh((v) => v + 1);
  }
  return (
    <>
      <p>対象 a / w1　標準 {percent(cells.get(key, "standard"))}</p>
      <Facts
        values={{
          表示値: percent(cells.get(key, "display")),
          下書き: percent(cells.get(key, "override")),
          実効値: percent(cells.get(key, "effective")),
          編集: editable ? "編集可能" : "編集不可",
          "別の行 b / w1": percent(cells.get(["b", "w1"], "effective")),
        }}
      />
      <div className="actions">
        <button
          onClick={() => {
            cells.setField(key, "inPeriod", !inside);
            refresh((v) => v + 1);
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
      <p role="status">
        操作回数 {version}　現在は{inside ? "期間内" : "期間外"}です。
      </p>
      <p>全行の反映と画面遷移の同時確定は統合待ちです。</p>
    </>
  );
}

function Catalog() {
  const [runtime] = useState(() =>
    createCompiledRuntime(examples.catalog.ir, {
      products: [
        { id: "a", quantity: 1, limit: 2 },
        { id: "b", quantity: 1, limit: 4 },
      ],
      selected: null,
    }),
  );
  const [result, setResult] = useStep("同じ数量を別の行にも試せます。");
  const snap = runtime.snapshot();
  const selected = snap.data.selected as { id: string } | null;
  return (
    <>
      <Facts values={{ 状態: snap.state, 選択した商品: selected?.id ?? "未選択" }} />
      {["a", "b"].map((id) => (
        <div className="actions" key={id}>
          <strong>
            商品 {id}　数量 {String(runtime.read("product.quantity", [id]))}
          </strong>
          <button
            onClick={() =>
              setResult(
                runtime.send("product.quantity", { key: [id], value: 3 }) === false
                  ? "商品 " + id + " の変更を拒否"
                  : "商品 " + id + " の数量を変更",
              )
            }
          >
            商品 {id} に3を入力
          </button>
          <button
            onClick={() =>
              setResult(
                runtime.send("product.add", { key: [id] }) === false
                  ? "操作を拒否"
                  : "商品 " + id + " を選択",
              )
            }
          >
            商品 {id} を選択
          </button>
        </div>
      ))}
      <p role="status">{result}</p>
      <p>範囲の判定は操作時にRuntimeが行います。事前の操作可否は取得できません。</p>
    </>
  );
}

function Review() {
  const [name, setName] = useState<Name>("csv");
  const [reset, setReset] = useState(0);
  const example = examples[name];
  return (
    <main>
      <header>SCREEN SPEC　/　ローカル実験</header>
      <h1>専用DSLの動作確認</h1>
      <p>既存の3つの定義を個別に実行します。例を切り替えると初期状態に戻ります。</p>
      <nav aria-label="確認する例">
        {(Object.keys(labels) as Name[]).map((id) => (
          <button key={id} aria-pressed={id === name} onClick={() => setName(id)}>
            {labels[id]}
          </button>
        ))}
      </nav>
      <section key={name}>
        <div className="actions">
          <h2>{labels[name]}</h2>
          <button onClick={() => setReset((n) => n + 1)}>初期状態に戻す</button>
        </div>
        <code>{example.path}</code>
        <div key={reset}>{name === "csv" ? <Csv /> : name === "weekly" ? <Weekly /> : <Catalog />}</div>
        <details>
          <summary>コンパイル元を確認</summary>
          <pre>{example.source}</pre>
        </details>
        <details>
          <summary>コンパイル結果を確認</summary>
          <pre>{JSON.stringify(example.ir, null, 2)}</pre>
        </details>
      </section>
      <p>
        現在の単体IRには拒否理由と宣言・利用位置の対応がありません。定義へのジャンプは統合後に確認します。
      </p>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Review />);
