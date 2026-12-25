import { createCompiledRuntime, type FlowIr } from "@screen-spec/core/runtime";

type Data = Record<string, unknown>;
function record(value: unknown): Data {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object");
  return value as Data;
}
function keys(data: Data, allowed: string[]) {
  if (Object.keys(data).some((k) => !allowed.includes(k))) throw new Error("Unexpected trace property");
}

/** Replay explicit host events without I/O. Request references are one-based step numbers. */
export function trace(ir: FlowIr, input: unknown) {
  if (ir.format !== "flow-v1") throw new Error("trace requires flow-v1");
  const rt = createCompiledRuntime(ir);
  const plan = record(input);
  keys(plan, ["steps", "observe", "probe"]);
  const { steps, observe = [], probe = {} } = plan;
  if (!Array.isArray(steps) || !Array.isArray(observe)) throw new Error("Expected steps and observe arrays");
  const fields = new Set(ir.fields.map(([key]) => key));
  const names = observe.map((name: unknown) => {
    if (typeof name !== "string" || !fields.has(name)) throw new Error("Unknown observed field");
    return name;
  });
  const probes = Object.entries(record(probe)).map(([name, data]) => {
    if (!ir.rules.some((r) => r.kind === "input" && r.name === name)) throw new Error("Unknown probe");
    return [name, record(data)] as const;
  });
  const requests = new Map<number, string>();
  return steps.map((raw: unknown, i) => {
    const row = record(raw);
    const kinds = (["input", "reply", "cancel"] as const).filter((k) => Object.hasOwn(row, k));
    const kind = kinds[0];
    const name = row[kind];
    if (
      kinds.length !== 1 ||
      typeof name !== "string" ||
      !ir.rules.some((r) => r.name === name && r.kind === (kind === "reply" ? "outcome" : kind))
    )
      throw new Error("Invalid event at step " + (i + 1));
    keys(
      row,
      kind === "input" ? ["input", "data"] : kind === "reply" ? ["reply", "to", "data"] : ["cancel", "to"],
    );
    const data = record(row.data === undefined ? {} : row.data);
    let outcome;
    if (kind === "input") outcome = rt.input(name, data);
    else {
      const id = typeof row.to === "number" ? requests.get(row.to) : undefined;
      if (!id) throw new Error("Invalid request reference at step " + (i + 1));
      outcome = kind === "reply" ? rt.reply(id, name, data) : rt.cancel(id, name);
    }
    if (outcome && outcome.id) requests.set(i + 1, outcome.id);
    return {
      step: i + 1,
      accepted: outcome !== false,
      state: rt.snapshot().state,
      request: outcome ? outcome.name : null,
      received: Object.fromEntries(names.map((key) => [key, rt.received(key)])),
      available: Object.fromEntries(probes.map(([key, payload]) => [key, rt.available(key, payload)])),
    };
  });
}
