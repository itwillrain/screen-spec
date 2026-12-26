import { useState, useEffect } from "react";
import { load, useScreen, type Project } from "./project";
import { recorder } from "./trace";
import {
  toViewerIr,
  createCompiledRuntime,
  type CompositionIr,
  type ScreenIr,
} from "@screen-spec/core/runtime";

import "./review.css";

import { Integrated } from "./integrated";
import { useScenario } from "./scenario";
import { SourceButton, SourceDialog, useReviewLocation } from "./navigation";
import type { Revision } from "./compare";
type Example<T> = Revision<T> &
  ({ ir: T; diagnostic?: never } | { ir: null; diagnostic: { message: string; line?: number } });
type Screen = ({ id: "csv" | "weekly" } & Example<CompositionIr>) | ({ id: "catalog" } & Example<ScreenIr>);
type Name = Screen["id"];
type Index = Omit<Project<Screen>, "items"> & { items: { id: Name; title: string; broken: boolean }[] };
const trialQuantity = 3;
function Reason({ example, line, children }: { example: Screen; line?: number; children: string }) {
  return (
    <aside>
      <strong>{children}</strong>
      {line === undefined ? (
        <p>対応する定義を特定できません。</p>
      ) : (
        <SourceButton name={example.id} example={example} line={line} />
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

function Catalog({ ir, example }: { ir: ScreenIr; example: Screen & { id: "catalog" } }) {
  const { session, perform, history, last } = useScenario(ir, example, (input) => {
    const viewer = toViewerIr(input);
    const initial = {
      products: [
        { id: "a", quantity: 1, limit: 2 },
        { id: "b", quantity: 1, limit: 4 },
      ],
      selected: null,
    };
    const trace = recorder(
      viewer,
      initial,
      ["a", "b"].map((id) => ({ id: "product.quantity", key: [id] })),
    );
    const runtime = createCompiledRuntime(viewer.program, structuredClone(initial));
    let rejected: string | undefined;
    return {
      viewer,
      trace,
      runtime,
      get rejected() {
        return rejected;
      },
      quantity(id: string) {
        const refused = runtime.send("product.quantity", { key: [id], value: trialQuantity }) === false;
        trace.record({ send: "product.quantity", key: [id], value: trialQuantity }, !refused);
        rejected = refused ? id : undefined;
        return refused ? "商品 " + id + " の変更を拒否" : "商品 " + id + " の数量を変更";
      },
      select(id: string) {
        rejected = undefined;
        const result = runtime.send("product.add", { key: [id] });
        trace.record({ send: "product.add", key: [id] }, result);
        return result === false ? "操作を拒否" : "商品 " + id + " を選択";
      },
      observe() {
        const snapshot = runtime.snapshot();
        return {
          状態: snapshot.state ?? "未定義",
          選択した商品: (snapshot.data!.selected as { id: string } | null)?.id ?? "未選択",
          "商品 a の数量": String(runtime.read("product.quantity", ["a"])),
          "商品 b の数量": String(runtime.read("product.quantity", ["b"])),
        };
      },
    };
  });
  const { runtime, rejected, viewer } = session;
  const quantityLine = viewer.items.find((item) => item.id === "product.quantity")?.line ?? undefined;
  const quantity = ir.views
    .find((item) => item.id === "product")
    ?.children.find((item) => item.id === "quantity");
  const [minimum, maximum] = quantity?.range ?? [];
  const knownRange =
    typeof minimum === "number" &&
    Array.isArray(maximum) &&
    maximum[0] === "get" &&
    maximum[1].join(".") === "product.limit";
  const snap = runtime.snapshot();
  const row = (snap.data!.products as { id: string; limit: number }[]).find((item) => item.id === rejected);
  const selected = snap.data!.selected as { id: string } | null;
  return (
    <>
      <Facts values={{ 状態: snap.state ?? "未定義", 選択した商品: selected?.id ?? "未選択" }} />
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
        <Reason example={example} line={quantityLine}>
          {knownRange
            ? `商品 ${row.id} の入力値は${trialQuantity}、定義範囲は${minimum}〜${row.limit}です。`
            : "数量の変更が拒否されました。"}
        </Reason>
      )}
      {history}
      <p>範囲の判定は操作時にRuntimeが行います。事前の操作可否は取得できません。</p>
    </>
  );
}

function Run({ example }: { example: Screen }) {
  if (!example.ir) return null;
  if (example.id === "catalog") return <Catalog ir={example.ir} example={example} />;
  return <Integrated name={example.id} ir={example.ir} example={example} />;
}

function Review({ project, folder }: { project: Index; folder: string }) {
  const { name, select, close, locate } = useReviewLocation<Name>(
    project.items.map((item) => item.id),
    "csv",
  );
  const { screen: example, failed, retry } = useScreen(project, folder, name);
  const { line, warning } = locate(example);
  const [reset, setReset] = useState(0);
  const current = project.items.find((item) => item.id === name)!;
  return (
    <main className="dsl-review">
      <header>SCREEN SPEC　/　ローカル実験</header>
      <h1>専用DSLの動作確認</h1>
      <p>既存の3つの定義を個別に実行します。例を切り替えると初期状態に戻ります。</p>
      <nav aria-label="確認する例">
        {project.items.map(({ id, title, broken }) => (
          <button
            key={id}
            aria-pressed={id === name}
            onClick={() => {
              if (id !== name || warning) select(id);
            }}
          >
            {title}
            {broken && "（定義エラー）"}
          </button>
        ))}
      </nav>
      {warning && <p role="alert">{warning}</p>}
      {failed ? (
        <p role="alert">
          画面を読み込めません。<button onClick={retry}>再試行</button>
        </p>
      ) : !example ? (
        <p role="status">読込中…</p>
      ) : (
        <section key={name}>
          <div className="actions">
            <h2>{current.title}</h2>
            {example.ir && <button onClick={() => setReset((n) => n + 1)}>初期状態に戻す</button>}
          </div>
          <code>
            {name !== "catalog" && "docs/domain/composition-syntax.md 内の "}
            {example.path}
          </code>
          {example.diagnostic ? (
            <Reason
              example={example}
              line={example.diagnostic.line}
            >{`定義エラーで実行できません。 ${example.diagnostic.message}`}</Reason>
          ) : (
            <Run key={reset} example={example} />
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
      )}
      <p>
        CSVと週別は統合DSLの項目行を開きます。行番号は抽出した画面内の位置です。商品一覧も共通IRの宣言行を開きます。
      </p>
    </main>
  );
}
// Mount on a dedicated route owning the fragment. The host supplies the trusted asset directory.
export function DslReview({ folder = "./" }: { folder?: string }) {
  return <Entry key={folder} folder={folder} />;
}
function Entry({ folder }: { folder: string }) {
  const [project, setProject] = useState<Index>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void load<Index>(folder + "first.json")
      .then((value) => {
        if (active) setProject(value);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [folder]);
  if (failed) return <p role="alert">画面索引を読み込めません。</p>;
  return project ? <Review project={project} folder={folder} /> : <p role="status">読込中…</p>;
}
