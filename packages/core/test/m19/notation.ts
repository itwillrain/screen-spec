// M19.5 の比較専用。公開形式でも、任意の TS を実行するローダーでもない。
import { Ajv } from "ajv";
import { parseSync, type ESTree } from "vite";
import { parseYaml } from "../../src/parse.js";
import type { EvaluationInput } from "../../src/evaluate.js";
import { prepareTransition, type TransitionMessage } from "../../src/transition.js";

type Event = {
  kind: "input" | "outcome";
  id: string;
  from: string;
  to: string;
  when?: string;
  set?: Record<string, number | null>;
  copy?: string;
  request?: string;
};
export type Model = { id: string; states: string[]; events: Event[] }[];
const id = { type: "string", pattern: "^[A-Za-z][A-Za-z0-9]*$" };
const valid = new Ajv().compile<Model>({
  type: "array",
  minItems: 1,
  items: {
    type: "object",
    required: ["id", "states", "events"],
    additionalProperties: false,
    properties: {
      id,
      states: { type: "array", items: id, uniqueItems: true, minItems: 1 },
      events: {
        type: "array",
        minItems: 1,
        items: {
          type: "object",
          required: ["id", "kind", "from", "to"],
          additionalProperties: false,
          properties: {
            id,
            kind: { enum: ["input", "outcome"] },
            from: id,
            to: id,
            when: { type: "string", pattern: "^[A-Za-z][A-Za-z0-9]* (==|!=) (true|false|0)$" },
            set: { type: "object", propertyNames: id, additionalProperties: { type: ["number", "null"] } },
            copy: id,
            request: id,
          },
        },
      },
    },
  },
});

function literal(node: ESTree.Node): unknown {
  if (node.type === "Literal") return node.value;
  if (node.type === "ArrayExpression")
    return node.elements.map((x) => {
      if (!x) throw Error("missing literal");
      return literal(x);
    });
  if (node.type === "ObjectExpression") {
    const values: Record<string, unknown> = Object.create(null);
    for (const p of node.properties) {
      if (p.type !== "Property" || p.computed || p.key.type !== "Identifier" || p.kind !== "init")
        throw Error("expected literal property");
      const name = p.key.name;
      if (Object.hasOwn(values, name)) throw Error("duplicate key " + name);
      values[name] = literal(p.value);
    }
    return { ...values };
  }
  throw Error("expected literal");
}
function readTs(text: string) {
  const { program, errors } = parseSync("cases.ts", text);
  const stmt = program.body[0];
  if (errors.length || program.body.length !== 1 || stmt?.type !== "ExportDefaultDeclaration")
    throw Error("expected one default export");
  const value = stmt.declaration;
  return literal(value.type === "TSSatisfiesExpression" ? value.expression : value);
}

function readDsl(text: string) {
  const screens: Model = [];
  for (const [i, line] of text.split("\n").entries()) {
    if (!line.trim()) continue;
    const [kind, id, from, arrow, to, ...rest] = line.trim().split(/\s+/);
    if (kind === "screen") {
      screens.push({ id, states: line.trim().split(/\s+/).slice(2), events: [] });
      continue;
    }
    const screen = screens.at(-1);
    const invalid = () => Error("invalid rule at line " + (i + 1));
    if (!screen || arrow !== "->" || (kind !== "input" && kind !== "outcome")) throw invalid();
    const event: Event = { kind, id, from, to };
    while (rest.length) {
      const key = rest.shift();
      if (!key || Object.hasOwn(event, key)) throw invalid();
      if (key === "when") event.when = rest.splice(0, 3).join(" ");
      else if (key === "set") {
        const set: Record<string, number | null> = Object.create(null);
        while (rest[0]?.includes("=")) {
          const match = /^([a-zA-Z][a-zA-Z0-9]*)=(null|0|[1-9][0-9]*)$/.exec(rest.shift() ?? "");
          if (!match || Object.hasOwn(set, match[1])) throw invalid();
          set[match[1]] = match[2] === "null" ? null : Number(match[2]);
        }
        if (!Object.keys(set).length) throw invalid();
        event.set = { ...set };
      } else if ((key === "copy" || key === "request") && rest.length) event[key] = rest.shift();
      else throw invalid();
    }
    screen.events.push(event);
  }
  return screens;
}
export function readModel(format: "screen" | "yaml" | "ts", text: string): Model {
  const value = { screen: readDsl, yaml: parseYaml, ts: readTs }[format](text);
  if (!valid(value)) throw Error(JSON.stringify(valid.errors));
  const ids = new Set<string>();
  for (const screen of value) {
    if (ids.has(screen.id)) throw Error("duplicate " + screen.id);
    ids.add(screen.id);
    for (const event of screen.events) {
      const at = screen.id + "." + event.id;
      if (ids.has(at)) throw Error("duplicate " + at);
      ids.add(at);
      for (const state of [event.from, event.to])
        if (!screen.states.includes(state)) throw Error(at + " unknown state " + state);
      if (event.copy && event.set && Object.hasOwn(event.set, event.copy))
        throw Error(at + " duplicate assignment " + event.copy);
    }
  }
  return value;
}

export function compile(model: Model) {
  const steps = new Map<string, ReturnType<typeof prepareTransition>>();
  for (const screen of model)
    for (const e of screen.events) {
      // 比較範囲は1操作1遷移。共通の活性条件とM13の規則に変換する。
      const step = prepareTransition(
        {
          fields: { control: { type: "button", enabledWhen: e.when ? "fields." + e.when : undefined } },
          events: { [e.id]: { from: e.from, to: e.to, target: "control" } },
        },
        e.id,
        {
          kind: e.kind,
          set: e.set,
          copy: e.copy ? { [e.copy]: "number" } : undefined,
          request: e.request ? { name: e.request, arguments: {} } : undefined,
        },
      );
      steps.set(screen.id + "." + e.id, step);
    }
  return (screen: string, event: string, current: EvaluationInput, message: TransitionMessage) => {
    const step = steps.get(screen + "." + event);
    if (!step) throw Error("unknown operation");
    return step(current, message);
  };
}
