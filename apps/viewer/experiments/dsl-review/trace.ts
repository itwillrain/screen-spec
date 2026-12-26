import { replayScreen, type ViewerIr } from "@screen-spec/core/runtime";

type Event = Record<string, unknown>;
export type Operation = { event: Event; accepted: boolean; requests: string[] };
type Batch = { operations: Operation[] };

// References in a plan are 1-based event positions, never live request IDs.
export function recorder(viewer: ViewerIr, initial: Event, observe: (string | Event)[]) {
  const operations: Operation[] = [];
  function record(event: Event, result: unknown) {
    const requests = typeof result === "object" && result && "name" in result ? [String(result.name)] : [];
    operations.push({ event, accepted: result !== false, requests });
    return operations.length;
  }
  function replay(steps: Batch[]) {
    const events = steps.flatMap((step) => step.operations.map((op) => op.event));
    const trace = replayScreen(viewer, { initial, observe, steps: events });
    let offset = 0;
    return steps.map(({ operations: batch }) => {
      const rows = trace.steps.slice(offset, offset + batch.length);
      offset += batch.length;
      return rows;
    });
  }
  return { record, operations, replay };
}

type Rows = ReturnType<ReturnType<typeof recorder>["replay"]>[number];
export function agrees(step: Batch, rows: Rows) {
  return (
    rows.length === step.operations.length &&
    rows.every(({ accepted, requests }, i) => {
      const op = step.operations[i];
      return op.accepted === accepted && JSON.stringify(op.requests) === JSON.stringify(requests);
    })
  );
}

export function outcome(rows: Rows) {
  return rows.map((row) => [row.accepted ? "受理" : "拒否", ...row.requests].join(" ")).join(" → ");
}

// Public observations drive replay. The local fixture additionally checks values
// deliberately absent from screen-trace-v1 (selected object, notification arguments).
export type Capture = Rows[number]["after"];
export function confirm(capture: Capture, facts: Record<string, string>) {
  const state = capture.state ?? capture.flows.importCsv;
  if (state !== facts.状態) return false;
  const percent = (value: unknown) => (value == null ? "空欄" : String(value) + "%");
  const action = (enabled: boolean) => (enabled ? "操作可能" : "操作不可");
  return capture.items.every((item, i) => {
    const { id, visible, available, value } = item;
    switch (id) {
      case "applyButton":
        return facts.反映操作 === (visible ? action(available) : "非表示");
      case "candidateTaskCount":
        return facts.受信した候補数 === (value === null ? "未観測" : value + "件");
      case "replace":
        return (
          facts.入替欄 === (visible ? "表示" : "非表示") &&
          (!visible || facts.入替 === (value ? "あり" : "なし"))
        );
      case "product.quantity":
        return facts["商品 " + (i === 0 ? "a" : "b") + " の数量"] === String(value);
      case "weeklyRate": {
        if (!("fields" in item)) return false;
        const prefix = i === 1 ? "" : "b / w1 ";
        return (
          facts[prefix + "表示値"] === (visible ? percent(value) : "非表示") &&
          facts[prefix + "下書き"] === percent(item.draft) &&
          facts[prefix + "実効値"] === percent(item.fields.effective) &&
          facts[prefix + "反映済み"] === percent(item.applied) &&
          facts[prefix + "編集"] === action(available) &&
          facts[prefix + "期間"] === (item.fields.inPeriod ? "期間内" : "期間外")
        );
      }
      default:
        return false;
    }
  });
}
