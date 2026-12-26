import { agrees, confirm, outcome } from "./trace";
import { Comparison, differences, type Revision, type Observation, type Session, type Step } from "./compare";
import { useState } from "react";

function measure<T extends Session>(session: T, execute: Step<T>["execute"]): Observation {
  const before = session.observe();
  const result = execute(session);
  return { before, result, after: session.observe() };
}

// Commands take the target explicitly. Replay must never act on the live instance.
export function useScenario<I, T extends Session>(ir: I, revision: Revision<I>, factory: (input: I) => T) {
  const create = () => factory(ir);
  const [session] = useState(create);
  const [steps, setSteps] = useState<Step<T>[]>([]);
  function perform(label: string, execute: Step<T>["execute"]) {
    const start = session.trace.operations.length;
    const step = {
      label,
      execute,
      ...measure(session, execute),
      operations: session.trace.operations.slice(start),
    };
    setSteps((previous) => [...previous, step]);
  }
  return {
    session,
    perform,
    last: steps.at(-1)?.result,
    count: steps.length,
    history: (
      <>
        <Timeline create={create} steps={steps} />
        <Comparison key={steps.length} revision={revision} original={create} create={factory} steps={steps} />
      </>
    ),
  };
}

function Difference({ before, after }: Pick<Observation, "before" | "after">) {
  const keys = differences(before, after);
  if (!keys.length) return <p>表示値の変化なし</p>;
  return (
    <ul className="changes">
      {keys.map(({ key }) => (
        <li key={key}>
          <strong>{key}</strong>{" "}
          <span>
            {before[key]} → {after[key]}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Timeline<T extends Session>({ create, steps }: { create: () => T; steps: Step<T>[] }) {
  const [review, setReview] = useState<{
    length: number;
    index: number;
    message?: string;
    actual?: Observation;
  }>();
  const current = review?.length === steps.length ? review : undefined;
  const index = current?.index ?? steps.length - 1;
  const selected = steps[index];
  // Keep the visible list bounded while retaining every command for replay.
  const start = Math.max(0, Math.min(index - 3, steps.length - 7));
  function select(i: number) {
    setReview({ length: steps.length, index: i });
  }
  function replay(end: number) {
    const session = create();
    let batches;
    try {
      batches = session.trace.replay(steps.slice(0, end + 1));
    } catch {
      setReview({
        length: steps.length,
        index: end,
        message: "共通Runtimeで再生できませんでした。入力と定義を確認してください。",
      });
      return;
    }
    for (let i = 0; i <= end; i++) {
      const saved = steps[i];
      let actual: Observation;
      try {
        actual = measure(session, saved.execute);
      } catch {
        setReview({
          length: steps.length,
          index: i,
          message: `${i + 1}手目で実行エラーが発生したため停止しました。`,
        });
        return;
      }
      if (
        !agrees(saved, batches[i]) ||
        !confirm(batches[i][0].before, saved.before) ||
        !confirm(batches[i].at(-1)!.after, saved.after) ||
        actual.result !== saved.result ||
        differences(saved.before, actual.before).length ||
        differences(saved.after, actual.after).length
      ) {
        setReview({
          length: steps.length,
          index: i,
          actual,
          message: `${i + 1}手目で記録と異なるため停止しました。`,
        });
        return;
      }
    }
    setReview({
      length: steps.length,
      index: end,
      message: `${end + 1}手を再生し、すべての結果と表示値が一致しました。最終手の受理・要求 · ${outcome(batches[end])}`,
    });
  }
  return (
    <section className="timeline" aria-label="操作履歴">
      <h3>操作履歴 · {steps.length}手</h3>
      {!selected ? (
        <p>操作すると、ここに結果と表示値の差分が残ります。</p>
      ) : (
        <>
          <ol aria-label="記録した操作" start={start + 1}>
            {steps.slice(start, start + 7).map((step, offset) => {
              const i = start + offset;
              return (
                <li key={i}>
                  <button aria-pressed={i === index} onClick={() => select(i)}>
                    {i + 1}. {step.label}
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="comparison">
            <strong>
              {index + 1}手目 · {selected.label}
            </strong>
            <p>{selected.result}</p>
            <Difference before={selected.before} after={selected.after} />
          </div>
          <div className="actions">
            {steps.length > 7 && (
              <button disabled={index === 0} onClick={() => select(0)}>
                最初の手順
              </button>
            )}
            <button disabled={index === 0} onClick={() => select(index - 1)}>
              前の手順
            </button>
            <button disabled={index === steps.length - 1} onClick={() => select(index + 1)}>
              次の手順
            </button>
            {steps.length > 7 && (
              <button disabled={index === steps.length - 1} onClick={() => select(steps.length - 1)}>
                最後の手順
              </button>
            )}
            <button onClick={() => replay(index)}>ここまで再生</button>
            <button onClick={() => replay(steps.length - 1)}>全手順を再生</button>
          </div>
          <p aria-live="polite">
            {current?.message ?? "初期状態から再生して記録と照合します。操作中の画面は変わりません。"}
          </p>
          {current?.actual && (
            <div role="alert">
              <strong>再生時の結果 · {current.actual.result}</strong>
              <Difference before={current.actual.before} after={current.actual.after} />
            </div>
          )}
        </>
      )}
    </section>
  );
}
