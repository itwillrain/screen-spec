import { parseCondition } from "./expr.js";
import type { ComponentUsageGraph } from "./component-usage.js";
import {
  prepareOperation,
  type EvaluationInput,
  type EvaluationScreen,
  type OperationResult,
} from "./evaluate.js";

type Field = NonNullable<EvaluationScreen["fields"]>[string] & {
  label?: string;
  required?: boolean;
  nullable?: boolean;
  default?: unknown;
};
type Screen = EvaluationScreen & { fields?: Readonly<Record<string, Field>> };
export interface SpecificationRevision {
  screens: Readonly<Record<string, Screen>>;
  graph?: ComponentUsageGraph;
}
export interface ImpactCase {
  screen: string;
  event: string;
  id: string;
  input: EvaluationInput;
  target?: string;
}
interface Observation {
  input: EvaluationInput;
  result: OperationResult | undefined;
}
export interface SpecificationImpact {
  screen: string;
  event?: string;
  field?: string;
  components: string[];
  kind: "label" | "availability" | "transition" | "value" | "other";
  severity: "display" | "breaking" | "review";
  tests: { id: string; before: Observation; after: Observation }[];
}

function own<T>(map: Readonly<Record<string, T>> | undefined, key: string) {
  return map && Object.hasOwn(map, key) ? map[key] : undefined;
}
function keys(a?: object, b?: object) {
  return [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].sort();
}
// Parsed specifications are JSON trees. Map order is irrelevant; branch order is not.
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b))
    return false;
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(
      ([key, v]) => Object.hasOwn(b, key) && same(v, (b as Record<string, unknown>)[key]),
    )
  );
}

function shared(before?: ComponentUsageGraph, after?: ComponentUsageGraph) {
  const definitions = (g?: ComponentUsageGraph) => new Map(g?.components.map((c) => [c.id, c.contract]));
  const a = definitions(before),
    b = definitions(after);
  const changed = new Set([...a.keys(), ...b.keys()].filter((id) => !same(a.get(id), b.get(id))));
  const index = new Map<string, Set<string>>();
  for (const graph of [before, after]) {
    for (const u of graph?.impacts ?? []) {
      if (!changed.has(u.componentId)) continue;
      const key = JSON.stringify([u.screenId, u.fieldId]);
      const ids = index.get(key) ?? new Set<string>();
      ids.add(u.componentId);
      index.set(key, ids);
    }
  }
  return index;
}

function affectedOperations(...revisions: Screen[]) {
  const links = new Map<string, Set<string>>();
  function add(key: string, id: string) {
    const ids = links.get(key) ?? new Set<string>();
    ids.add(id);
    links.set(key, ids);
  }
  function condition(expr: string | undefined, id: string) {
    if (!expr) return;
    for (const ref of parseCondition(expr).refs) if (ref.root === "fields") add(ref.path[0], id);
  }
  for (const screen of revisions) {
    function target(key: string, id: string) {
      add(key, id);
      const field = own(screen.fields, key);
      condition(field?.enabledWhen, id);
      condition(field?.visibleWhen, id);
    }
    for (const [id, event] of Object.entries(screen.events ?? {})) {
      if (event.target) target(event.target, id);
      for (const branch of event.branches ?? []) condition(branch.when, id);
    }
    for (const [key, field] of Object.entries(screen.fields ?? {})) {
      if (field.eventId && !own(screen.events, field.eventId)?.target) target(key, field.eventId);
    }
  }
  return links;
}

function member(obj: object | undefined, key: string): unknown {
  return obj && Object.hasOwn(obj, key) ? (obj as Record<string, unknown>)[key] : undefined;
}

/** Compare two resolved revisions and replay the same named examples on each side. */
export function compareSpecifications(
  before: SpecificationRevision,
  after: SpecificationRevision,
  cases: readonly ImpactCase[],
): SpecificationImpact[] {
  const output: SpecificationImpact[] = [];
  const components = shared(before.graph, after.graph);
  const examples = new Map<string, ImpactCase[]>();
  for (const c of cases) {
    const k = JSON.stringify([c.screen, c.event]);
    const group = examples.get(k) ?? [];
    group.push(c);
    examples.set(k, group);
  }
  for (const screen of keys(before.screens, after.screens)) {
    const a = own(before.screens, screen),
      b = own(after.screens, screen);
    const events = keys(a?.events, b?.events);
    const prepared = new Map<string, ReturnType<typeof prepareOperation>>();
    const cache = new Map<string, SpecificationImpact["tests"]>();
    function emit(kind: SpecificationImpact["kind"], event?: string, field?: string, breaking = false) {
      let tests: SpecificationImpact["tests"] = [];
      if (event !== undefined) {
        const id = event;
        tests =
          cache.get(id) ??
          (examples.get(JSON.stringify([screen, id])) ?? []).map((c) => {
            function run(spec: Screen | undefined, side: string) {
              if (!spec || !own(spec.events, id)) return { input: c.input, result: undefined };
              const key = JSON.stringify([side, id, c.target]);
              const operation = prepared.get(key) ?? prepareOperation(spec, id, c.target);
              prepared.set(key, operation);
              return { input: c.input, result: operation.evaluate(c.input) };
            }
            return { id: c.id, before: run(a, "before"), after: run(b, "after") };
          });
        cache.set(id, tests);
      }
      const lost = tests.some(
        ({ before, after }) =>
          before.result?.kind === "selected" &&
          after.result?.kind !== "inconclusive" &&
          !same(before.result, after.result),
      );
      output.push({
        screen,
        event,
        field,
        kind,
        components: [...(components.get(JSON.stringify([screen, field])) ?? [])].sort(),
        severity: kind === "label" ? "display" : breaking || lost ? "breaking" : "review",
        tests,
      });
    }
    if (!a || !b) {
      for (const id of events.length ? events : [undefined]) emit("other", id, undefined, !b);
      continue;
    }
    const permissions = !same(a.accessControl, b.accessControl) || !same(a.permissions, b.permissions);
    for (const id of events) {
      const x = own(a.events, id),
        y = own(b.events, id);
      if (!same(x, y)) {
        const transition =
          x?.to !== y?.to ||
          !same(
            x?.branches?.map((v) => v.to),
            y?.branches?.map((v) => v.to),
          );
        emit(transition ? "transition" : "availability", id, undefined, !y);
      }
      if (permissions) emit("availability", id);
    }
    let links: ReturnType<typeof affectedOperations> | undefined;
    for (const key of keys(a.fields, b.fields)) {
      const x: Field | undefined = own(a.fields, key),
        y: Field | undefined = own(b.fields, key);

      const sharedChange = components.has(JSON.stringify([screen, key]));
      if (same(x, y) && !sharedChange) continue;
      links ??= affectedOperations(a, b);
      const ids = [...(links.get(key) ?? [])].sort();
      const changed = keys(x, y).filter((k) => !same(member(x, k), member(y, k)));
      const value = !x || !y || changed.some((k) => ["type", "required", "nullable", "default"].includes(k));
      const label = changed.length === 1 && changed[0] === "label";
      const restricted = changed.some((k) =>
        ["enabledWhen", "visibleWhen", "permission", "eventId"].includes(k),
      );
      const breaking =
        !!x && (!y || x.type !== y.type || (!x.required && !!y.required) || (!!x.nullable && !y.nullable));
      for (const id of ids.length ? ids : [undefined]) {
        emit(value ? "value" : label ? "label" : restricted ? "availability" : "other", id, key, breaking);
      }
    }
  }
  return output;
}
