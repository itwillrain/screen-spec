import { createCompositionRuntime } from "./composition-runtime.js";
import type { ViewerIr } from "./viewer-ir.js";

type Data = Record<string, unknown>;
type RequestRef = { kind: "screen" | "flow" | "preview" | "apply"; id: string; flow?: string };
function check(valid: unknown): asserts valid {
  if (!valid) throw new Error("Invalid screen trace");
}
function object(x: unknown): Data {
  check(x && typeof x === "object" && !Array.isArray(x));
  return x as Data;
}
function only(row: Data, ...names: string[]) {
  check(Object.keys(row).every((k) => names.includes(k)));
}
function name(x: unknown) {
  check(typeof x === "string" && x.length > 0);
  return x;
}
function key(x: unknown): string[] {
  check(Array.isArray(x));
  return x.map(name);
}
function response(x: unknown) {
  const data = object(x);
  const kind = data.kind;
  if (kind === "success") {
    only(data, "kind", "result");
    check(Object.hasOwn(data, "result"));
    return { kind, result: data.result } as const;
  }
  if (kind === "failure") {
    only(data, "kind", "code");
    check(data.code === undefined || typeof data.code === "string");
    return { kind, code: data.code } as const;
  }
  only(data, "kind");
  check(kind === "unknown");
  return { kind } as const;
}

// One fresh session per replay. No real requests, payloads or session tokens in the trace.
export function replayScreen(viewer: ViewerIr, input: unknown) {
  check(viewer.format === "viewer-v1");
  const plan = object(input);
  only(plan, "steps", "initial", "observe");
  const { steps, observe = [] } = plan;
  check(Array.isArray(steps) && Array.isArray(observe));
  const rt = createCompositionRuntime(viewer.program, plan.initial === undefined ? {} : object(plan.initial));
  const items = new Map(viewer.items.map((item) => [item.id, item]));
  const flows = new Map(viewer.program.flows);
  const refs = new Map<number, RequestRef[]>();
  function target(row: Data) {
    const item = items.get(name(row.id));
    check(item);
    const k = row.key === undefined ? [] : key(row.key);
    check(k.length === item.keys.length);
    return { item, k };
  }
  const probes = observe.map((raw: unknown) => {
    const row = typeof raw === "string" ? { id: raw } : object(raw);
    only(row, "id", "key", "fields");
    const { item, k } = target(row);
    const b = item.binding;
    const fields = row.fields === undefined ? [] : key(row.fields);
    check(!fields.length || b?.[0] === "number");
    return () => {
      const visible = rt.visible(item.id, k);
      const v =
        visible && !["group", "repeat", "modal", "button"].includes(item.kind)
          ? rt.read(item.id, k)
          : undefined;
      const value = typeof v === "number" || typeof v === "boolean" ? v : null;
      const result = { id: item.id, visible, available: rt.available(item.id, k), value };
      if (b?.[0] !== "number") return result;
      const pair: [string, string] = [k[0], k[1]];
      return {
        ...result,
        draft: rt.get(b[1], pair, b[2]) ?? null,
        applied: rt.applied(b[1], pair) ?? null,
        fields: Object.fromEntries(fields.map((field) => [field, rt.get(b[1], pair, field) ?? null])),
      };
    };
  });
  const capture = () => ({ ...rt.status(), items: probes.map((read) => read()) });
  const initial = capture();
  let after = initial;
  const rows = steps.map((raw: unknown, index) => {
    const step = index + 1;
    const row = object(raw);
    const requests: string[] = [];
    function ref(to: unknown, kind: RequestRef["kind"]) {
      const slot = row.slot === undefined ? 1 : row.slot;
      check(
        typeof to === "number" &&
          Number.isInteger(to) &&
          to < step &&
          typeof slot === "number" &&
          Number.isInteger(slot),
      );
      const r = refs.get(to)?.[slot - 1];
      check(r && r.kind === kind);
      return r;
    }
    function register(request: string, r?: RequestRef) {
      requests.push(request);
      if (r) {
        const list = refs.get(step) ?? [];
        list.push(r);
        refs.set(step, list);
      }
    }
    function action() {
      if (Object.hasOwn(row, "replaceRows")) {
        only(row, "replaceRows", "rows");
        check(Array.isArray(row.rows));
        const field = name(row.replaceRows);
        check(viewer.items.some((item) => item.kind === "repeat" && item.rows === field));
        return rt.replaceRows(field, row.rows.map(object));
      }
      if (Object.hasOwn(row, "send")) {
        only(row, "send", "value", "key", "event");
        const { item, k } = target({ id: row.send, key: row.key });
        const { event, value } = row;
        check(event === undefined || event === "click" || event === "enter" || event === "change");
        check(["button", "text", "checkbox", "number"].includes(item.kind));
        if (item.kind === "button") check(value === undefined && (event === undefined || event === "click"));
        else check(event === "enter" || Object.hasOwn(row, "value"));
        const result = rt.send(item.id, { key: k, event, value });
        if (result && !Array.isArray(result) && typeof result === "object") {
          const b = item.binding;
          check(b);
          if (b[0] === "apply") {
            check(result.id);
            register(result.name, { kind: "apply", id: result.id });
          } else {
            check(b[0] === "input");
            register(result.name, result.id ? { kind: "flow", id: result.id, flow: b[1] } : undefined);
          }
        }
        return result;
      }
      if (Object.hasOwn(row, "respond")) {
        only(row, "respond", "slot", "response");
        return rt.replyScreen(ref(row.respond, "screen").id, response(row.response));
      }
      if (Object.hasOwn(row, "preview")) {
        only(row, "preview");
        const array = name(row.preview);
        register(array, { kind: "preview", id: rt.requestPreview(array) });
        return true;
      }
      if (Object.hasOwn(row, "resolve") || Object.hasOwn(row, "finish")) {
        check(typeof row.ok === "boolean");
        if (Object.hasOwn(row, "resolve")) {
          only(row, "resolve", "ok");
          return rt.resolvePreview(ref(row.resolve, "preview").id, row.ok);
        }
        only(row, "finish", "ok");
        return rt.finishApply(ref(row.finish, "apply").id, row.ok);
      }
      if (Object.hasOwn(row, "set")) {
        only(row, "set", "array", "key", "value");
        const k = key(row.key);
        check(k.length === 2 && (typeof row.value === "number" || typeof row.value === "boolean"));
        rt.setField(name(row.array), [k[0], k[1]], name(row.set), row.value);
        return true;
      }
      const op = Object.hasOwn(row, "input") ? "input" : Object.hasOwn(row, "reply") ? "reply" : "cancel";
      const event = name(row[op]);
      const previous = op === "input" ? undefined : ref(row.to, "flow");
      const flow = name(previous ? previous.flow : row.flow);
      const kind = op === "reply" ? "outcome" : op;
      check(flows.get(flow)?.rules.some((rule) => rule.kind === kind && rule.name === event));
      const data = row.data === undefined ? {} : object(row.data);
      if (op === "input") only(row, "flow", "input", "data");
      else if (op === "reply") only(row, "reply", "to", "data");
      else only(row, "cancel", "to");
      const result =
        op === "input"
          ? rt.input(flow, event, data)
          : op === "reply"
            ? rt.reply(flow, previous!.id, event, data)
            : rt.cancel(flow, previous!.id, event);
      if (result) register(result.name, result.id ? { kind: "flow", flow, id: result.id } : undefined);
      return result;
    }
    try {
      const result = action();
      if (Array.isArray(result)) for (const r of result) register(r.api, { kind: "screen", id: r.id });
      const before = after;
      after = capture();
      return { step, accepted: result !== false, requests, before, after };
    } catch {
      throw new Error("Invalid screen trace at step " + step);
    }
  });
  return { format: "screen-trace-v1" as const, initial, steps: rows };
}
