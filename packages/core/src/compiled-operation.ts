import { createCompositionRuntime } from "./composition-runtime.js";
import {
  prepareOperation,
  type EvaluationScreen,
  type PreparedOperation,
  type EvaluationInput,
  type OperationResult,
} from "./evaluate.js";
import { createFlowRuntime } from "./flow-runtime.js";
import type { InputDomain } from "./input-domain.js";
import type { ViewerIr } from "./viewer-ir.js";

export type OperationScreen = EvaluationScreen | ViewerIr;
type Selection = Exclude<OperationResult, { kind: "no-match" }>;
type Evaluate = (input: EvaluationInput) => Selection;

function unknown(reference: string, value: unknown): Selection {
  return { kind: "inconclusive", reason: value === undefined ? "missing-input" : "type-mismatch", reference };
}

// Observe a single operation at rest. No pending request, history or reachability is inferred.
export function resolveOperation(
  screen: OperationScreen,
  eventId: string,
  domain: InputDomain,
): {
  operation: PreparedOperation;
  branches: readonly { id: string; otherwise?: boolean }[];
  location: string;
} {
  if (!("format" in screen)) {
    const event = screen.events && Object.hasOwn(screen.events, eventId) ? screen.events[eventId] : undefined;
    if (!event) throw new Error(`Unknown Event "${eventId}"`);
    return {
      operation: prepareOperation(screen, eventId, domain.target),
      branches: event.branches ?? [],
      location: `/screen/events/${eventId.replaceAll("~", "~0").replaceAll("/", "~1")}`,
    };
  }
  const { program } = screen;
  const buttons = program.views.filter(
    ({ id, binding: b }) =>
      (!domain.target || id === domain.target) &&
      ((b[0] === "apply" && b[1] === eventId) || (b[0] === "input" && b[2] === eventId)),
  );
  if (buttons.length !== 1) throw new Error(`Expected one button for "${eventId}"`);
  const button = buttons[0],
    b = button.binding;
  const location = "/program/views/" + program.views.indexOf(button);
  const branches: { id: string }[] = [];
  const fields = new Set<string>();
  let select: Evaluate;
  if (b[0] === "apply") {
    const action = program.actions.find((a) => a.name === eventId);
    if (!action || !program.states.includes(domain.state)) throw new Error("Unknown action or state");
    fields.add("previewReady");
    if (program.screen?.data.length) throw new Error("Unsupported screen data for observed apply");
    // Use the same visibility and preview gate as replay, with no row edits in flight.
    const ir = {
      ...program,
      states: [domain.state],
      screen: program.screen && { ...program.screen, initial: domain.state },
    };
    const runtime = createCompositionRuntime(
      ir,
      Object.fromEntries(program.arrays.map((a) => [a.array, []])),
    );
    const idle = runtime.available(button.id);
    runtime.resolvePreview(runtime.requestPreview(action.array), true);
    const ready = runtime.available(button.id);
    select = ({ fields: { previewReady }, state }) => {
      if (state !== action.from) return { kind: "denied", reason: "state" };
      if (typeof previewReady !== "boolean") return unknown("previewReady", previewReady);
      return (previewReady ? ready : idle)
        ? { kind: "selected", to: action.to }
        : { kind: "denied", reason: "enabled" };
    };
  } else if (b[0] === "input") {
    const [, name, event, arg, draft] = b;
    const flow = program.flows.find(([id]) => id === name)?.[1];
    const rule = flow?.rules.find((r) => r.kind === "input" && r.name === event);
    const group = program.screen?.views.find((v) => v.id === button.group);
    if (
      !flow ||
      rule?.request?.policy !== "notify" ||
      button.when !== null ||
      (button.group !== null && group?.when !== null)
    )
      throw new Error("Expected an unconditional flow button with a notification");
    const incoming = flow.rules.filter((r) => r.to === domain.state);
    if (
      domain.state !== flow.initial &&
      !incoming.length &&
      !flow.rules.some((r) => r.from.includes(domain.state))
    )
      throw new Error("Unknown flow state");
    const control = program.views.filter(
      ({ binding: c }) => c[0] === "checkbox" && c[1] === name && c[2] === draft,
    );
    const labels = program.views.filter(
      ({ binding: c }) => c[0] === "label" && c[1] === name && c[2] === rule.positive,
    );
    if (control.length !== 1 || (rule.positive !== null && labels.length !== 1))
      throw new Error("Ambiguous or missing flow observations");
    const flag = control[0].id,
      count = labels[0]?.id;
    fields.add(flag);
    for (const { binding: c, id } of program.views)
      if (c[0] === "label" && c[1] === name && (c[2] === rule.positive || c[2] === control[0].binding[3]))
        fields.add(id);
    branches.push({ id: arg + "=false" }, { id: arg + "=true" });
    // A forwarded text payload is opaque. Only substitute a witness if every
    // incoming transition supplies it and the state cannot be initial.
    const forwarded = rule.request.args.filter(([, type]) => type === null);
    const known = forwarded.every(
      ([key]) =>
        domain.state !== flow.initial &&
        incoming.length > 0 &&
        incoming.every((r) =>
          r.writes.some(([k, op, type]) => k === key && op === "copy" && type === "text"),
        ),
    );
    // The only numeric predicate in flow-v1 is positivity. Bound runtime
    // construction to four combinations even for large explicit domains.
    const cache = new Map<number, Selection>();
    const snapshot = new Map(flow.fields);
    for (const [key] of forwarded) snapshot.set(key, "");
    select = (input) => {
      if (!rule.from.includes(input.state)) return { kind: "denied", reason: "state" };
      if (!known) return { kind: "inconclusive", reason: "unsupported-operation" };
      let key = 0;
      if (rule.positive !== null) {
        const value = input.fields[count];
        if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 0xffff_ffff)
          return unknown(count, value);
        if (value > 0) key = 2;
        snapshot.set(rule.positive, value);
      }
      const value = input.fields[flag];
      if (typeof value !== "boolean") return unknown(flag, value);
      if (value) key++;
      const cached = cache.get(key);
      if (cached) return cached;
      const rt = createFlowRuntime({ ...flow, initial: input.state, fields: [...snapshot] });
      const request = rt.input(event, { [arg]: value });
      const result: Selection =
        request === false
          ? { kind: "denied", reason: "enabled" }
          : !request || typeof request.args[arg] !== "boolean"
            ? { kind: "inconclusive", reason: "unsupported-operation" }
            : { kind: "selected", to: rule.to, branch: arg + "=" + String(request.args[arg]) };
      cache.set(key, result);
      return result;
    };
  } else throw new Error("Unsupported binding");
  if (domain.actor || domain.fields.some(([key]) => !fields.has(key)))
    throw new Error("Unsupported actor or observation");
  const evaluate: Evaluate = (input) => {
    if (input.externalAvailability === false) return { kind: "denied", reason: "external-availability" };
    if (input.externalAvailability === "unknown")
      return { kind: "inconclusive", reason: "external-availability" };
    return select(input);
  };
  return {
    location,
    branches,
    operation: {
      evaluate,
      checkAvailability(input) {
        const result = evaluate(input);
        return result.kind === "selected" ? { kind: "allowed" } : result;
      },
      inspect(input) {
        const result = evaluate(input);
        return {
          result,
          conditions:
            result.kind === "selected"
              ? branches.map(({ id }) => ({ kind: "known" as const, value: id === result.branch }))
              : undefined,
        };
      },
    },
  };
}
