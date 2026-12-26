import { agrees, confirm, outcome, type recorder, type Operation } from "./trace";
import { useState } from "react";
import type { Source } from "./navigation";
export type Values = Record<string, string>;
export type Session = { observe: () => Values; trace: ReturnType<typeof recorder> };
export type Observation = { before: Values; after: Values; result: string };
export type Step<T> = Observation & {
  label: string;
  operations: Operation[];
  execute: (session: T) => string;
};

export type Revision<I> = Source & {
  after:
    | { error: string }
    | (Source & { description: string } & (
          | { ir: I; diagnostic?: never }
          | { ir: null; diagnostic: { line?: number; message: string } }
        ));
};

type Change = { key: string; before: string; after: string };
type Point = { label: string; changes: Change[] };
type Report = { points: Point[]; error?: string };

export function differences(before: Values, after: Values) {
  return Object.keys({ ...before, ...after })
    .filter((key) => before[key] !== after[key])
    .map((key) => ({ key, before: before[key] ?? "未定義", after: after[key] ?? "未定義" }));
}

// Recreate both sides. Compare the initial observations and every operation,
// even when two diverging sequences later return to the same state.
function compare<T extends Session>(steps: Step<T>[], original: () => T, candidate: () => T): Report {
  const points: Point[] = [];
  let label = "初期状態";
  let side = "変更前";
  try {
    const left = original();
    label = "共通Runtimeでの再生";
    const baseline = left.trace.replay(steps);
    label = "初期状態";
    const initial = left.observe();
    if (steps.length && differences(initial, steps[0].before).length)
      return { points, error: "変更前の初期状態を再現できませんでした。" };
    side = "変更後";
    const right = candidate();
    label = "共通Runtimeでの再生";
    const changed = right.trace.replay(steps);
    label = "初期状態";
    const changes = differences(initial, right.observe());
    if (changes.length) points.push({ label, changes });
    for (const [i, step] of steps.entries()) {
      label = `${i + 1}手目 · ${step.label}`;
      side = "変更前";
      const result = step.execute(left);
      const before = left.observe();
      if (
        !confirm(baseline[i][0].before, step.before) ||
        !confirm(baseline[i].at(-1)!.after, before) ||
        !agrees(step, baseline[i]) ||
        result !== step.result ||
        differences(step.after, before).length
      ) {
        return { points, error: label + "で変更前の記録を再現できませんでした。" };
      }
      side = "変更後";
      const other = step.execute(right);
      const after = right.observe();
      if (!confirm(changed[i].at(-1)!.after, after))
        return { points, error: label + "で変更後の共通Runtimeと表示が一致しません。" };
      const delta = differences(before, after);
      const previous = outcome(baseline[i]),
        next = outcome(changed[i]);
      if (previous !== next) delta.push({ key: "受理・要求", before: previous, after: next });
      if (result !== other) delta.unshift({ key: "操作結果", before: result, after: other });
      if (delta.length) points.push({ label, changes: delta });
    }
    return { points };
  } catch {
    return {
      points,
      error:
        label === "共通Runtimeでの再生"
          ? `${side}の共通Runtimeで再生できません。操作や応答先の要求が有効か確認してください。`
          : `${label}で${side}の実行に失敗しました。3例の項目・操作に対応する定義か確認してください。`,
    };
  }
}

function SourceChange({ before, after }: { before: Source; after: Source }) {
  const a = before.source.split(/\r?\n/),
    b = after.source.split(/\r?\n/);
  let start = 0,
    tail = 0;
  while (start < a.length && a[start] === b[start]) start++;
  while (tail < Math.min(a.length, b.length) - start && a.at(-tail - 1) === b.at(-tail - 1)) tail++;
  return (
    <details>
      <summary>変更した原文を確認</summary>
      {start === a.length && start === b.length ? (
        <p>改行コードを除いて同じ原文です。</p>
      ) : (
        [a, b].map((lines, i) => (
          <div key={i}>
            <strong>
              {i === 0 ? "変更前" : "変更後"} · {start + 1}行目から
            </strong>
            <code>
              {lines
                .slice(start, lines.length - tail)
                .join("\n")
                .trimEnd() || "（該当行なし）"}
            </code>
          </div>
        ))
      )}
    </details>
  );
}

export function Comparison<I, T extends Session>({
  steps,
  revision,
  original,
  create,
}: {
  steps: Step<T>[];
  revision: Revision<I>;
  original: () => T;
  create: (ir: I) => T;
}) {
  const { after } = revision;
  const [report, setReport] = useState<Report>();
  const [index, setIndex] = useState(0);
  const point = report?.points[index];
  if ("error" in after) return <p>比較できません。{after.error}</p>;
  const { ir, diagnostic } = after;
  return (
    <div className="revision" role="region" aria-label="仕様変更の比較">
      <h3>仕様変更の比較</h3>
      <strong>{after.description}</strong>
      <p>
        変更前 {revision.revision} → 変更後 {after.revision}
      </p>
      <SourceChange before={revision} after={after} />
      {diagnostic ? (
        <p role="alert">
          変更後の定義エラー · {diagnostic.line && diagnostic.line + "行目 "}
          {diagnostic.message}。比較できません。
        </p>
      ) : (
        <button
          disabled={!steps.length}
          onClick={() => {
            setIndex(0);
            setReport(compare(steps, original, () => create(ir)));
          }}
        >
          変更前後で全手順を比較
        </button>
      )}
      {!steps.length && !diagnostic && <p>上の画面を操作すると、その手順を両方の定義で再生できます。</p>}
      {report && (
        <>
          <p aria-live="polite">
            {report.error ??
              (report.points.length
                ? `最初の差分は${report.points[0].label}。差分は計${report.points.length}か所です。`
                : `初期状態と全${steps.length}手の操作結果・表示値に差はありません。`)}
          </p>
          {report.points.length > 1 && (
            <div className="actions">
              <button disabled={index === 0} onClick={() => setIndex(index - 1)}>
                前の差分
              </button>
              <span>
                {index + 1} / {report.points.length}
              </span>
              <button disabled={index === report.points.length - 1} onClick={() => setIndex(index + 1)}>
                次の差分
              </button>
            </div>
          )}
          {point && (
            <div className="point" aria-live="polite">
              <strong>{point.label}</strong>
              {point.changes.map(({ key, before, after }) => (
                <div key={key} className="pair">
                  <strong>{key}</strong>
                  <span>変更前　{before}</span>
                  <span>変更後　{after}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
