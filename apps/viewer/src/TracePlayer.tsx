import { reviewMemory, useReview } from "./review-memory";
import type { ScreenView } from "./screen-view";
import sample from "../../../examples/yabane/exchange.recovery.json";

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function steps(v: unknown) {
  if (!Array.isArray(v)) throw Error("trace と recovery の配列が必要です。");
  return v.map((s: unknown) => {
    if (
      !isRecord(s) ||
      typeof s.event !== "string" ||
      typeof s.kind !== "string" ||
      !["input", "outcome", "cancel"].includes(s.kind) ||
      typeof s.line !== "number" ||
      !Number.isSafeInteger(s.line) ||
      s.line < 1 ||
      !isRecord(s.values) ||
      Object.values(s.values).some(
        (v) => v !== null && typeof v !== "string" && typeof v !== "boolean" && !Number.isFinite(v),
      )
    )
      throw Error("操作の種類、定義行、入力値を確認してください。");
    return { event: s.event, kind: s.kind, line: s.line, values: s.values };
  });
}
function parseReport(value: unknown) {
  if (
    !isRecord(value) ||
    typeof value.status !== "string" ||
    typeof value.reason !== "string" ||
    !["verified", "counterexample", "reached", "unreachable", "inconclusive"].includes(value.status)
  )
    throw Error("screen-check の結果を指定してください。");
  const trace = steps(value.trace);
  return {
    status: value.status,
    reason: value.reason,
    split: trace.length,
    items: [...trace, ...steps(value.recovery)],
  };
}
const traces = reviewMemory<{
  report?: ReturnType<typeof parseReport>;
  source: string;
  index: number;
  error: string;
  open: boolean;
}>();
export function TracePlayer({ csv, screen, event }: { csv: boolean; screen: ScreenView; event: string }) {
  const [{ report, source, index, error, open }, update] = useReview(traces, screen, event, () => ({
    report: csv ? parseReport(sample) : undefined,
    source: "Yabane • exchange.screen",
    index: 0,
    error: "",
    open: false,
  }));
  const step = report?.items[index];
  return (
    <details className="verify-card" open={open} onToggle={(e) => update({ open: e.currentTarget.open })}>
      <summary>復帰経路・反例の再生（screen-check）</summary>
      <p>
        Rust の .screen モデルで記録した手順を表示します。上の操作検証
        とは別の記録です。ファイルは送信しません。
      </p>
      <label>
        CLI結果を開く（JSON）
        <input
          type="file"
          accept=".json"
          onChange={async (e) => {
            const file = e.currentTarget.files?.[0];
            if (!file) return;
            const input = e.currentTarget;
            update({ report: undefined, error: "", index: 0, source: "" });
            try {
              if (file.size > 1024 * 1024) throw Error("1 MB以内のJSONを選択してください。");
              const result = parseReport(JSON.parse(await file.text()));
              if (input.files?.[0] === file) {
                update({ source: file.name, report: result });
              }
            } catch (err) {
              if (input.files?.[0] === file)
                update({ error: err instanceof Error ? err.message : "ファイルを確認してください" });
            }
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {report && (
        <>
          <p>
            {source} · 記録された判定　{report.status} / {report.reason}
          </p>
          {step ? (
            <>
              <div className="verify-actions">
                <button disabled={index === 0} onClick={() => update({ index: index - 1 })}>
                  前の操作
                </button>
                <span>
                  {index + 1} / {report.items.length}
                </span>
                <button
                  disabled={index + 1 === report.items.length}
                  onClick={() => update({ index: index + 1 })}
                >
                  次の操作
                </button>
              </div>
              <div aria-live="polite">
                <h3>
                  {index < report.split ? "到達手順" : "復帰手順"}　{step.event}
                </h3>
                <p>
                  {step.kind} · 定義 {step.line} 行目
                </p>
                <details>
                  <summary>この手順の入力</summary>
                  <pre>{JSON.stringify(step.values, null, 2)}</pre>
                </details>
              </div>
            </>
          ) : (
            <p>記録された操作はありません。</p>
          )}
        </>
      )}
    </details>
  );
}
