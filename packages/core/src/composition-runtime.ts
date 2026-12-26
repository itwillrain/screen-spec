import { createScreenEngine, type ScreenIr } from "./ir-runtime.js";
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
function pair(key?: readonly string[]): key is Key {
  return key?.length === 2;
}
type Data = Record<string, unknown>;
export interface CompositionIr {
  format: "composition-v1";
  name: string;
  title: string;
  states: string[];
  screen?: ScreenIr;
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
  const defaults = new Map(ir.drafts);
  const drafts = new Map(defaults);
  const flows = new Map(ir.flows.map(([name, flow]) => [name, createFlowRuntime(flow)]));
  const arrays = new Map(
    ir.arrays.map((array) => {
      const rows = initial[array.array];
      if (!Object.hasOwn(initial, array.array) || !Array.isArray(rows))
        throw new Error("Missing array input");
      return [array.array, bindArray(array, rows)];
    }),
  );
  const screen = ir.screen && createScreenEngine(ir.screen, initial);
  const fields = new Set(ir.screen?.data.map((f) => f.name));
  const flag = (name: string) => (screen ? screen.flag(name) : drafts.get(name));
  for (const [name, value] of Object.entries(initial)) {
    if (arrays.has(name) || fields.has(name)) continue;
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
  let applying: { action: Action; id: string; button: string } | undefined;
  function invalidate(array: string) {
    pending.delete(array);
    ready.delete(array);
    if (applying?.action.array === array) applying = undefined;
  }
  const current = () => screen?.state() || state;
  function ordinaryResult<T>(result: T) {
    if (applying && (applying.action.from !== current() || !visible(applying.button))) applying = undefined;
    return result;
  }
  function visible(id: string, key?: readonly string[]): boolean {
    if (!views.has(id)) return screen?.visible(id, key && [...key]) ?? false;
    const group = lookup(views, id).group;
    if (group && screen && !screen.visible(group)) return false;
    const { when, binding: b } = lookup(views, id);
    return (
      (when === null || when === current()) && (b[0] !== "checkbox" || lookup(flows, b[1]).positive(b[3]))
    );
  }
  function read(id: string, key?: readonly string[]) {
    if (!views.has(id)) return screen?.runtime.read(id, key && [...key]);
    const { binding: b, label } = lookup(views, id);
    switch (b[0]) {
      case "label":
        return lookup(flows, b[1]).received(b[2]);
      case "checkbox":
        return flag(b[2]);
      case "number":
        return pair(key) ? lookup(arrays, b[1]).get(key, b[3]) : undefined;
      default:
        return label;
    }
  }
  function available(id: string, key?: readonly string[]) {
    if (!views.has(id)) return screen?.available(id, key && [...key]) ?? false;
    if (!visible(id)) return false;
    const b = lookup(views, id).binding;
    switch (b[0]) {
      case "input":
        return lookup(flows, b[1]).available(b[2], { [b[3]]: flag(b[4]) });
      case "apply": {
        const action = lookup(actions, b[1]);
        return !applying && action.from === current() && ready.has(action.array);
      }
      case "checkbox":
        return true;
      case "number":
        return pair(key) && lookup(arrays, b[1]).editable(key);
      case "label":
        return false;
    }
  }
  // A flow-gated checkbox passed back to that flow is a choice about the
  // current result. Only a committed reset of its count clears the choice.
  const choices = ir.views.flatMap(({ binding: b }) => {
    if (b[0] !== "checkbox") return [];
    const [, flow, draft, count] = b;
    if (!ir.views.some(({ binding: arg }) => arg[0] === "input" && arg[1] === flow && arg[4] === draft))
      return [];
    const resetBy = ir.flows
      .find(([name]) => name === flow)?.[1]
      .rules.filter(
        (rule) =>
          rule.kind === "input" &&
          rule.writes.some(([key, op, value]) => key === count && op === "set" && value === 0),
      )
      .map((rule) => rule.name);
    return [{ flow, draft, resetBy, initial: lookup(defaults, draft) }];
  });
  function input(flow: string, name: string, payload: Data = {}) {
    const result = lookup(flows, flow).input(name, payload);
    if (result !== false)
      for (const choice of choices) {
        if (choice.flow !== flow || !choice.resetBy?.includes(name)) continue;
        if (screen) screen.setFlag(choice.draft, choice.initial);
        else drafts.set(choice.draft, choice.initial);
      }
    return result;
  }
  function send(
    id: string,
    {
      key,
      value,
      event,
    }: { key?: readonly string[]; value?: unknown; event?: "click" | "enter" | "change" } = {},
  ) {
    if (!views.has(id) && screen) {
      const input = { key: key && [...key], event };
      if (
        value !== undefined &&
        value !== null &&
        typeof value !== "number" &&
        typeof value !== "boolean" &&
        typeof value !== "string"
      )
        return false;
      return ordinaryResult(screen.runtime.send(id, value === undefined ? input : { ...input, value }));
    }
    if (event && event !== (value === undefined ? "click" : "change")) return false;
    if (!available(id, key)) return false;
    const b = lookup(views, id).binding;
    switch (b[0]) {
      case "checkbox":
        if (typeof value !== "boolean") return false;
        if (screen) screen.setFlag(b[2], value);
        else drafts.set(b[2], value);
        ordinaryResult(true);
        return true;
      case "number":
        if (!pair(key) || (typeof value !== "number" && value !== "")) return false;
        if (!lookup(arrays, b[1]).edit(key, value)) return false;
        invalidate(b[1]);
        return true;
      case "input":
        return input(b[1], b[2], { [b[3]]: flag(b[4]) });
      case "apply":
        applying = { button: id, action: lookup(actions, b[1]), id: token() };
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
    status: () => ({
      state: current(),
      flows: Object.fromEntries([...flows].map(([name, flow]) => [name, flow.snapshot().state])),
    }),
    snapshot: () => ({
      ...screen?.runtime.snapshot(),
      state: current(),
      drafts: Object.fromEntries([...drafts.keys()].map((name) => [name, flag(name)])),
      flows: Object.fromEntries([...flows].map(([name, flow]) => [name, flow.snapshot()])),
    }),
    replaceRows: (name: string, rows: Data[]) =>
      ordinaryResult(screen?.runtime.replaceRows(name, rows) ?? false),
    replyScreen: (
      id: string,
      response: Parameters<ReturnType<typeof createScreenEngine>["runtime"]["reply"]>[1],
    ) => ordinaryResult(screen?.runtime.reply(id, response) ?? false),
    input,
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
        if (screen) screen.transition(action.to);
        else state = action.to;
      }
      return true;
    },
  };
}
