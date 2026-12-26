// Internal contract for the Rust screen compiler. No parser or network access.
type Path = string[];
type Scalar = string | number | boolean | null;
type Expr =
  | Scalar
  | ["null"]
  | ["get", Path]
  | ["not", Expr]
  | ["and" | "or", Expr[]]
  | ["in", Expr, Expr, Expr]
  | ["all" | "any", Expr, string, Expr]
  | ["==" | "!=" | "<" | ">" | "<=" | ">=", Expr, Expr];
type Invoke = { name: string; args: Expr[] };
type Outcome = { to: string | null; effects: (["set", Path, Expr] | ["show", string] | ["run", Invoke])[] };
type Call = {
  resultType: string;
  api: string;
  args: Expr[];
  mode: "latest" | "reject";
  key: Path | null;
  pending: string | null;
  success: Outcome;
  failure: Outcome;
  unknown: Outcome | null;
  errors: [string, Outcome][];
};
type Action = {
  name: string;
  from: string[];
  params: string[];
  guard: Expr;
  start: Outcome;
  call: Call | null;
};
type View = {
  line?: number;
  kind: string;
  id: string;
  label: string | null;
  bind: Path | null;
  keys: Path[];
  when: Expr;
  value: Expr;
  range: [Expr, Expr] | null;
  children: View[];
  click: Invoke | null;
  enter: Invoke | null;
  change: Invoke | null;
};
type Field = { name: string; type: string; init: Scalar };
export interface ScreenIr {
  version: 1;
  name: string;
  title: string;
  states: string[];
  initial: string;
  data: Field[];
  models: { name: string; fields: Field[] }[];
  rules: { name: string; expr: Expr }[];
  actions: Action[];
  views: View[];
}
type Values = Record<string, unknown>;
type Request = { id: string; api: string; args: unknown[] };
type Response =
  | { kind: "success"; result: unknown }
  | { kind: "failure"; code?: string }
  | { kind: "unknown" };
type Pending = { name: string; scope: string; locals: Values; row?: Values };
type Input = { event?: "click" | "enter" | "change"; value?: Scalar; key?: string[] };
const denied = Symbol("unavailable");
function requireValue(valid: unknown): asserts valid {
  if (!valid) throw denied;
}
function record(x: unknown): x is Values {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
function property(x: unknown, name: string): unknown {
  if (typeof x === "string" && name === "length") return x.length;
  if (Array.isArray(x) && name === "empty") return x.length === 0;
  requireValue(record(x) && Object.hasOwn(x, name) && x[name] !== undefined);
  return x[name];
}
function bool(v: unknown) {
  requireValue(typeof v === "boolean");
  return v;
}
function integer(v: unknown) {
  requireValue(typeof v === "number" && Number.isSafeInteger(v));
  return v;
}
let sequence = 0;

/** Trusted compiler output only. Rejected inputs leave the previous snapshot intact. */
export function createIrRuntime(ir: ScreenIr, initial: Values = {}) {
  return createScreenEngine(ir, initial).runtime;
}

// Internal access for component bindings. Keep a single transaction and data store.
export function createScreenEngine(ir: ScreenIr, initial: Values) {
  if (ir.version !== 1) throw new Error("Unsupported screen IR");
  for (const { call } of ir.actions) {
    if (call && !call.resultType) throw new Error("Missing API result type. Recompile the screen.");
  }
  const actions = new Map(ir.actions.map((a) => [a.name, a]));
  const rules = new Map(ir.rules.map((r) => [r.name, r.expr]));
  const models = new Map(ir.models.map((m) => [m.name, m.fields]));
  const fields = new Map<string, View[]>();
  const repeats = new Map<string, View>();
  function index(views: View[], parents: View[]) {
    for (const v of views) {
      const chain = [...parents, v],
        id = chain.map((x) => x.id).join(".");
      if (fields.has(id)) throw new Error("Ambiguous field: " + id);
      fields.set(id, chain);
      if (v.kind === "repeat") {
        if (v.bind?.length !== 1 || repeats.has(v.bind[0]) || parents.some((x) => x.kind === "repeat"))
          throw new Error("Unsupported repeat: " + id);
        repeats.set(v.bind[0], v);
      }
      index(v.children, chain);
    }
  }
  index(ir.views, []);
  function validate(type: string, x: unknown, external = false): void {
    if (type.endsWith("?")) {
      if (x === null) return;
      return validate(type.slice(0, -1), x, external);
    }
    if (type.endsWith("[]")) {
      requireValue(Array.isArray(x));
      for (const item of x) validate(type.slice(0, -2), item, external);
      return;
    }
    if (type === "string") requireValue(typeof x === "string");
    else if (type === "int" || type === "money") integer(x);
    else if (type === "bool") bool(x);
    else {
      const model = models.get(type);
      // A host-only result such as Receipt has no fields declared in this screen.
      if (!model && external) {
        requireValue(record(x) && [Object.prototype, null].includes(Object.getPrototypeOf(x)));
        return;
      }
      requireValue(model && record(x));
      for (const f of model) validate(f.type, property(x, f.name));
    }
  }
  function rowKey(view: View, x: unknown) {
    return JSON.stringify(
      view.keys.map(([, name]) => {
        const value = property(x, name);
        requireValue(typeof value === "string" && value.length > 0);
        return value;
      }),
    );
  }
  const instance = ++sequence;
  let model = {
    state: ir.initial,
    data: Object.fromEntries(
      ir.data.map((f) => [
        f.name,
        Object.hasOwn(initial, f.name) ? structuredClone(initial[f.name]) : f.init,
      ]),
    ) as Values,
    pending: new Map<string, Pending>(),
    failed: new Set<string>(),
    messages: [] as string[],
    next: 0,
  };
  function validateData() {
    for (const f of ir.data) {
      const x = model.data[f.name];
      validate(f.type, x);
      const view = repeats.get(f.name);
      if (view && Array.isArray(x)) requireValue(new Set(x.map((r) => rowKey(view, r))).size === x.length);
    }
  }
  try {
    validateData();
  } catch {
    throw new Error("Invalid initial screen data or row key");
  }
  const resolving = new Set<string>();
  function get([head, ...tail]: Path, locals: Values): unknown {
    let x: unknown;
    if (Object.hasOwn(locals, head)) x = property(locals, head);
    else if (Object.hasOwn(model.data, head)) x = property(model.data, head);
    else if (rules.has(head)) {
      requireValue(!resolving.has(head));
      resolving.add(head);
      try {
        x = bool(evaluate(rules.get(head)!, {}));
      } finally {
        resolving.delete(head);
      }
    } else if (ir.states.includes(head)) x = model.state === head;
    else if (actions.has(head))
      x = {
        pending: [...model.pending.values()].some((p) => p.name === head),
        failed: model.failed.has(head),
      };
    else throw denied;
    return tail.reduce<unknown>(property, x);
  }
  function evaluate(e: Expr, env: Values): unknown {
    if (!Array.isArray(e)) return e;
    const ev = (x: Expr) => evaluate(x, env);
    const op = e[0];
    switch (op) {
      case "null":
        return null;
      case "get":
        return get(e[1], env);
      case "not":
        return !bool(ev(e[1]));
      case "and":
        return e[1].every((v) => bool(ev(v)));
      case "or":
        return e[1].some((v) => bool(ev(v)));
      case "all":
      case "any": {
        const list = ev(e[1]);
        requireValue(Array.isArray(list));
        const predicate = (v: unknown) => bool(evaluate(e[3], { ...env, [e[2]]: v }));
        return op === "all" ? list.every(predicate) : list.some(predicate);
      }
      case "in": {
        const v = integer(ev(e[1]));
        return v >= integer(ev(e[2])) && v <= integer(ev(e[3]));
      }
      case "==":
        return ev(e[1]) === ev(e[2]);
      case "!=":
        return ev(e[1]) !== ev(e[2]);
      case "<":
        return integer(ev(e[1])) < integer(ev(e[2]));
      case ">":
        return integer(ev(e[1])) > integer(ev(e[2]));
      case "<=":
        return integer(ev(e[1])) <= integer(ev(e[2]));
      case ">=":
        return integer(ev(e[1])) >= integer(ev(e[2]));
      default:
        throw denied;
    }
  }
  function locate(id: string, key?: string[]) {
    const chain = fields.get(id);
    requireValue(chain);
    let row: Values | undefined;
    const env: Values = {};
    for (const v of chain) {
      if (v.kind === "repeat") {
        const rows = get(v.bind!, env);
        requireValue(key && Array.isArray(rows));
        const match = rows.find((r) => rowKey(v, r) === JSON.stringify(key));
        requireValue(record(match));
        row = match;
        env[v.id] = row;
      }
      if (v.when !== null) requireValue(bool(evaluate(v.when, env)));
    }
    return { view: chain[chain.length - 1], env, row };
  }
  function assign(path: Path, value: unknown, env: Values) {
    const name = path[path.length - 1];
    const target = path.length === 1 ? model.data : get(path.slice(0, -1), env);
    requireValue(record(target) && Object.hasOwn(target, name));
    target[name] = value;
  }
  // A response and any synchronous follow-up publish as one transition.
  function transaction(work: (out: Request[]) => void): Request[] | false {
    const before = model;
    model = structuredClone(before);
    const out: Request[] = [];
    try {
      work(out);
      validateData();
      return out;
    } catch (e) {
      model = before;
      if (e === denied) return false;
      throw e;
    }
  }
  function apply(outcome: Outcome, env: Values, row: Values | undefined, out: Request[], depth: number) {
    if (outcome.to !== null) model.state = outcome.to;
    for (const e of outcome.effects) {
      if (e[0] === "set") assign(e[1], evaluate(e[2], env), env);
      else if (e[0] === "show") model.messages.push(e[1]);
      else start(e[1], env, row, out, depth + 1);
    }
  }
  function prepare(inv: Invoke, env: Values, depth: number) {
    const action = actions.get(inv.name);
    requireValue(
      depth <= actions.size &&
        action &&
        action.from.includes(model.state) &&
        action.params.length === inv.args.length,
    );
    const locals: Values = Object.fromEntries(
      action.params.map((name, i) => [name, evaluate(inv.args[i], env)]),
    );
    const c = action.call;
    const key = c?.key ? get(c.key, locals) : null;
    if (c?.key) requireValue(typeof key === "string" && key.length > 0);
    const scope = JSON.stringify([action.name, key]);
    const current = [...model.pending].find(([, p]) => p.scope === scope);
    if (current && c?.mode === "reject") throw denied;
    if (action.guard !== null) requireValue(bool(evaluate(action.guard, locals)));
    return { action, locals, c, scope, current };
  }
  function start(inv: Invoke, env: Values, row: Values | undefined, out: Request[], depth: number) {
    const { action, locals, c, scope, current } = prepare(inv, env, depth);
    if (current) model.pending.delete(current[0]);
    model.failed.delete(action.name);
    apply(action.start, locals, row, out, depth);
    if (!c) return;
    const id = instance + "-" + ++model.next;
    out.push({ id, api: c.api, args: structuredClone(c.args.map((arg) => evaluate(arg, locals))) });
    model.pending.set(id, { name: action.name, scope, locals, row: action.params.length ? row : undefined });
    if (c.pending !== null) model.state = c.pending;
  }
  const runtime = {
    snapshot: () => structuredClone({ state: model.state, data: model.data, messages: model.messages }),
    read(id: string, key?: string[]) {
      try {
        const { view: v, env } = locate(id, key);
        if (v.bind) return structuredClone(get(v.bind, env));
        return v.value === null ? v.label : structuredClone(evaluate(v.value, env));
      } catch (e) {
        if (e === denied) return undefined;
        throw e;
      }
    },
    send(id: string, input: Input = {}) {
      return transaction((out) => {
        const { view: v, env, row } = locate(id, input.key);
        const event = input.event ?? (Object.hasOwn(input, "value") ? "change" : "click");
        requireValue(event === "click" || event === "enter" || event === "change");
        if (Object.hasOwn(input, "value")) {
          requireValue(v.bind && ["number", "text", "checkbox"].includes(v.kind));
          if (v.range && input.value !== null) {
            const n = integer(input.value);
            requireValue(n >= integer(evaluate(v.range[0], env)) && n <= integer(evaluate(v.range[1], env)));
          }
          assign(v.bind, input.value, env);
          if (input.value === null) validateData();
        }
        const inv = v[event];
        if (inv) start(inv, env, row, out, 0);
        else requireValue(event === "change" && Object.hasOwn(input, "value"));
      });
    },
    reply(id: string, response: Response) {
      if (!model.pending.has(id)) return false;
      return transaction((out) => {
        const pending = model.pending.get(id)!;
        const c = actions.get(pending.name)!.call!;
        requireValue(record(response) && Object.hasOwn(response, "kind"));
        if (response.kind !== "success") requireValue(!Object.hasOwn(response, "result"));
        if (response.kind !== "failure") requireValue(!Object.hasOwn(response, "code"));
        model.pending.delete(id);
        const locals = pending.locals;
        let branch: Outcome;
        if (response.kind === "success") {
          const result = property(response, "result");
          try {
            locals.result = structuredClone(result);
          } catch {
            throw denied;
          }
          validate(c.resultType, locals.result, true);
          branch = c.success;
        } else if (response.kind === "failure") {
          requireValue(response.code === undefined || typeof response.code === "string");
          model.failed.add(pending.name);
          branch = c.errors.find(([code]) => code === response.code)?.[1] ?? c.failure;
        } else {
          requireValue(response.kind === "unknown" && c.unknown);
          branch = c.unknown;
        }
        apply(branch, locals, pending.row, out, 0);
      });
    },
    replaceRows(name: string, rows: Values[]) {
      return transaction(() => {
        const repeat = repeats.get(name),
          previous = model.data[name];
        requireValue(repeat && Array.isArray(previous));
        // Editable rows must go through their change event so derived values are invalidated.
        for (const chain of fields.values()) {
          if (chain.includes(repeat) && chain.at(-1)?.change) throw denied;
        }
        const byKey = new Map(previous.map((row) => [rowKey(repeat, row), row]));
        model.data[name] = structuredClone(rows).map((next) => {
          const key = rowKey(repeat, next),
            existing = byKey.get(key);
          if (!existing) return next;
          byKey.delete(key);
          for (const k of Object.keys(existing)) delete existing[k];
          for (const [k, v] of Object.entries(next))
            Object.defineProperty(existing, k, {
              value: v,
              configurable: true,
              writable: true,
              enumerable: true,
            });
          return existing;
        });
        const removed = new Set(byKey.values());
        for (const [id, p] of model.pending) if (p.row && removed.has(p.row)) model.pending.delete(id);
      });
    },
  };
  return {
    runtime,
    state: () => model.state,
    transition(to: string) {
      requireValue(ir.states.includes(to));
      model.state = to;
    },
    flag: (name: string) => model.data[name] as boolean,
    setFlag(name: string, value: boolean) {
      model.data[name] = value;
    },
    visible(id: string, key?: string[]) {
      try {
        locate(id, key);
        return true;
      } catch (e) {
        if (e === denied) return false;
        throw e;
      }
    },
    available(id: string, key?: string[]) {
      const before = model;
      try {
        const { view, env } = locate(id, key);
        // Check the current guard without cloning the screen or executing effects for each cell.
        if (view.change) prepare(view.change, env, 0);
        return view.click ? runtime.send(id, { key }) !== false : !!view.bind;
      } catch (e) {
        if (e === denied) return false;
        throw e;
      } finally {
        model = before;
      }
    },
  };
}
