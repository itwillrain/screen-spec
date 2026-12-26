// Cursor-only index. The Rust model remains the authority for acceptance and diagnostics.
type Token = { name: string; start: number; end: number };
type Local = { symbol: Token; type?: string; from: number; until: number };
type Value = Token & { type?: string; rule?: boolean };
type Block = {
  symbol: Token;
  start: number;
  end: number;
  flow: boolean;
  fields: Value[];
  states: Token[];
  guards: Token[];
  inputs: Token[];
  received: Set<string>;
};
const identifier = (s?: string) => !!s && /^[a-zA-Z_]\w*$/.test(s);
const expression = new Set([
  "when",
  "require",
  "bind",
  "=",
  "!",
  "&&",
  "||",
  "==",
  "!=",
  "<=",
  ">=",
  "<",
  ">",
  "(",
  "=>",
  "in",
  "key",
  "range",
  "..",
  ",",
]);
const nonNames = new Set(["true", "false", "null"]);
const memberStarts = new Set([
  "action",
  "group",
  "modal",
  "button",
  "number",
  "text",
  "checkbox",
  "label",
  "money",
  "repeat",
  "rules",
  "state",
  "draft",
  "data",
  "model",
]);

export class Navigation {
  private blocks: Block[] = [];
  private flags: Value[] = [];
  private parameters = new Map<string, string[]>();
  private tokens: Token[] = [];
  private pairs = new Map<number, number>();
  private states: Token[] = [];
  private values: Value[] = [];
  private models = new Map<string, Value[]>();
  private locals: Local[] = [];
  private sources = new Set<number>();
  private comments: Token[] = [];
  private decl = new Set<number>();
  constructor(
    text: string,
    private readonly actions: Token[],
    recover: boolean,
  ) {
    // Bound the auxiliary index independently of the Rust diagnostic size limit.
    if (text.length > 256 * 1024) return;
    const stack: number[] = [];
    for (const m of text.matchAll(
      /\/\/[^\r\n]*|"(?:\\[^\r\n]|[^"\\\r\n])*"?|->|=>|==|!=|<=|>=|\.\.|\|\||&&|[A-Za-z_]\w*|\d+|\S/g,
    )) {
      const name = m[0],
        tok = { name, start: m.index, end: m.index + name.length };
      if (name.startsWith("//")) {
        this.comments.push(tok);
        continue;
      }
      const i = this.tokens.push(tok) - 1;
      if (name === "(" || name === "{") stack.push(i);
      if (name === ")" || name === "}") {
        const open = stack.pop();
        if (open !== undefined) this.pairs.set(open, i);
      }
    }
    this.components(text);
    if (recover || this.blocks.length) {
      for (let i = 0; i < this.tokens.length; i++) {
        if (
          this.word(i) === "action" &&
          !this.inside(i) &&
          identifier(this.word(i + 1)) &&
          [":", "("].includes(this.word(i + 2))
        )
          actions.push(this.tokens[i + 1]);
      }
    }
    this.index();
  }
  private word(i: number) {
    return this.tokens[i]?.name ?? "";
  }
  private end(i: number) {
    return this.pairs.get(i) ?? this.tokens.length;
  }
  private inside(i: number) {
    return this.blocks.find((b) => b.start < i && i <= b.end);
  }
  private components(text: string) {
    const t = this.tokens;
    for (let i = 0; i < t.length; i++) {
      const flow = this.word(i) === "flow";
      if (!flow && this.word(i) !== "array") continue;
      const start = flow ? i + 2 : i + 8;
      if (!identifier(this.word(i + 1)) || this.word(start) !== "{" || (!flow && this.word(i + 2) !== "key"))
        continue;
      const block: Block = {
        symbol: t[i + 1],
        start,
        end: this.end(start),
        flow,
        fields: [],
        states: [],
        guards: [],
        inputs: [],
        received: new Set(),
      };
      this.blocks.push(block);
      this.decl.add(block.symbol.start);
      let input: Token | undefined;
      for (let j = start + 1; j < block.end; j++) {
        const w = this.word(j);
        if (w === "state" && this.word(j + 1) === "{") {
          const end = this.end(j + 1);
          block.states = t.slice(j + 2, end).filter((v) => identifier(v.name) && v.name !== "initial");
          j = end;
          continue;
        }
        if (w === "rules" && this.word(j + 1) === "{" && identifier(this.word(j + 2)))
          block.guards.push(t[j + 2]);
        if (["input", "outcome", "cancel"].includes(w) && this.word(j + 2) === "from")
          input = w === "input" ? t[j + 1] : undefined;
        if ((w === "request" || w === "start") && input) {
          let args = 0,
            boolean = false;
          for (let k = j + 1; k < block.end && !/[\r\n]/.test(text.slice(t[k - 1].end, t[k].start)); k++) {
            if (this.word(k) === ":") {
              args++;
              boolean = this.word(k + 1) === "bool";
            }
          }
          if (args === 1 && boolean) block.inputs.push(input);
        }
        if (w === "copy")
          for (let k = j + 1; identifier(this.word(k)); k += 2) {
            block.received.add(this.word(k));
            if (this.word(k + 1) !== ",") break;
          }
        if (!/[\r\n]/.test(text.slice(t[j - 1].end, t[j].start)) && j !== start + 1) continue;
        const field = ["draft", "field", "derive"].includes(w) ? j + 1 : j;
        if (!identifier(this.word(field))) continue;
        const op = this.word(field + 1);
        if (op !== ":" && op !== "=" && field === j) continue;
        const type =
          w === "draft"
            ? "draft"
            : w === "derive"
              ? "percent"
              : op === "="
                ? /^[0-9]/.test(this.word(field + 2))
                  ? "count"
                  : "scalar"
                : this.word(field + 2);
        block.fields.push({ ...t[field], type });
        this.decl.add(t[field].start);
      }
      i = block.end;
    }
  }
  private componentChoices(i: number): Token[] | undefined {
    const prev = this.word(i - 1);
    const block = this.inside(i);
    if (block) {
      if (prev === "require") return block.guards;
      if (prev === "->" || prev === "from") return block.states;
      if (prev === "editable" || prev === "if") return block.fields.filter((f) => f.type === "bool");
      if (prev === "when" || (prev === "=" && block.flow))
        return block.fields.filter((f) => f.type === "count");
      if (prev === "set") return block.fields;
      let j = i - 1;
      while (this.word(j) === ",") j -= 2;
      if (["copy", "reset"].includes(this.word(j))) {
        const used = new Set(this.tokens.slice(j + 1, i).map((t) => t.name));
        return block.fields.filter((f) => !used.has(f.name));
      }
      if (this.word(j) === "from") return block.states;
      return block.flow ? [] : block.fields;
    }
    const flows = this.blocks.filter((b) => b.flow),
      arrays = this.blocks.filter((b) => !b.flow);
    const named = (j: number) => this.blocks.find((b) => b.symbol.name === this.word(j));
    if (prev === "." && this.word(i - 2) === "received" && this.word(i - 3) === ".") {
      const flow = named(i - 4);
      if (flow?.flow) return flow.fields.filter((f) => flow.received.has(f.name));
    }
    if (prev === ".") {
      const b = named(i - 2);
      if (b) {
        if (!b.flow) return [{ name: "previewReady", start: -1, end: -1 }];
        if (this.word(i - 3) === "->") return b.inputs;
        if (this.word(i - 3) === "when") return b.guards;
        return [{ name: "received", start: -1, end: -1 }, ...b.guards];
      }
      const local = this.visible(i).find((v) => v.name === this.word(i - 2));
      const array = arrays.find((a) => local?.type === a.symbol.name);
      if (array)
        return array.fields.filter((f) =>
          this.word(i - 3) === "bind" ? f.type === "draft" : ["draft", "percent"].includes(f.type ?? ""),
        );
    }
    if (prev === "(" && this.word(i - 3) === "." && named(i - 4)?.flow) return this.flags;
    if (prev === "apply") return arrays.map((a) => a.symbol);
    if (prev === "display") return this.visible(i);
    if (prev === "->" && this.word(i - 2).startsWith('"'))
      return [...this.actions, ...flows.filter((b) => b.inputs.length).map((b) => b.symbol)];
    if (prev === "in" && this.word(i - 3) === "repeat")
      return this.values.filter((v) => v.type?.endsWith("[]"));
    if (
      prev === "bind" &&
      this.word(i - 4) === "number" &&
      this.visible(i).some((v) => arrays.some((a) => v.type === a.symbol.name))
    )
      return this.visible(i);
    if (["when", "require", "="].includes(prev) && this.word(i + 1) === "." && named(i))
      return this.blocks.map((b) => b.symbol);
    if (prev === "require" || prev === "when")
      return [
        ...this.states,
        ...this.values.filter((v) => v.type === "bool"),
        ...(prev === "when" ? flows : arrays).map((b) => b.symbol),
      ];
    if (prev === "=" && this.word(i - 4) === "label") return [...this.values, ...flows.map((b) => b.symbol)];
  }
  private index() {
    const t = this.tokens;
    const blocks = new Map(this.blocks.map((b) => [b.start, b]));
    for (const b of this.blocks) if (!b.flow) this.values.push({ ...b.symbol, type: b.symbol.name + "[]" });
    for (let i = 0; i < t.length; i++) {
      const block = blocks.get(i);
      if (block) {
        i = block.end;
        continue;
      }
      const kind = this.word(i);
      const brace = kind === "model" ? i + 2 : i + 1;
      if (this.word(brace) !== "{") continue;
      const end = this.end(brace);
      if (kind === "state") {
        for (let j = brace + 1; j < end; j++)
          if (identifier(this.word(j)) && this.word(j) !== "initial") this.states.push(t[j]);
      } else if (kind === "rules") {
        for (let j = brace + 1; j < end; j++)
          if (identifier(this.word(j)) && this.word(j + (this.word(j + 1).startsWith('"') ? 2 : 1)) === "=")
            this.values.push({ ...t[j], type: "bool", rule: true });
      } else if (kind === "model" || kind === "data" || kind === "draft") {
        const fields: Value[] = [];
        for (let j = brace + 1; j < end;) {
          const typeIndex = j + (this.word(j + 1) === ":" ? 2 : 1);
          if (!identifier(this.word(j)) || !identifier(this.word(typeIndex))) {
            j++;
            continue;
          }
          fields.push({ ...t[j], type: this.declaredType(typeIndex) });
          this.decl.add(t[j].start);
          j = typeIndex + 1;
          if (this.word(j) === "[") j += 2;
          if (this.word(j) === "?") j++;
          if (this.word(j) === "=") j += 2;
        }
        if (kind === "draft") this.flags.push(...fields.filter((f) => f.type === "bool"));
        if (kind === "model") this.models.set(this.word(i + 1), fields);
        else this.values.push(...fields);
      }
    }
    for (const v of [...this.values, ...this.states, ...this.actions]) this.decl.add(v.start);
    for (let i = 0; i < t.length; i++) {
      const block = blocks.get(i);
      if (block) {
        i = block.end;
        continue;
      }
      const kind = this.word(i);
      if (kind === "action" && identifier(this.word(i + 1))) {
        const params = i + 2;
        const colon = this.word(params) === "(" ? this.end(params) + 1 : params;
        if (this.word(colon) !== ":") continue;
        this.sources.add(colon);
        let j = colon + 1;
        while (identifier(this.word(j)) && this.word(j + 1) === ",") {
          this.sources.add(j + 1);
          j += 2;
        }
        if (colon === params) continue;
        while (
          j < t.length &&
          this.word(j) !== "{" &&
          this.word(j) !== "}" &&
          !memberStarts.has(this.word(j))
        )
          j++;
        const until = this.word(j) === "{" ? this.end(j) : j;
        const types: string[] = [];
        this.parameters.set(this.word(i + 1), types);
        for (let k = params + 1; k < colon - 1; k++)
          if (this.word(k + 1) === ":") {
            const type = this.declaredType(k + 2);
            types.push(type);
            this.local(k, type, colon, until);
          }
      }
      if (kind === "repeat" && this.word(i + 2) === "in") {
        let j = i + 3;
        while (j < t.length && this.word(j) !== "{" && this.word(j) !== "}") j++;
        if (this.word(j) === "{")
          this.local(i + 1, this.lookup(i + 3)?.type?.replace(/\[\]$/, ""), i + 4, this.end(j));
      }
      if (
        (kind === "all" || kind === "any") &&
        this.word(i - 1) === "." &&
        this.word(i + 1) === "(" &&
        this.word(i + 3) === "=>"
      ) {
        this.local(i + 2, this.typeAt(i - 2)?.replace(/\[\]$/, ""), i + 4, this.end(i + 1));
      }
    }
  }
  private local(i: number, type: string | undefined, from: number, until: number) {
    this.decl.add(this.tokens[i].start);
    this.locals.push({ symbol: this.tokens[i], type, from, until });
  }
  private visible(i: number) {
    return this.locals
      .filter((l) => l.from <= i && i < l.until)
      .reverse()
      .map((l) => ({ ...l.symbol, type: l.type }));
  }
  private lookup(i: number): Value | undefined {
    const name = this.word(i);
    return this.visible(i).find((v) => v.name === name) ?? this.values.find((v) => v.name === name);
  }
  private members(i: number): Value[] {
    let first = i;
    while (this.word(first - 1) === "." && first >= 2) first -= 2;
    const root = this.lookup(first);
    if (!root && i === first && this.actions.some((a) => a.name === this.word(i)))
      return ["pending", "failed"].map((name) => ({ name, type: "bool", start: -1, end: -1 }));
    if (root?.type?.endsWith("[]"))
      return first === i
        ? ["empty", "all", "any"].map((name) => ({ name, type: "bool", start: -1, end: -1 }))
        : [];
    let type = root?.type;
    for (let j = first + 2; type && j <= i; j += 2)
      type = this.models.get(type.replace(/\?$/, ""))?.find((v) => v.name === this.word(j))?.type;
    return type ? (this.models.get(type.replace(/\?$/, "")) ?? []) : [];
  }
  callAt(offset: number) {
    const i = this.tokens.findIndex((t) => t.start <= offset && offset <= t.end && identifier(t.name));
    if (i < 0) return;
    let first = i,
      last = i;
    while (this.word(first - 1) === "." && identifier(this.word(first - 2))) first -= 2;
    while (this.word(last + 1) === "." && identifier(this.word(last + 2))) last += 2;
    if (this.word(first - 1) === "call" && this.word(last + 1) === "(")
      return this.tokens
        .slice(first, last + 1)
        .map((t) => t.name)
        .join("");
  }
  private declaredType(i: number) {
    const array = this.word(i + 1) === "[";
    return this.word(i) + (array ? "[]" : "") + (this.word(i + (array ? 3 : 1)) === "?" ? "?" : "");
  }
  private typeAt(i: number) {
    const word = this.word(i);
    if (word.startsWith('"')) return "string";
    if (/^\d+$/.test(word)) return "int";
    if (["true", "false"].includes(word) || this.states.some((s) => s.name === word)) return "bool";
    return this.word(i - 1) === "."
      ? this.members(i - 2).find((m) => m.name === word)?.type
      : this.lookup(i)?.type;
  }
  private equalityType(i: number) {
    const type = this.typeAt(i)?.replace(/\?$/, "");
    if (type && ["string", "int", "bool"].includes(type)) return type + "?";
  }
  private expected(i: number) {
    // A comparison produces bool, but its operands have their own types.
    const next = this.word(i + 1);
    if (["<", "<=", ">", ">=", "in"].includes(next)) return "int";
    if (next === "==" || next === "!=") {
      let right = i + 2;
      while (this.word(right + 1) === ".") right += 2;
      return this.equalityType(right);
    }
    if (next === ".") return;
    while (this.word(i - 1) === ".") i -= 2;
    const prev = this.word(i - 1);
    if (prev === "bind")
      return new Map([
        ["number", "int"],
        ["text", "string"],
        ["checkbox", "bool"],
      ]).get(this.word(i - 4));
    if (["when", "require", "!", "&&", "||", "=>"].includes(prev)) return "bool";
    if (["<", "<=", ">", ">=", "range", ".."].includes(prev)) return "int";
    if (prev === "in") return this.word(i - 3) === "repeat" ? "array" : "int";
    if (prev === "==" || prev === "!=") return this.equalityType(i - 2);
    if (prev === "=") {
      if (this.word(i - 2).startsWith('"')) {
        if (this.word(i - 4) === "money") return "money";
        if (this.word(i - 4) === "label") return;
        return "bool";
      }
      return this.typeAt(i - 2);
    }
    if (prev === "(" || prev === ",") {
      let j = i - 1,
        arg = 0;
      let depth = 0;
      for (; j >= 0; j--) {
        const token = this.word(j);
        if (token === "{" || token === "}") return;
        if (token === ")") depth++;
        if (token === "(") {
          if (!depth) break;
          depth--;
        }
        if (!depth && token === ",") arg++;
      }
      if (this.word(j) === "(" && ["->", "run"].includes(this.word(j - 2)))
        return this.parameters.get(this.word(j - 1))?.[arg];
    }
  }
  private context(offset: number) {
    if (this.comments.some((t) => t.start <= offset && offset <= t.end)) return;
    const t = this.tokens;
    let i = t.findIndex((v) => v.end > offset || (v.end === offset && identifier(v.name)));
    if (i === -1) i = t.length;
    const current = t[i];
    if (current?.name.startsWith('"') && current.start <= offset && offset < current.end) return;
    let token = current && current.start <= offset && identifier(current.name) ? current : undefined;
    if (current?.end === offset && expression.has(current.name) && !this.decl.has(current.start)) {
      i++;
      token = undefined;
    }
    if (token && this.decl.has(token.start)) return;
    if (token && this.word(i + 1) === "=>") return;
    if (this.word(i - 1) === ":" && !this.sources.has(i - 1)) return;
    const prev = this.word(i - 1);
    const component = this.blocks.length ? this.componentChoices(i) : undefined;
    if (component) return { token, choices: component };
    if (this.sources.has(i - 1)) return { token, choices: this.states };
    if (prev === "->") {
      const action =
        this.word(i - 2).startsWith('"') ||
        (["change", "enter"].includes(this.word(i - 2)) && !this.sources.has(i - 3));
      return { token, choices: action ? this.actions : this.states };
    }
    if (prev === "run") return { token, choices: this.actions };
    if (prev === ".") {
      let root = i - 2;
      while (this.word(root - 1) === ".") root -= 2;
      if (this.word(root - 1) === "call") return;
      const write = this.word(root - 1) === "bind" || this.word(i + 1) === "=";
      return { token, choices: this.members(i - 2), write, i };
    }
    if (prev === "call" || nonNames.has(token?.name ?? "")) return;
    if (prev === "(" && this.word(i - 3) === "action") return;
    if (prev === "," && this.word(i + 1) === ":") return;
    let last = i;
    while (this.word(last + 1) === "." && identifier(this.word(last + 2))) last += 2;
    const assignment = token && this.word(last + 1) === "=";
    if (!expression.has(prev) && !assignment) return;
    const locals = this.visible(i);
    const choices: Value[] = [
      ...locals,
      ...this.values.filter((v) => !(assignment || prev === "bind") || !v.rule),
    ];
    if (!assignment && prev !== "bind") choices.push(...this.states, ...this.actions);
    return { token, choices, i };
  }
  suggestions(offset: number) {
    const ctx = this.context(offset);
    if (!ctx) return [];
    const expected = ctx.i === undefined ? undefined : this.expected(ctx.i);
    const states = new Set(this.states),
      actions = new Set(this.actions);
    const choices = ctx.choices.filter((v: Value) => {
      if (ctx.write && v.name === "id") return false;
      if (!expected) return true;
      const type = states.has(v) ? "bool" : v.type;
      if (expected === "array") return type?.endsWith("[]");
      return type === expected || (expected.endsWith("?") && type === expected.slice(0, -1));
    });
    const unique = new Map(choices.map((x) => [x.name, x]));
    return Array.from(unique.values(), (symbol) => ({
      name: symbol.name,
      kind: actions.has(symbol) ? "action" : states.has(symbol) ? "state" : "value",
    }));
  }
  definition(offset: number) {
    const context = this.context(offset);
    if (!context?.token) return;
    const matches = context.choices.filter((x) => x.name === context.token?.name);
    if (matches.length !== 1 || matches[0].start < 0) return;
    const { start, end } = matches[0];
    return { start, end };
  }
}
