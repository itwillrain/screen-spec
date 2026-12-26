// Interpreter for Machine::to_ir. Requests are returned as data, never performed here.
type Scalar = string | number | boolean | null;
type Kind = "text" | "count" | "bool";
type Rule = {
  name: string;
  kind: "input" | "outcome" | "cancel";
  from: string[];
  to: string;
  positive: string | null;
  writes: ([string, "copy", Kind] | [string, "set", Scalar])[];
  request: null | { name: string; policy: "notify" | "latest" | "reject"; args: [string, Kind | null][] };
};
export interface FlowIr {
  format: "flow-v1";
  initial: string;
  fields: [string, Scalar][];
  rules: Rule[];
}
type Payload = Readonly<Record<string, unknown>>;
type Request = { name: string; id: string | null; args: Record<string, Scalar> };
let nextSession = 0;
function read(fields: Payload, key: string, kind: Kind) {
  if (!Object.hasOwn(fields, key)) return undefined;
  const value = fields[key];
  switch (kind) {
    case "text":
      return typeof value === "string" ? value : undefined;
    case "bool":
      return typeof value === "boolean" ? value : undefined;
    case "count":
      return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff
        ? value
        : undefined;
  }
}
export function createFlowRuntime(ir: FlowIr) {
  const rules = new Map(ir.rules.map((rule) => [rule.name, rule]));
  const instance = ++nextSession;
  let state = ir.initial,
    fields = new Map(ir.fields),
    observed = new Set<string>(),
    issued = 0,
    pending: string | null = null;
  function positive(key: string) {
    const value = fields.get(key);
    return typeof value === "number" && value > 0;
  }
  function step(
    kind: Rule["kind"],
    name: string,
    id: string | null,
    payload: Payload,
    commit = true,
  ): Request | null | false {
    const rule = rules.get(name);
    if (!rule || rule.kind !== kind || !rule.from.includes(state)) return false;
    if (kind === "input") {
      if (pending !== null && rule.request?.policy !== "latest") return false;
    } else if (pending === null || id !== pending) return false;
    if (rule.positive !== null && !positive(rule.positive)) return false;
    const next = new Map(fields),
      received = new Set(observed);
    for (const [key, op, arg] of rule.writes) {
      if (op === "copy") {
        const value = read(payload, key, arg);
        if (value === undefined) return false;
        next.set(key, value);
        received.add(key);
      } else {
        next.set(key, arg);
        received.delete(key);
      }
    }
    let request: Request | null = null;
    if (rule.request) {
      const args = new Map<string, Scalar>();
      for (const [key, type] of rule.request.args) {
        const value = type === null ? next.get(key) : read(payload, key, type);
        if (value === undefined || value === null) return false;
        args.set(key, value);
      }
      request = {
        id: rule.request.policy === "notify" ? null : instance + "-" + (issued + 1),
        name: rule.request.name,
        args: Object.fromEntries(args),
      };
    }
    if (commit) {
      state = rule.to;
      fields = next;
      observed = received;
      pending = request?.id ?? null;
      if (pending !== null) issued++;
    }
    return request;
  }
  return {
    positive,
    snapshot: () => ({ state, data: Object.fromEntries(fields) }),
    received: (name: string) => (observed.has(name) ? fields.get(name) : undefined),
    available: (name: string, payload: Payload = {}) => step("input", name, null, payload, false) !== false,
    input: (name: string, payload: Payload = {}) => step("input", name, null, payload),
    reply: (id: string, name: string, payload: Payload = {}) => step("outcome", name, id, payload),
    cancel: (id: string, name: string) => step("cancel", name, id, {}),
  };
}

// Only checkboxes passed back to the same flow describe a choice about its
// result. Resolve the reset rules once, then apply them only on accepted inputs.
export function createBoundFlow(
  name: string,
  ir: FlowIr,
  views: readonly { binding: readonly string[] }[],
  defaults: ReadonlyMap<string, boolean>,
  setDraft: (key: string, value: boolean) => void,
) {
  const flow = createFlowRuntime(ir);
  const choices = views.flatMap(({ binding: b }) => {
    if (b[0] !== "checkbox" || b[1] !== name) return [];
    const [, , draft, count] = b;
    if (!views.some(({ binding: arg }) => arg[0] === "input" && arg[1] === name && arg[4] === draft))
      return [];
    const initial = defaults.get(draft);
    if (initial === undefined) throw new Error("Unknown component or binding");
    const resetBy = ir.rules
      .filter(
        (rule) =>
          rule.kind === "input" &&
          rule.writes.some(([key, op, value]) => key === count && op === "set" && value === 0),
      )
      .map((rule) => rule.name);
    return [{ draft, initial, resetBy }];
  });
  if (!choices.length) return flow;
  return {
    ...flow,
    input(event: string, payload: Payload = {}) {
      const result = flow.input(event, payload);
      if (result !== false)
        for (const choice of choices) {
          if (choice.resetBy.includes(event)) setDraft(choice.draft, choice.initial);
        }
      return result;
    },
  };
}
