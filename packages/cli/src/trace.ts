import {
  createCompiledRuntime,
  replayScreen,
  toViewerIr,
  type ScreenIr,
  type CompositionIr,
  type FlowIr,
} from "@screen-spec/core/runtime";

type Data = Record<string, unknown>;
function record(value: unknown): Data {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object");
  return value as Data;
}
function keys(data: Data, allowed: string[]) {
  if (Object.keys(data).some((k) => !allowed.includes(k))) throw new Error("Unexpected trace property");
}

/** Replay explicit host events without I/O. Request references are one-based step numbers. */
export function trace(ir: ScreenIr | CompositionIr | FlowIr | { format: "array-v1" }, input: unknown) {
  if (!("format" in ir)) return replayScreen(toViewerIr(ir), input);
  if (ir.format === "composition-v1") {
    const request = record(input);
    if (!Object.hasOwn(request, "component")) return replayScreen(toViewerIr(ir), request);
    keys(request, ["component", "plan"]);
    const component =
      ir.flows.find(([name]) => name === request.component)?.[1] ??
      ir.arrays.find((a) => a.array === request.component);
    if (!component) throw new Error("Unknown trace component");
    return traceComponent(component, request.plan);
  }
  return traceComponent(ir, input);
}
function traceComponent(ir: FlowIr | { format: "array-v1" }, input: unknown) {
  if (ir.format === "array-v1") return traceArray(ir, record(input));
  if (ir.format !== "flow-v1") throw new Error("trace requires flow-v1 or array-v1");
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

// Keys select the observed row. Application commits all drafts together.
function traceArray(ir: { format: "array-v1" }, plan: Data) {
  keys(plan, ["initial", "observe", "steps"]);
  const { initial, observe, steps } = plan;
  if (!Array.isArray(initial) || !Array.isArray(observe) || !Array.isArray(steps) || !steps.length)
    throw new Error("Expected initial rows, observed fields and a nonempty step list");
  const rt = createCompiledRuntime(ir, initial.map(record));
  const names = observe.map((name: unknown) => {
    if (typeof name !== "string") throw new Error("Expected a field name");
    return name;
  });
  return steps.map((raw: unknown, i) => {
    const step = record(raw);
    const k = step.key;
    if (!Array.isArray(k) || k.length !== 2 || !k.every((x) => typeof x === "string"))
      throw new Error("Invalid key at step " + (i + 1));
    const key: [string, string] = [k[0], k[1]];
    let accepted = true;
    if (Object.hasOwn(step, "edit")) {
      keys(step, ["key", "edit"]);
      if (step.edit !== "" && typeof step.edit !== "number")
        throw new Error("Expected a number or empty edit");
      accepted = rt.edit(key, step.edit);
    } else if (Object.hasOwn(step, "set")) {
      keys(step, ["key", "set", "value"]);
      if (typeof step.set !== "string" || (typeof step.value !== "boolean" && typeof step.value !== "number"))
        throw new Error("Expected an input field and value");
      rt.setField(key, step.set, step.value);
    } else if (Object.hasOwn(step, "apply")) {
      keys(step, ["key", "apply"]);
      if (typeof step.apply !== "boolean") throw new Error("Expected an application result");
      rt.apply(step.apply);
    } else keys(step, ["key"]);
    return {
      step: i + 1,
      accepted,
      editable: rt.editable(key),
      applied: rt.applied(key) ?? null,
      values: Object.fromEntries(names.map((name) => [name, rt.get(key, name)])),
    };
  });
}
