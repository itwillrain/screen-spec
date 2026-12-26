import type { Slot } from "./review-state";
import { useState, useLayoutEffect } from "react";
import { verifyOperationUnavailable, type InvariantVerification } from "@screen-spec/core";
import type { ViewerIr, ViewerItem } from "@screen-spec/core/runtime";
import { SourceButton, type Source } from "./navigation";

const fields = { candidateTaskCount: [0, 1], replace: [false, true] };
const trials = [
  { title: "読込失敗・4通り", domain: { state: "failed", fields } },
  { title: "候補確認・4通り", domain: { state: "preview", fields } },
  { title: "件数未取得", domain: { state: "preview", fields: { replace: [false] } } },
  { title: "候補確認・1件で打ち切り", domain: { state: "preview", fields, maxInputs: 1 } },
];
type Check = { open: boolean; index: number; report?: InvariantVerification; error?: string };
export type CheckMemory = { check: Slot<Check> };

export function CsvCheck({
  viewer,
  button,
  example,
  memory,
}: {
  viewer: ViewerIr;
  button: ViewerItem;
  example: Source;
  memory?: CheckMemory;
}) {
  const [check, setCheck] = useState<Check>(() => memory?.check.read() ?? { open: false, index: 0 });
  useLayoutEffect(() => {
    memory?.check.write(check);
  }, [memory, check]);
  const { report, index } = check;
  const trial = trials[index];
  const binding = button.binding;
  if (!binding || binding[0] !== "input") return null;
  const event = binding[2];
  function run() {
    try {
      setCheck({ open: true, index, report: verifyOperationUnavailable(viewer, event, trial.domain) });
    } catch (e) {
      setCheck({ open: true, index, error: e instanceof Error ? e.message : String(e) });
    }
  }
  const evidence = report?.counterexample ?? report?.inconclusiveExample;
  return (
    <details
      open={check.open}
      onToggle={(e) => {
        const open = e.currentTarget.open;
        setCheck((prev) => (prev.open === open ? prev : { ...prev, open }));
      }}
    >
      <summary>反映条件を検証</summary>
      {check.open && (
        <section aria-label="反映条件の検証">
          <h3>「{button.label}」を実行できる入力はありますか？</h3>
          <p>現在の操作には影響しません。指定した観測値の組み合わせだけを検査します。</p>
          <div className="actions">
            <label>
              観測条件
              <select
                value={index}
                onChange={(e) => setCheck({ open: true, index: Number(e.currentTarget.value) })}
              >
                {trials.map(({ title }, i) => (
                  <option value={i} key={title}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
            <button onClick={run}>条件を検証</button>
          </div>
          <code>{JSON.stringify(trial.domain)}</code>
          {check.error && <p role="alert">定義・検証条件を確認してください。{check.error}</p>}
          {report && (
            <div aria-live="polite">
              <strong>
                {!report.exhaustive
                  ? "打ち切り（未検査あり）"
                  : report.status === "verified"
                    ? "全件操作不可"
                    : report.status === "counterexample"
                      ? "操作可能な入力あり"
                      : "判定不能"}
              </strong>
              <p>
                検査済み {report.evaluatedInputs} / {report.totalInputs} 件　操作不可 {report.counts.denied}
                　操作可能 {report.counts.allowed}　判定不能 {report.counts.inconclusive}
              </p>
              {evidence && (
                <p>
                  {report.counterexample ? "操作可能な例" : "判定できない例"}　
                  <code>{JSON.stringify(evidence.input.fields)}</code>
                </p>
              )}
              {report.inconclusiveExample && (
                <p>
                  判定理由　
                  {report.inconclusiveExample.result.reason === "missing-input"
                    ? "観測値が不足"
                    : report.inconclusiveExample.result.reason}
                  　{report.inconclusiveExample.result.reference}
                </p>
              )}
            </div>
          )}
          <SourceButton
            name="csv"
            example={example}
            line={button.line ?? undefined}
            label="検証対象の定義へ"
          />
        </section>
      )}
    </details>
  );
}
