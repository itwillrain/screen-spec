// Internal, browser-safe consumer of screen-model's compiled array IR.
type Key = readonly [string, string];
type Values = Map<string, number | boolean | undefined>;
type Kind = "boolean" | "percent" | "draft";

function check(ok: unknown, detail: string): asserts ok {
  if (!ok) throw new Error(detail);
}
function percent(value: unknown): asserts value is number {
  check(
    typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100,
    "invalid percent",
  );
}

function prepare(ir: unknown) {
  check(ir && typeof ir === "object", "missing array");
  const { format, array, keys, fields, editable, rules } = ir as Record<string, unknown>;
  const identifier = (name: unknown): name is string =>
    typeof name === "string" && /^[A-Za-z][A-Za-z0-9_]*$/.test(name);
  check(
    format === "array-v1" &&
      identifier(array) &&
      Array.isArray(keys) &&
      keys.length === 2 &&
      keys.every(identifier) &&
      keys[0] !== keys[1],
    "invalid array header",
  );
  check(Array.isArray(fields) && Array.isArray(rules), "missing array rules");
  const names = new Set<string>(keys);
  const types = new Map<string, Kind>([["0", "percent"]]);
  const inputs = new Map<string, Kind>();
  const steps: ((values: Values) => void)[] = [];
  let draft: string | undefined;
  for (const field of fields) {
    check(Array.isArray(field) && field.length === 2, "invalid field");
    const [name, kind] = field;
    check(identifier(name) && !names.has(name), "invalid field name");
    check(kind === "boolean" || kind === "percent" || kind === "draft", "invalid field type");
    if (kind === "draft") {
      check(!draft, "duplicate draft");
      draft = name;
    }
    names.add(name);
    inputs.set(name, kind);
    types.set(name, kind);
  }
  check(draft, "missing draft");
  for (const rule of rules) {
    check(Array.isArray(rule), "invalid rule");
    const [name, op, a, b, c] = rule;
    check(identifier(name) && !names.has(name), "invalid derived name");
    names.add(name);
    const first = types.get(a),
      second = types.get(b),
      third = types.get(c);
    if (op === "alias" && rule.length === 3 && first) {
      types.set(name, first);
      steps.push((v) => v.set(name, v.get(a)));
    } else if (op === "fallback" && rule.length === 4 && first === "draft" && second === "percent") {
      types.set(name, "percent");
      steps.push((v) => v.set(name, v.get(a) ?? v.get(b)));
    } else if (
      op === "select" &&
      rule.length === 5 &&
      first === "boolean" &&
      second &&
      third &&
      (second === "boolean") === (third === "boolean")
    ) {
      types.set(name, second === third ? second : "draft");
      steps.push((v) => v.set(name, v.get(v.get(a) ? b : c)));
    } else throw new Error("invalid array rule: " + name);
  }
  const terms = typeof editable === "string" ? [["flag", editable]] : editable;
  check(Array.isArray(terms) && terms.length > 0, "invalid edit guard");
  const guards: ((values: Values) => boolean)[] = [];
  for (const term of terms) {
    check(Array.isArray(term), "invalid edit guard");
    const [op, name, threshold] = term;
    check(identifier(name), "invalid edit guard");
    if (op === "flag" && term.length === 2 && types.get(name) === "boolean") {
      guards.push((values) => values.get(name) === true);
    } else if (op === "gt" && term.length === 3 && types.get(name) === "percent") {
      percent(threshold);
      guards.push((values) => {
        const current = values.get(name);
        return typeof current === "number" && current > threshold;
      });
    } else throw new Error("invalid edit guard");
  }
  return {
    first: keys[0] as string,
    second: keys[1] as string,
    inputs,
    draft,
    editable: (values: Values) => guards.every((guard) => guard(values)),
    derive(values: Values) {
      for (const step of steps) step(values);
    },
  };
}

// The adapter supplies period membership and normalized percentages.
// An absent draft inherits. Only an explicit empty edit clears it.
export function bindArray(ir: unknown, records: readonly Record<string, unknown>[]) {
  const { first, second, inputs, draft, editable, derive } = prepare(ir);
  type Row = { values: Values; applied: number | undefined };
  type Change = { before: number | null; after: number | null };
  const dirty = new Map<string, Map<string, Change>>();
  let rows = build(records, new Set());
  function build(batch: readonly Record<string, unknown>[], reset: Set<string>) {
    const next = new Map<string, Map<string, Row>>();
    for (const record of batch) {
      const a = record[first],
        b = record[second];
      check(
        Object.hasOwn(record, first) &&
          Object.hasOwn(record, second) &&
          typeof a === "string" &&
          a &&
          typeof b === "string" &&
          b,
        "missing key",
      );
      const group = next.get(a) ?? new Map<string, Row>();
      check(!group.has(b), "duplicate key");
      const values: Values = new Map([["0", 0]]);
      for (const name of Object.keys(record))
        check(name === first || name === second || inputs.has(name), "unknown field");
      for (const [name, kind] of inputs) {
        if (kind === "draft" && !Object.hasOwn(record, name)) {
          values.set(name, undefined);
          continue;
        }
        check(Object.hasOwn(record, name), "missing field");
        const value = record[name];
        if (kind === "boolean") check(typeof value === "boolean", "invalid boolean");
        else percent(value);
        values.set(name, value);
      }
      const applied = values.get(draft) as number | undefined;
      const change = reset.has(a) ? undefined : dirty.get(a)?.get(b);
      if (change) {
        check(change.before === (applied ?? null), "conflicting applied value");
        values.set(draft, change.after ?? undefined);
      }
      derive(values);
      group.set(b, { values, applied });
      next.set(a, group);
    }
    return next;
  }
  function row([a, b]: Key) {
    const item = rows.get(a)?.get(b);
    check(item, "unknown key");
    return item;
  }
  return {
    setWindow(batch: readonly Record<string, unknown>[], resetFirst: readonly string[] = []) {
      const reset = new Set(resetFirst);
      rows = build(batch, reset);
      for (const a of reset) dirty.delete(a);
    },
    changes() {
      const result: (Change & { key: Key })[] = [];
      for (const [a, group] of dirty)
        for (const [b, change] of group) result.push({ key: [a, b], ...change });
      return result;
    },
    changeAt([a, b]: Key) {
      return dirty.get(a)?.get(b)?.after;
    },
    get(key: Key, name: string) {
      const { values } = row(key);
      check(name !== "0" && values.has(name), "unknown field");
      return values.get(name);
    },
    editable(key: Key) {
      return editable(row(key).values);
    },
    applied(key: Key) {
      return row(key).applied;
    },
    edit(key: Key, value: number | "") {
      const { values, applied } = row(key);
      if (!editable(values)) return false;
      if (value !== "") percent(value);
      const [a, b] = key,
        after = value === "" ? null : value,
        before = applied ?? null;
      const group = dirty.get(a);
      if (before === after) {
        group?.delete(b);
        if (group?.size === 0) dirty.delete(a);
      } else if (group) group.set(b, { before, after });
      else dirty.set(a, new Map([[b, { before, after }]]));
      values.set(draft, after ?? undefined);
      derive(values);
      return true;
    },
    setField(key: Key, name: string, value: number | boolean) {
      const kind = inputs.get(name);
      check(kind && kind !== "draft", "not an input field");
      if (kind === "boolean") check(typeof value === "boolean", "invalid boolean");
      else percent(value);
      const { values } = row(key);
      values.set(name, value);
      derive(values);
    },
    apply(succeeded: boolean) {
      if (succeeded !== true) return;
      dirty.clear();
      for (const group of rows.values())
        for (const item of group.values()) item.applied = item.values.get(draft) as number | undefined;
    },
  };
}
