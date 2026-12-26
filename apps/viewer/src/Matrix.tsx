import { createCompiledRuntime, toViewerIr, type ScreenIr } from "@screen-spec/core/runtime";
import { useState } from "react";

export function Matrix({ ir }: { ir: ScreenIr }) {
  const [runtime] = useState(() => {
    const session = createCompiledRuntime(toViewerIr(ir).program);
    if (!session.send("openButton")) throw new Error("Cannot open matrix");
    return session;
  });
  const [error, setError] = useState<string>();
  const [change, setChange] = useState<{ memberId: string; weekStart: string; rawValue: string }>();
  const cells = ir.views.filter((view) => view.kind === "number" || view.kind === "label");
  return (
    <section aria-label="週別の稼働率">
      <p>1セルを変更すると結果を確認できます。空欄で週指定を解除します。</p>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 15rem), 1fr))",
          gap: "1rem",
        }}
      >
        {cells.map((cell) => {
          const disabled = !runtime.available(cell.id);
          return (
            <form
              key={cell.id + String(disabled)}
              onSubmit={(event) => {
                event.preventDefault();
                if (disabled) return;
                const rawValue = String(new FormData(event.currentTarget).get("rate"));
                if (
                  !/^\d*$/.test(rawValue) ||
                  runtime.send(cell.id, { value: rawValue === "" ? null : Number(rawValue) }) === false
                ) {
                  setError(cell.id + " は空欄または0〜100の整数で入力してください。");
                  return;
                }
                const { memberId, weekStart } = runtime.snapshot().data!;
                setError(undefined);
                setChange({ memberId: String(memberId), weekStart: String(weekStart), rawValue });
              }}
            >
              <label>
                {cell.label}
                <input
                  name="rate"
                  inputMode="numeric"
                  size={4}
                  disabled={disabled}
                  defaultValue={String(runtime.read(cell.id) ?? "")}
                />
              </label>
              {cell.change && (
                <button type="submit" disabled={disabled}>
                  {cell.id} を変更
                </button>
              )}
            </form>
          );
        })}
      </div>
      {error && <p role="alert">{error}</p>}
      <p role="status">
        {runtime.snapshot().state}
        {change && " · " + change.memberId + " / " + change.weekStart + " / " + (change.rawValue || "空欄")}
      </p>
    </section>
  );
}
