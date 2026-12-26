import { bindArray } from "./array-runtime.js";
import { createFlowRuntime, type FlowIr } from "./flow-runtime.js";

type Binding =
  | ["label", string, string]
  | ["checkbox", string, string, string]
  | ["input", string, string, string, string]
  | ["number", string, string, string]
  | ["apply", string];
type Action = { name: string; from: string; array: string; to: string };
type Key = readonly [string, string];
type Data = Record<string, unknown>;
export interface CompositionIr {
  format: "composition-v1";
  name: string;
  title: string;
  states: string[];
  drafts: [string, boolean][];
  flows: [string, FlowIr][];
  arrays: {
    format: "array-v1";
    array: string;
    keys: [string, string];
    fields: [string, "boolean" | "percent" | "draft"][];
    editable: string;
    rules: (
      | [string, "alias", string]
      | [string, "fallback", string, string]
      | [string, "select", string, string, string]
    )[];
  }[];
  views: {
    id: string;
    label: string;
    group: string | null;
    when: string | null;
    line: number;
    binding: Binding;
  }[];
  actions: Action[];
}
function lookup<T>(map: Map<string, T>, id: string): T {
  const item = map.get(id);
  if (item === undefined) throw new Error("Unknown component or binding");
  return item;
}
let instance = 0;
export function createCompositionRuntime(ir: CompositionIr, initial: Data = {}) {
  const drafts = new Map(ir.drafts);
  const flows = new Map(ir.flows.map(([name, flow]) => [name, createFlowRuntime(flow)]));
  const arrays = new Map(
    ir.arrays.map((array) => {
      const rows = initial[array.array];
      if (!Object.hasOwn(initial, array.array) || !Array.isArray(rows))
        throw new Error("Missing array input");
      return [array.array, bindArray(array, rows)];
    }),
  );
  for (const [name, value] of Object.entries(initial)) {
    if (arrays.has(name)) continue;
    if (!drafts.has(name) || typeof value !== "boolean") throw new Error("Invalid screen input");
    drafts.set(name, value);
  }
  const views = new Map(ir.views.map((view) => [view.id, view]));
  const actions = new Map(ir.actions.map((action) => [action.name, action]));
  let state: string | null = ir.states[0] ?? null;
  const session = ++instance;
  let sequence = 0;
  const token = () => `screen-${session}-${++sequence}`;
  // Only the latest preview for an unchanged array can authorize an apply.
  const pending = new Map<string, string>();
  const ready = new Set<string>();
  let applying: { action: Action; id: string } | undefined;
  function invalidate(array: string) {
    pending.delete(array);
    ready.delete(array);
    if (applying?.action.array === array) applying = undefined;
  }
  function visible(id: string) {
    const { when, binding: b } = lookup(views, id);
    return (when === null || when === state) && (b[0] !== "checkbox" || lookup(flows, b[1]).positive(b[3]));
  }
  function read(id: string, key?: Key) {
    const { binding: b, label } = lookup(views, id);
    switch (b[0]) {
      case "label":
        return lookup(flows, b[1]).received(b[2]);
      case "checkbox":
        return drafts.get(b[2]);
      case "number":
        return key && lookup(arrays, b[1]).get(key, b[3]);
      default:
        return label;
    }
  }
  function available(id: string, key?: Key) {
    if (!visible(id)) return false;
    const b = lookup(views, id).binding;
    switch (b[0]) {
      case "input":
        return lookup(flows, b[1]).available(b[2], { [b[3]]: drafts.get(b[4]) });
      case "apply": {
        const action = lookup(actions, b[1]);
        return !applying && action.from === state && ready.has(action.array);
      }
      case "checkbox":
        return true;
      case "number":
        return !!key && lookup(arrays, b[1]).editable(key);
      case "label":
        return false;
    }
  }
  function send(id: string, { key, value }: { key?: Key; value?: unknown } = {}) {
    if (!available(id, key)) return false;
    const b = lookup(views, id).binding;
    switch (b[0]) {
      case "checkbox":
        if (typeof value !== "boolean") return false;
        drafts.set(b[2], value);
        return true;
      case "number":
        if (!key || (typeof value !== "number" && value !== "")) return false;
        if (!lookup(arrays, b[1]).edit(key, value)) return false;
        invalidate(b[1]);
        return true;
      case "input":
        return lookup(flows, b[1]).input(b[2], { [b[3]]: drafts.get(b[4]) });
      case "apply":
        applying = { action: lookup(actions, b[1]), id: token() };
        return { id: applying.id, name: b[1] };
      case "label":
        return false;
    }
  }
  return {
    read,
    visible,
    available,
    send,
    snapshot: () => ({
      state,
      drafts: Object.fromEntries(drafts),
      flows: Object.fromEntries([...flows].map(([name, flow]) => [name, flow.snapshot()])),
    }),
    input: (flow: string, name: string, payload: Data = {}) => lookup(flows, flow).input(name, payload),
    reply: (flow: string, id: string, name: string, payload: Data = {}) =>
      lookup(flows, flow).reply(id, name, payload),
    cancel: (flow: string, id: string, name: string) => lookup(flows, flow).cancel(id, name),
    get: (array: string, key: Key, name: string) => lookup(arrays, array).get(key, name),
    applied: (array: string, key: Key) => lookup(arrays, array).applied(key),
    setField(array: string, key: Key, name: string, value: number | boolean) {
      lookup(arrays, array).setField(key, name, value);
      invalidate(array);
    },
    requestPreview(array: string) {
      lookup(arrays, array);
      invalidate(array);
      const id = token();
      pending.set(array, id);
      return id;
    },
    resolvePreview(id: string, ok: boolean) {
      for (const [array, current] of pending)
        if (current === id && typeof ok === "boolean") {
          pending.delete(array);
          if (ok) ready.add(array);
          return true;
        }
      return false;
    },
    finishApply(id: string, ok: boolean) {
      if (!applying || applying.id !== id || typeof ok !== "boolean") return false;
      const { action } = applying;
      applying = undefined;
      if (ok) {
        lookup(arrays, action.array).apply(true);
        ready.delete(action.array);
        state = action.to;
      }
      return true;
    },
  };
}
