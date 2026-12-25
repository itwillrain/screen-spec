import { createCompiledRuntime } from "./compiled-runtime.js";
import type { FlowIr } from "./flow-runtime.js";
import type { createIrRuntime, ScreenIr } from "./ir-runtime.js";

type Screen = ReturnType<typeof createIrRuntime>;
type Data = Record<string, unknown>;
type Ir = ScreenIr | FlowIr | { format: "array-v1" };
type Reference = { request: number; index?: number };
type Key = readonly [string, string];
export type IrStep =
  | { send: string; input?: Parameters<Screen["send"]>[1] }
  | ({ reply: Parameters<Screen["reply"]>[1] } & Reference)
  | { input: string; payload?: Data }
  | ({ outcome: string; payload?: Data } & Reference)
  | ({ cancel: string } & Reference)
  | { edit: Key; value: number | "" }
  | { set: Key; field: string; value: boolean | number }
  | { apply: boolean; key: Key };

export interface IrObservation {
  step: IrStep;
  accepted: boolean;
  requests: string[];
  state?: string;
  data?: Data;
}
export interface IrPlan {
  initial?: Data | Data[];
  steps: readonly (readonly IrStep[])[];
  limit?: number;
  /** Undefined skips this prefix. At least one assertion must run. */
  check: (trace: readonly IrObservation[]) => boolean | undefined;
}

type Domain = Omit<IrPlan, "check">;
interface Observed extends IrObservation {
  arguments?: unknown[];
  messages?: string[];
  derived?: Data;
  received?: Data;
}
function session(ir: Ir, initial: IrPlan["initial"], details = false) {
  const ids: (string | null)[][] = [];
  const request = (s: Reference) => {
    const id = ids[s.request]?.[s.index ?? 0];
    if (!id) throw new Error("missing request");
    return id;
  };
  if (!("format" in ir)) {
    if (Array.isArray(initial)) throw new Error("invalid screen data");
    const rt = createCompiledRuntime(ir, initial);
    const targets = new Set<string>();
    function visit(views: ScreenIr["views"], parent = "") {
      for (const v of views) {
        const name = parent + v.id;
        targets.add(name);
        visit(v.children, name + ".");
      }
    }
    visit(ir.views);
    return (step: IrStep): Observed => {
      if ("send" in step && !targets.has(step.send)) throw new Error("unknown field");
      const result =
        "send" in step
          ? rt.send(step.send, step.input)
          : "reply" in step
            ? rt.reply(request(step), step.reply)
            : undefined;
      if (result === undefined) throw new Error("invalid screen step");
      const calls = result || [];
      ids.push(calls.map((c) => c.id));
      const { state, data, messages } = rt.snapshot();
      return {
        step,
        accepted: result !== false,
        requests: calls.map((c) => c.api),
        state,
        data,
        ...(details ? { arguments: calls.map((c) => c.args), messages } : {}),
      };
    };
  }
  if (ir.format === "flow-v1") {
    if (initial !== undefined) throw new Error("invalid flow data");
    const rt = createCompiledRuntime(ir);
    return (step: IrStep): Observed => {
      const target =
        "input" in step && typeof step.input === "string"
          ? ["input", step.input]
          : "outcome" in step
            ? ["outcome", step.outcome]
            : "cancel" in step
              ? ["cancel", step.cancel]
              : undefined;
      if (!target || !ir.rules.some((r) => r.kind === target[0] && r.name === target[1]))
        throw new Error("unknown flow step");
      const result =
        "outcome" in step
          ? rt.reply(request(step), step.outcome, step.payload)
          : "cancel" in step
            ? rt.cancel(request(step), step.cancel)
            : "payload" in step
              ? rt.input(target[1], step.payload)
              : rt.input(target[1]);
      ids.push(result ? [result.id] : []);
      return {
        step,
        accepted: result !== false,
        requests: result ? [result.name] : [],
        ...rt.snapshot(),
        ...(details
          ? {
              arguments: result ? [result.args] : [],
              received: Object.fromEntries(ir.fields.map(([name]) => [name, rt.received(name)])),
            }
          : {}),
      };
    };
  }
  if (!Array.isArray(initial)) throw new Error("missing rows");
  const rt = createCompiledRuntime(ir, initial);
  // bindArray has validated the rules and their unique names.
  const names = details
    ? (ir as { format: "array-v1"; rules: [string, ...unknown[]][] }).rules.map(([name]) => name)
    : [];
  return (step: IrStep): Observed => {
    let accepted = true;
    if ("edit" in step) accepted = rt.edit(step.edit, step.value);
    else if ("set" in step) rt.setField(step.set, step.field, step.value);
    else if ("apply" in step) rt.apply(step.apply);
    else throw new Error("invalid array step");
    const key = "edit" in step ? step.edit : "set" in step ? step.set : step.key;
    return {
      step,
      accepted,
      requests: [],
      data: { editable: rt.editable(key), applied: rt.applied(key) },
      ...(details ? { derived: Object.fromEntries(names.map((name) => [name, rt.get(key, name)])) } : {}),
    };
  };
}

/** Enumerate finite prefixes by length. Never merge states by visible data:
 * pending calls and request order can distinguish otherwise identical snapshots. */
function* paths(plan: Domain): Generator<IrStep[], string | undefined> {
  const limit = plan.limit ?? 10000;
  let evaluated = 0;
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100000 ||
    !plan.steps.length ||
    plan.steps.length > 64 ||
    plan.steps.some((a) => !a.length)
  )
    return "invalid domain";
  let width = 1;
  for (let depth = 1; depth <= plan.steps.length; depth++) {
    width *= plan.steps[depth - 1].length;
    for (let i = 0; i < width; i++) {
      if (evaluated === limit) return "evaluation limit";
      const path: IrStep[] = [];
      let index = i;
      for (let j = depth - 1; j >= 0; j--) {
        const choices = plan.steps[j];
        path[j] = choices[index % choices.length];
        index = Math.floor(index / choices.length);
      }
      evaluated++;
      yield path;
    }
  }
  return undefined;
}

export function verifyIr(ir: Ir, plan: IrPlan) {
  let evaluated = 0,
    checked = 0;
  const unknown = (reason: string) => ({ status: "inconclusive" as const, reason, evaluated, checked });
  const sequence = paths(plan);
  for (let current = sequence.next(); ; current = sequence.next()) {
    if (current.done) {
      if (current.value) return unknown(current.value);
      return checked ? { status: "verified" as const, evaluated, checked } : unknown("no assertions");
    }
    const path = current.value;
    let trace: IrObservation[];
    try {
      trace = path.map(session(ir, plan.initial));
    } catch (error) {
      return unknown(error instanceof Error ? error.message : "invalid replay");
    }
    evaluated++;
    const ok = plan.check(trace);
    if (ok === undefined) continue;
    if (typeof ok !== "boolean") return unknown("invalid predicate");
    checked++;
    if (!ok) return { status: "counterexample" as const, evaluated, checked, trace };
  }
}

// Runtime observations contain only data records, arrays, scalars and undefined.
// Do not use JSON.stringify: key order is irrelevant and missing differs from zero.
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && same((a as Data)[k], (b as Data)[k]))
  );
}
const channels = [
  "accepted",
  "state",
  "requests",
  "arguments",
  "data",
  "messages",
  "derived",
  "received",
] as const;
const format = (ir: Ir) => ("format" in ir ? ir.format : "screen-v1");

/** Compare corresponding prefixes in length order. Unchanged is scoped to the supplied domain. */
export function compareIr(before: Ir, after: Ir, plan: Domain) {
  let evaluated = 0;
  const unknown = (reason: string, side?: "before" | "after", path?: IrStep[]) => ({
    status: "inconclusive" as const,
    reason,
    evaluated,
    side,
    path,
  });
  if (format(before) !== format(after)) return unknown("different IR formats");
  const sequence = paths(plan);
  for (let current = sequence.next(); ; current = sequence.next()) {
    if (current.done)
      return current.value ? unknown(current.value) : { status: "unchanged" as const, evaluated };
    const path = current.value;
    let side: "before" | "after" = "before";
    try {
      // All shorter prefixes have already compared equal.
      const left = path.map(session(before, plan.initial, true)).at(-1)!;
      side = "after";
      const right = path.map(session(after, plan.initial, true)).at(-1)!;
      evaluated++;
      const changes = channels.filter((key) => !same(left[key], right[key]));
      if (changes.length)
        return { status: "changed" as const, evaluated, path, changes, before: left, after: right };
    } catch (error) {
      return unknown(error instanceof Error ? error.message : "invalid replay", side, path);
    }
  }
}
