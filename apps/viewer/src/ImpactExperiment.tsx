import { useState } from "react";
import type { SpecificationImpact } from "@screen-spec/core";
import { compareExample, original, reference, revised, variants, type Variant } from "./impact-example";
import "./impact-experiment.css";

type Observation = SpecificationImpact["tests"][number]["before"];
function outcome({ result }: Observation) {
  switch (result?.kind) {
    case "selected":
      return "操作可";
    case "denied":
      return "操作不可";
    default:
      return "未評価";
  }
}

function Findings({ variant }: { variant: Variant }) {
  const { changes, excluded } = compareExample(variant);
  return (
    <>
      <h2>共有定義を使う操作 · {changes.length}件</h2>
      {changes.map((change) => (
        <article key={change.screen} aria-label={change.screen + " / " + change.event}>
          <header>
            <b>
              {change.screen} / {change.event}
            </b>
            <span>{change.kind === "label" ? "表示名のみ" : "保存条件"}</span>
          </header>
          {!change.tests.length && <p>未評価（入力例なし）</p>}
          {change.tests.map((test) => (
            <div key={test.id}>
              <p>
                <code>
                  {test.before.input.state} / role={String(test.before.input.fields.role)}
                </code>
                {"　"}
                <strong>
                  {outcome(test.before)} → {outcome(test.after)}
                </strong>
              </p>
              <details>
                <summary>根拠と入力例</summary>
                <p>
                  関連テスト　<code>{test.id}</code>
                </p>
                <p>
                  両版の入力　<code>{JSON.stringify(test.before.input)}</code>
                </p>
                <p>
                  変更前　<code>{JSON.stringify(test.before.result)}</code>
                </p>
                <p>
                  変更後　<code>{JSON.stringify(test.after.result)}</code>
                </p>
              </details>
            </div>
          ))}
          <small>
            {change.components.join(", ")} → {change.field}
          </small>
        </article>
      ))}
      <p>
        対象外　<code>{excluded.join(", ")}</code> は共有定義を参照しません。
      </p>
      <p>
        未評価範囲　{variant === "missing" ? "すべての入力" : "上記の入力例以外"}
        、対象外の操作、API側の権限判定。
      </p>
    </>
  );
}

export default function ImpactExperiment() {
  const [params, setParams] = useState(() => new URLSearchParams(location.search));
  const selected = params.get("case");
  const variant = selected === "label" || selected === "missing" ? selected : "condition";
  const diff = params.get("mode") === "diff";
  const { key, version } = variants[variant];
  function update(name: string, value: string) {
    const next = new URLSearchParams(params);
    next.set(name, value);
    history.replaceState(history.state, "", "?" + next.toString());
    setParams(next);
  }
  return (
    <main className="impact">
      <header>
        <small>SCREEN SPEC　/　M34.6.6 実験</small>
        <a href="./">Viewerへ戻る</a>
      </header>
      <h1>保存操作の変更調査</h1>
      <p>サンプルの2版を比べて、どの画面で保存できるかを調べます。</p>
      <header>
        <select
          aria-label="比較ケース"
          value={variant}
          onChange={(e) => update("case", e.currentTarget.value)}
        >
          {Object.entries(variants).map(([id, v]) => (
            <option key={id} value={id}>
              {v.title}
            </option>
          ))}
        </select>
        <div>
          <button aria-pressed={diff} onClick={() => update("mode", "diff")}>
            PR差分のみ
          </button>
          <button aria-pressed={!diff} onClick={() => update("mode", "impact")}>
            影響を確認
          </button>
        </div>
      </header>
      <section aria-label="調査結果">
        <header>
          <code>{reference}</code>
          <small>save-v1 → {version}</small>
        </header>
        <code className="removed">
          − {key}: {original[key]}
        </code>
        <code className="added">
          + {key}: {revised(key)[key]}
        </code>
        {!diff && <Findings key={variant} variant={variant} />}
      </section>
    </main>
  );
}
