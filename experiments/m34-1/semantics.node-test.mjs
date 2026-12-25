import { execFileSync } from "node:child_process";
import { editor } from "./editor.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const md = readFileSync(new URL("../../docs/domain/action-grammar.md", import.meta.url), "utf8").replaceAll(
  "\r\n",
  "\n",
);
const blocks = (lang) =>
  md
    .split("```" + lang + "\n")
    .slice(1)
    .map((s) => s.split("\n```")[0]);
const [cart, room, stock] = blocks("screen");

// This experiment reads the review grammar only. No application dependencies.
function fail(code, node, previous, details = {}) {
  const offset = node.offset;
  throw Object.assign(new Error(code + " at " + offset + " (" + node.text + ")"), {
    code,
    offset,
    previous: previous?.offset,
    ...details,
  });
}
const grammar = new Map(
  readFileSync(new URL("../../crates/screen-model/src/screen.ebnf", import.meta.url), "utf8")
    .replaceAll("\r\n", "\n")
    .trim()
    .split("\n")
    .map((line) => {
      const [name, rhs] = line.split(" = ");
      return [name, rhs.split(" | ").map((seq) => seq.split(" "))];
    }),
);
const word = /^[A-Za-z_][A-Za-z_0-9]*$/;
const integer = /^(0|[1-9]\d*)$/;
function parse(source) {
  const lex =
    /\s+|\/\/[^\r\n]*|"(?:[^"\\\r\n]|\\["\\nt])*"|[A-Za-z_][A-Za-z_0-9]*|[0-9]+|->|=>|==|!=|<=|>=|\.\.|\|\||&&|[{}(),.:?!<>=[\]]/gy;
  const tokens = [];
  while (lex.lastIndex < source.length) {
    const offset = lex.lastIndex;
    const hit = lex.exec(source);
    if (!hit) fail("syntax", { offset, text: source[offset] });
    if (!/^\s|^\/\//.test(hit[0])) tokens.push({ offset, text: hit[0] });
  }
  // Keep one derivation per end position. This recognizer does not test ambiguity.
  const cache = new Map();
  let far = 0;
  function parseAt(kind, start) {
    const key = kind + ":" + start;
    if (cache.has(key)) return cache.get(key);
    const out = new Map();
    const first = tokens[start];
    far = Math.max(far, start);
    if (grammar.has(kind)) {
      for (const seq of grammar.get(kind)) {
        let paths = new Map([[start, []]]);
        for (const part of seq) {
          const mode = /[?*+]$/.test(part) ? part.at(-1) : "";
          const name = mode ? part.slice(0, -1) : part;
          const next = new Map(mode === "*" || mode === "?" ? paths : []);
          const visit = (nodes, pos) => {
            for (const [end, node] of parseAt(name, pos)) {
              if (!next.has(end)) next.set(end, [...nodes, node]);
            }
          };
          paths.forEach(visit);
          if (mode === "*" || mode === "+") next.forEach(visit);
          paths = next;
          if (!paths.size) break;
        }
        for (const [end, children] of paths) if (!out.has(end)) out.set(end, { kind, ...first, children });
      }
    } else if (first) {
      const t = first.text;
      const match =
        kind === "ID"
          ? word.test(t) && !["true", "false", "null"].includes(t)
          : kind === "NUM"
            ? integer.test(t)
            : kind === "STR"
              ? t.startsWith('"')
              : t === JSON.parse(kind);
      if (match) out.set(start + 1, { kind, ...first, children: [] });
    }
    cache.set(key, out);
    return out;
  }
  return (
    parseAt("screen", 0).get(tokens.length) ??
    fail("syntax", tokens[far] ?? { offset: source.length, text: "EOF" })
  );
}
const all = (n, k) => n?.children.filter((c) => c.kind === k) ?? [];
const get = (n, k) => all(n, k)[0];
const id = (n) => get(n, "ID");
const part = (n) => n.children[0];
const members = (n) => [id(n), ...all(n, "access").map(id)];
const typename = (n) => n.children.map((x) => (x.kind === "array" ? "[]" : x.text)).join("");
const api = new Map([
  ["Store.quote", ["Quote", "CartItem[]", "Coupon?"]],
  ["Store.validateCoupon", ["Coupon", "string"]],
  ["Store.createOrder", ["Receipt", "string"]],
  ["Store.stock", ["int", "string"]],
  ["Lab.setPower", ["bool", "bool"]],
  ["Lab.read", ["Reading"]],
]);
function expect(node, actual, target) {
  if (actual === target) return;
  if (target.endsWith("?") && (actual === "null" || actual === target.slice(0, -1))) return;
  fail("type", node, undefined, { actual, target });
}
function put(table, name, entry) {
  if (table.has(name.text)) fail("duplicate", name, table.get(name.text).node);
  table.set(name.text, { node: name, ...entry });
}
function check(source, root = parse(source)) {
  const declarations = all(root, "member").map(part);
  const of = (k) => declarations.filter((n) => n.kind === k);
  const models = new Map(),
    values = new Map(),
    actions = new Map(),
    states = new Set();
  for (const m of of("model")) put(models, id(m), { fields: new Map() });
  function type(n) {
    if (!models.has(n.text) && !["bool", "string", "money", "int"].includes(n.text)) fail("unknown-type", n);
    return typename(n);
  }
  const literal = (n) =>
    n.text.startsWith('"') ? "string" : integer.test(n.text) ? "int" : n.text === "null" ? "null" : "bool";
  function fields(n, table) {
    for (const f of all(n, "field")) {
      const t = type(get(f, "type"));
      const init = get(get(f, "init"), "literal");
      if (init) expect(init, literal(init), t);
      put(table, id(f), { t, writable: true });
    }
  }
  for (const m of of("model")) fields(m, models.get(id(m).text).fields);
  for (const d of of("data")) fields(d, values);
  for (const s of of("state")) {
    for (const n of [get(s, "entry"), ...all(s, "moreState").map((m) => get(m, "entry"))]) {
      put(values, id(n), { t: "bool" });
      states.add(id(n).text);
    }
  }
  if (
    of("state").length !== 1 ||
    [get(of("state")[0], "entry"), ...all(of("state")[0], "moreState").map((s) => get(s, "entry"))].filter(
      (s) => get(s, "first"),
    ).length !== 1
  )
    fail("initial", of("state")[0] ?? root);
  for (const r of of("rules"))
    for (const rule of all(r, "rule")) put(values, id(rule), { expr: get(rule, "expr") });
  for (const a of of("action")) {
    const h = get(a, "header"),
      p = get(h, "parameters");
    const params = p ? [get(p, "param"), ...all(p, "moreParam").map((m) => get(m, "param"))] : [];
    if (values.has(id(h).text)) fail("duplicate", id(h), values.get(id(h).text).node);
    put(actions, id(h), {
      params: params.map((x) => [id(x), type(get(x, "type"))]),
      asyncCall: !!get(get(a, "body"), "call"),
    });
  }
  function local(env, name, t, writable = false) {
    if (env.has(name.text) || actions.has(name.text))
      fail("shadow", name, (env.get(name.text) ?? actions.get(name.text)).node);
    return new Map(env).set(name.text, { node: name, t, writable });
  }
  function rule(binding) {
    if (binding.busy) fail("cycle", binding.node);
    if (binding.t) return;
    binding.busy = true;
    const facts = new Set();
    binding.t = infer(binding.expr, values, facts);
    binding.facts = facts;
    binding.busy = false;
  }
  function path(n, env, facts, write = false) {
    const [name, ...rest] = members(n);
    const binding = env.get(name.text);
    if (!binding) {
      if (
        !write &&
        actions.get(name.text)?.asyncCall &&
        rest.length === 1 &&
        ["pending", "failed"].includes(rest[0].text)
      )
        return "bool";
      fail("unbound", name);
    }
    rule(binding);
    if (write && (!binding.writable || rest.at(-1)?.text === "id")) fail("readonly", name);
    let t = binding.t;
    if (!write && facts.has(name.text)) t = t.replace(/\?$/, "");
    for (const field of rest) {
      if (t.endsWith("?")) fail("nullable", field);
      if (t.endsWith("[]") && field.text === "empty" && !write) t = "bool";
      else t = models.get(t)?.fields.get(field.text)?.t ?? fail("member", field);
    }
    return t;
  }

  function interval(n, env, facts) {
    for (const bound of all(n, "unary")) expect(bound, infer(bound, env, new Set(facts)), "int");
  }
  // facts represent non-null roots on the true branch only.
  function infer(n, env, facts) {
    const first = part(n);
    const child = (x) => infer(x, env, new Set(facts));
    if (n.kind === "expr" || n.kind === "term") {
      if (n.children.length === 1) return infer(first, env, facts);
      const branches = [first, ...n.children.slice(1).map((t) => t.children[1])];
      const guaranteed = [];
      const shared = new Set(facts);
      for (const branch of branches) {
        const scope = n.kind === "term" ? shared : new Set(facts);
        expect(branch, infer(branch, env, scope), "bool");
        guaranteed.push(scope);
      }
      for (const key of guaranteed[0]) if (guaranteed.every((set) => set.has(key))) facts.add(key);
      return "bool";
    }
    if (n.kind === "comparison") {
      const cmp = get(n, "compare");
      if (!cmp) return infer(first, env, facts);
      const left = child(first),
        op = cmp.text;
      if (op === "in") {
        expect(first, left, "int");
        interval(get(cmp, "interval"), env, facts);
      } else {
        const right = child(get(cmp, "unary"));
        if (op === "==" || op === "!=") {
          if (left === "null" || right === "null") {
            const value = left === "null" ? get(cmp, "unary") : first;
            const p = get(part(value), "path");
            if (op === "!=" && p && members(p).length === 1) facts.add(p.text);
          } else if (
            left.replace(/\?$/, "") !== right.replace(/\?$/, "") ||
            !["int", "bool", "string"].includes(left.replace(/\?$/, ""))
          )
            fail("type", cmp);
        } else {
          expect(first, left, "int");
          expect(cmp, right, "int");
        }
      }
      return "bool";
    }
    if (n.kind === "unary") {
      if (first.text === "!" && first.kind !== "atom") {
        expect(n, child(get(n, "unary")), "bool");
        return "bool";
      }
      return infer(first, env, facts);
    }
    if (first.kind === "literal") return literal(first);
    if (get(n, "expr") && !get(n, "quantifier")) return infer(get(n, "expr"), env, facts);
    const t = path(first, env, facts);
    if (get(n, "quantifier")) {
      if (!t.endsWith("[]")) fail("type", first);
      const nested = local(env, id(n), t.slice(0, -2));
      expect(n, infer(get(n, "expr"), nested, new Set(facts)), "bool");
      return "bool";
    }
    if (!get(first, "access")) for (const key of env.get(first.text)?.facts ?? []) facts.add(key);
    return t;
  }
  for (const binding of values.values()) rule(binding);
  function args(n, types, env, facts) {
    const a = get(n, "args");
    const exprs = a ? [get(a, "expr"), ...all(a, "moreArg").map((x) => get(x, "expr"))] : [];
    if (exprs.length !== types.length) fail("arity", n);
    exprs.forEach((x, i) => expect(x, infer(x, env, new Set(facts)), types[i]));
  }
  function walk(n, env, facts, result) {
    const scoped = new Set(facts);
    const visit = (x, e = env, f = scoped) => walk(x, e, f, result);
    const condition = (x) => expect(x, infer(get(x, "expr"), env, scoped), "bool");
    switch (n.kind) {
      case "children":
      case "screen": {
        const fields = new Map();
        const views = n.kind === "screen" ? of("view") : all(n, "view");
        for (const view of views) {
          const item = part(view);
          if (item.kind !== "repeat") put(fields, id(item), {});
          visit(item);
        }
        return;
      }
      case "action": {
        const h = get(n, "header");
        const src = get(h, "sources");
        for (const s of [id(src), ...all(src, "moreSource").map(id)])
          if (!states.has(s.text)) fail("state", s);
        for (const [param, t] of actions.get(id(h).text).params) env = local(env, param, t, true);
        if (get(n, "guard")) condition(get(n, "guard"));
        visit(get(n, "body") ?? get(n, "transition"));
        return;
      }
      case "transition":
        if (!states.has(id(n).text)) fail("state", id(n));
        return;
      case "invoke": {
        const op = actions.get(id(n).text);
        if (!op) fail("action", id(n));
        args(
          get(n, "actual") ?? n,
          op.params.map((p) => p[1]),
          env,
          scoped,
        );
        return;
      }
      case "repeat": {
        const list = get(n, "path");
        const t = path(list, env, scoped);
        if (!t.endsWith("[]")) fail("type", list);
        const inner = local(env, id(n), t.slice(0, -2), true);
        const rowKey = get(n, "rowKey");
        const seen = new Set();
        for (const key of [get(rowKey, "path"), ...all(rowKey, "keyPart").map((k) => get(k, "path"))]) {
          const [owner, column, ...extra] = members(key);
          if (owner.text !== id(n).text || !column || extra.length || seen.has(column.text)) fail("key", key);
          expect(key, path(key, inner, scoped), "string");
          seen.add(column.text);
        }
        visit(get(n, "children"), inner);
        return;
      }
      case "call": {
        const name = members(get(n, "path"))
          .map((x) => x.text)
          .join(".");
        const sig = api.get(name) ?? fail("api", n);
        args(n, sig.slice(1), env, scoped);
        const key = get(get(get(n, "policy"), "scope"), "path");
        if (key && (path(key, env, scoped) !== "string" || members(key).at(-1).text !== "id"))
          fail("key", key);
        for (const clause of n.children.slice(n.children.indexOf(get(n, "policy")) + 1)) {
          walk(clause, env, new Set(), clause.kind === "success" ? sig[0] : undefined);
        }
        return;
      }
      case "success": {
        const nested = local(env, { text: "result", offset: n.offset }, result);
        visit(get(n, "outcome"), nested);
        return;
      }
      case "body":
      case "effects":
        for (const statement of n.children) {
          visit(statement);
          if (statement.kind === "effect") scoped.clear();
        }
        return;
      case "effect":
        if (get(n, "path")) {
          const t = path(get(n, "path"), env, scoped, true);
          expect(n, infer(get(n, "expr"), env, scoped), t);
        } else if (get(n, "invoke")) visit(get(n, "invoke"));
        return;
      case "input": {
        const types = new Map([
          ["number", "int"],
          ["text", "string"],
          ["checkbox", "bool"],
        ]);
        expect(n, path(get(n, "path"), env, scoped, true), types.get(n.text));
        break;
      }
      case "option":
        if (get(n, "interval")) interval(get(n, "interval"), env, scoped);
        break;
    }
    if (get(n, "visible")) condition(get(n, "visible"));
    if (n.kind === "display") expect(n, infer(get(n, "expr"), env, new Set(scoped)), "money");
    if (n.kind === "value") infer(get(n, "expr"), env, new Set(scoped));
    for (const c of n.children) if (!["expr", "visible", "interval", "path"].includes(c.kind)) visit(c);
  }
  walk(root, values, new Set());
  for (const d of of("action")) walk(d, values, new Set());
}

for (const source of [cart, room, stock]) test(source.split(" ")[1], () => check(source));
const mutations = [
  [cart, "quote Quote?", "quote Quote?\n    result bool", "shadow"],
  [cart, "quote != null && !recalculate.pending", 'quote != null && quote.id != "" || quote != null'],
  [cart, "agreed bool = false", "agreed bool = false\n    applyCoupon bool", "duplicate"],

  [cart, "agreed = false", "agreed = 1", "type"],
  [cart, "!items.empty", "!items.empty && next", "unbound"],
  [cart, "i.quantity in 1..i.limit", "i.id", "type"],
  [cart, "initial ready", "ready", "initial"],
  [cart, "initial ready, reviewing", "initial ready, initial reviewing", "initial"],

  [room, "reading = result", 'reading = result\n        show "ok"'],
  [room, 'failure { show "状態を取得できませんでした" }', "failure { reading = result }", "unbound"],
  [cart, "!items.empty", "!items.empty && quote != null"],
  [cart, "Store.quote(items, coupon)", "Store.quote(items, agreed)", "type"],
  [cart, "code string =", "code int =", "type"],
  [cart, "require canBuy {", "require canBuy {\n    quote = null", "nullable"],
  [cart, "unknown -> checking", "unknown -> badState", "state"],
  [cart, "code string =", "canBuy string =", "duplicate"],
  [cart, "button next", "button apply", "duplicate"],
  [cart, "quote = result", "quote = result\n        agreed = result", "type"],
  [cart, "quantity int", "quantity int\n    quantity int", "duplicate"],
  [cart, "when priced", "when ready", "nullable"],
  [cart, "require canBuy {", "require agreed {", "nullable"],
  [cart, "quote != null && !recalculate.pending", 'quote != null && quote.id != ""'],
  [cart, "quote != null && !recalculate.pending", 'quote != null || quote.id != ""', "nullable"],
  [cart, "quote != null && !recalculate.pending", "quote != null || agreed", "nullable"],
  [cart, "!items.empty", "!items", "type"],
  [cart, "agreed bool = false", "agreed bool = 0", "type"],
  [cart, "coupon Coupon?", "coupon Missing?", "unknown-type"],
  [cart, "agreed bool", "code bool", "duplicate"],
  [cart, "1..item.limit", "1..item.id", "type"],
  [cart, "item.limit", "item.limt", "member"],
  [cart, "-> checkout", "-> checout", "action"],
  [cart, "-> reviewing", "-> reviewng", "state"],
  [cart, "quote = result", "coupon = result", "type"],
  [cart, "quote = null", "agreed = null", "type"],
  [cart, "agreed = false", "priced = false", "readonly"],
  [cart, "agreed = false", "quote = result", "unbound"],
  [cart, "!items.empty", "i.quantity == 0", "unbound"],
  [cart, "!items.empty", "item.quantity == 0", "unbound"],
  [cart, "!items.empty", "canBuy", "cycle"],
  [cart, "!items.empty", "!items.any(i => i.quantity == 0)"],
  [cart, "items.all(i => i.quantity", "items.all(agreed => agreed.quantity", "shadow"],
  [cart, "!items.empty", "!items.empty || false && true", "nullable"],
  [cart, "!items.empty", "(!items.empty || false && true)"],
  [cart, "code string =", "ready string =", "duplicate"],
  [cart, "quote.total when priced", "quote.total when priced && quote.total > 0", "type"],
  [cart, "Store.createOrder(quote.id)", "Store.createOrder(quote.total)", "type"],
  [room, "reading.temperature when reading != null", "reading.temperature", "nullable"],
  [room, "Lab.setPower(true)", "Lab.setPower(1)", "type"],
  [room, "reading = result", "reading = null"],
  [room, "!refreshReading.pending", "!power.pending", "unbound"],
  [stock, "refreshStock(item)", "refreshStock(item.id)", "type"],
  [stock, "refreshStock(item)", "refreshStock", "arity"],
  [stock, "item.stock = result", "item.id = result", "readonly"],
  [stock, "key item.id\n      success", "key item.stock\n      success", "key"],
  [stock, "label count", "label item"],
  [stock, "refreshStock(item: Product)", "refreshStock(items: Product)", "shadow"],
  [cart, 'require code != ""', "require code == 0", "type"],
  [cart, 'require code != ""', "require code == 0 == true", "syntax"],
];
for (const [source, from, to, code] of mutations)
  test(from + " / " + to, () => {
    const changed = source.replace(from, to);
    assert.notEqual(changed, source);
    if (process.env.SCREEN_SPEC_RUST_CHECK) {
      const actual = execFileSync(process.env.SCREEN_SPEC_RUST_CHECK, {
        input: changed,
        encoding: "utf8",
      }).split(" ")[0];
      assert.equal(actual, code ?? "accept");
    }
    if (code)
      assert.throws(
        () => check(changed),
        (error) => error.code === code && Number.isInteger(error.offset),
      );
    else check(changed);
  });

test("diagnostic uses the original UTF-16 offset across emoji and CRLF", () => {
  const source = cart
    .replace("ショッピングカート", "🪑")
    .replaceAll("\n", "\r\n")
    .replace("item.limit", "item.limt");
  assert.throws(
    () => check(source),
    (e) => e.code === "member" && e.offset === source.indexOf("limt"),
  );
});
test("duplicate names keep both locations", () => {
  const source = cart.replace("agreed bool", "code bool");
  assert.throws(
    () => check(source),
    (e) =>
      e.code === "duplicate" &&
      e.offset === source.indexOf("code bool") &&
      e.previous === source.indexOf("code string ="),
  );
});

const syntaxCases = [
  [true, stock],
  [true, stock.replace("latest key", "reject key")],
  [true, stock.replace("latest key item.id", "latest")],
  [false, stock.replace("latest key item.id", "latest key")],
  [false, stock.replace("latest key item.id", "key item.id latest")],
  [false, stock.replace("latest key item.id", "latest key item.id key item.id")],
  [false, stock.replace("refreshStock(item)", "refreshStock(item,)")],
  [false, stock.replace("item: Product", "item:")],
  [true, cart],
  [true, room],
  [true, cart.replace('button apply "適用"', 'button apply "適用🪑"').replaceAll("\n", "\r\n")],
  [true, room.replace("reading.temperature", "reading.pending")],
  [false, room.replace("model Reading", "model null")],
  [false, room.replace("Lab.setPower(true)", "Lab.setPower(true,)")],
  [false, cart.replace("concurrency latest", "concurrency latest concurrency reject")],
  [false, cart.replace('failure { show "金額を再計算してください" }', "")],
  [true, cart.replaceAll("item.quantity", "item.state")],
  [true, cart.replace("require canBuy", "require (canBuy || false) && true")],
  [true, cart.replace("items CartItem[]", "items CartItem[] // 商品一覧")],
  [false, cart.replace("concurrency latest", "")],
  [false, cart.replace("concurrency latest", "concurrency once")],
  [false, cart.replace("call Store.quote", "call latest Store.quote")],
  [false, cart.replace("pending -> ordering", "pending = ordering")],
  [false, cart.replace("success -> completed", 'success -> show "完了"')],
  [false, cart.replace("unknown -> checking", "unknown -> checking unknown -> ready")],
  [false, cart.replace("failure PRICE_CHANGED", "failure -> ready failure PRICE_CHANGED")],
  [false, cart.replace('require code != ""', 'require code = ""')],
  [false, cart.replace("ready -> reviewing", "ready ->")],
  [false, room.replace("ready, checking {", "ready, {")],
  [false, room.slice(0, -1)],
];

for (const [i, [valid, source]] of syntaxCases.entries())
  test("syntax " + (i + 1), () => {
    if (valid) parse(source);
    else assert.throws(() => parse(source), { code: "syntax" });
  });

const open = (source) => editor(source, parse, check);
const labelEdit = { kind: "label", id: "CartBody.next", value: '確認 "🪑"' };
const two = cart.replace("button next", 'button other "購入手続きへ" -> checkout\n    button next');
const title = 'button next "購入手続きへ"';
const change = (doc, op) => doc.apply(doc.preview(op));
for (const [i, src] of [cart, room, stock, two.replaceAll("\n", "\r\n")].entries()) {
  test("lossless CST " + i, () => {
    const d = open(src);
    assert.deepEqual(d.diagnostics, []);
    assert.equal(d.print(), src);
    assert.equal(open(d.format()).format(), d.format());
    check(d.format());
  });
}
test("GUI / source / undo / redo", () => {
  const source = two.replace("-> checkout\n\n", "-> checkout // 🪑\n\n").replaceAll("\n", "\r\n");
  const d = open(source);
  const proposal = d.preview(labelEdit);
  assert.equal(d.print(), source);
  d.apply(proposal);
  const changed = source.replace(title, "button next " + JSON.stringify(labelEdit.value));
  assert.equal(d.print(), changed);
  assert.equal(d.fields.get(labelEdit.id).label, labelEdit.value);
  d.undo();
  assert.equal(d.print(), source);
  assert.throws(() => d.apply(proposal), /stale/);
  d.redo();
  assert.equal(d.print(), changed);
  d.replace(source.replace(title, 'button next "コードから"'));
  assert.equal(d.fields.get(labelEdit.id).label, "コードから");
  assert.throws(() => d.apply(proposal), /stale/);
});
test("a preview belongs to exactly one editor", () => {
  const d = open(cart);
  assert.throws(() => d.apply(open(cart).preview(labelEdit)), /stale/);
});
test("shared rule exposes both actions and all buttons", () => {
  const sample = two.replace("agreed bool = false", "agreed bool = false\n    verified bool = false");
  const d = open(sample);
  const op = { kind: "condition", id: "canBuy", value: "verified" };
  const plan = d.preview(op);
  assert.deepEqual(plan.actions, ["checkout", "submitOrder"]);
  assert.deepEqual(plan.buttons, ["CartBody.next", "CartBody.other", "Review.submit"]);
  d.apply(plan);
  assert.match(d.print(), /&& agreed && verified/);
  d.undo();
  assert.equal(d.print(), sample);
  assert.throws(() => d.preview({ ...op, value: "code" }));
  assert.throws(() => d.preview({ ...op, value: "agreed\n bad = true" }));
  assert.throws(() => d.preview({ ...op, id: "stocked" }), /readonly/);
});
test("move siblings with inline comments, preserve action", () => {
  const d = open(two.replace("-> checkout\n", "-> checkout // 説明\n"));
  change(d, { kind: "swap", id: "CartBody.other", with: "CartBody.next" });
  assert.ok(d.print().indexOf(title) < d.print().indexOf("button other"));
  assert.match(d.print(), /other .*checkout \/\/ 説明/);
  assert.equal(d.fields.get("CartBody.other").action, "checkout");
});
test("stop at detached comment", () => {
  const d = open(two.replace(title, "// 見出し\n    " + title));
  assert.throws(() => d.preview({ kind: "swap", id: "CartBody.other", with: "CartBody.next" }));
});
test("format explicitly without touching strings or comments", () => {
  const s = cart
    .replace(title + " -> checkout", 'button   next  "a   -> b"->checkout   // そのまま  ')
    .replace("    button   next", "\tbutton   next")
    .replaceAll("\n", "\r\n");
  const d = open(s);
  assert.equal(d.print(), s);
  const f = d.format();
  assert.ok(f.includes('    button next "a   -> b" -> checkout // そのまま  \r\n'));
  assert.equal(open(f).format(), f);
  assert.ok(!/(?<!\r)\n/.test(f));
});
test("isolate malformed lines; recover, edit elsewhere, repair", () => {
  const s = cart.replace(title + " -> checkout", 'button next "未完');
  const d = open(s);
  assert.equal(d.print(), s);
  assert.equal(d.diagnostics[0].code, "syntax");
  assert.equal(d.fields.get("CartBody.retry").action, "recalculate");
  assert.throws(() => d.preview(labelEdit));
  assert.throws(() => d.format());
  change(d, { kind: "label", id: "CartBody.apply", value: "変更しました" });
  assert.equal(d.print(), s.replace('"適用"', '"変更しました"'));
  assert.equal(d.diagnostics[0].start, d.print().indexOf("button next"));
  d.replace(cart);
  assert.deepEqual(d.diagnostics, []);
});
test("unfinished rule keeps following declarations", () => {
  const d = open(cart.replace("&& agreed", "&&"));
  assert.ok(d.diagnostics.length);
  assert.equal(d.fields.get("Review.submit").action, "submitOrder");
  assert.equal(d.print(), cart.replace("&& agreed", "&&"));
});
test("unbalanced braces prohibit edits", () => {
  const d = open(cart.slice(0, -1));
  assert.equal(d.diagnostics[0].code, "syntax");
  assert.throws(() => d.preview(labelEdit));
});
test("source ranges, suggested action and related declaration", () => {
  const bad = cart
    .replace(title, title.replace("購入手続きへ", "🪑"))
    .replace("-> checkout", "-> checout")
    .replaceAll("\n", "\r\n");
  const err = open(bad).diagnostics[0];
  assert.equal(bad.slice(err.start, err.end), "checout");
  assert.equal(err.character, bad.slice(0, err.start).split("\n").at(-1).length);
  assert.match(err.message, /checkout/);
  const dup = open(two.replace("button other", "button next"));
  assert.equal(dup.diagnostics[0].code, "duplicate");
  assert.ok(dup.diagnostics[0].related < dup.diagnostics[0].start);
  assert.throws(() => dup.preview(labelEdit));
});

test("cancel and unsupported operations are non-destructive", () => {
  const d = open(cart);
  const plan = d.preview(labelEdit);
  d.cancel(plan);
  assert.throws(() => d.apply(plan), /stale/);
  assert.throws(() => d.preview({ ...labelEdit, id: "Review.unknown" }));
  assert.throws(() => d.preview({ ...labelEdit, value: "\u0000" }));
  assert.equal(d.print(), cart);
});
test("two independent damaged lines remain byte-identical", () => {
  const s = cart
    .replace(title + " -> checkout", 'button next "未完')
    .replace('button apply "適用" -> applyCoupon', 'button apply "未完');
  const d = open(s);
  assert.equal(d.diagnostics.length, 2);
  assert.equal(d.print(), s);
  change(d, { ...labelEdit, id: "Review.submit" });
  assert.equal(d.print(), s.replace('"注文を確定"', JSON.stringify(labelEdit.value)));
});
test("related scope names and line endings survive a move", () => {
  const d = open(two.replaceAll("\n", "\r\n"));
  change(d, { kind: "swap", id: "CartBody.other", with: "CartBody.next" });
  assert.ok(!/(?<!\r)\n/.test(d.print()));
  d.undo();
  assert.equal(d.print(), two.replaceAll("\n", "\r\n"));
});
test("unsafe duplicate hidden by recovery is not editable", () => {
  const d = open(two.replace('button other "購入手続きへ" -> checkout', 'button next "未完'));
  assert.throws(() => d.preview(labelEdit));
});

test("expected and actual type are shown to the author", () => {
  const d = open(room.replace("Lab.setPower(true)", "Lab.setPower(1)"));
  assert.match(d.diagnostics[0].message, /bool.*int/);
});
test("refuse unresolved source after two restores and a fresh edit", () => {
  const d = open(cart);
  const p = d.preview(labelEdit);
  change(d, { ...labelEdit, value: "仮" });
  d.undo();
  d.redo();
  d.replace(cart);
  assert.throws(() => d.apply(p), /stale/);
});
test("format preserves the meaning of comments and multi-line button edits", () => {
  const s = two
    .replace(title, 'button next\n      "購入手続きへ"')
    .replace("  state {", "  // 🪑  状態\n  state {");
  const d = open(s);
  assert.deepEqual(d.diagnostics, []);
  change(d, labelEdit);
  assert.equal(
    d.print(),
    s.replace('next\n      "購入手続きへ"', "next\n      " + JSON.stringify(labelEdit.value)),
  );
  assert.ok(d.format().includes("// 🪑  状態"));
});

if (process.env.SCREEN_SPEC_EDIT_BENCH === "1") {
  const positional = process.env.SCREEN_SPEC_EDIT_MODE === "range";
  const initial = (text) => {
    if (!positional) return open(text);
    check(text);
    const match = /^ *button next ("[^"]+")/dm.exec(text);
    return { text, range: match.indices[1] };
  };
  const update = (d, value) => {
    if (!positional) {
      change(d, { ...labelEdit, value });
      return d;
    }
    const [start, end] = d.range;
    return initial(d.text.slice(0, start) + JSON.stringify(value) + d.text.slice(end));
  };
  const read = (d) => (positional ? d.text : d.print());
  const measure = (fn) => {
    const start = performance.now();
    const result = fn();
    return [result, performance.now() - start];
  };
  const starts = [],
    updates = [];
  for (let i = 0; i < 45; i++) {
    const [doc, ms] = measure(() => initial(cart));
    const [edited, latency] = measure(() => update(doc, "確認"));
    assert.equal(read(edited), cart.replace(title, 'button next "確認"'));
    if (i >= 5) {
      starts.push(ms);
      updates.push(latency);
    }
  }
  function p95(list) {
    return list.sort((a, b) => a - b)[Math.ceil(list.length * 0.95) - 1];
  }
  console.log(
    JSON.stringify({
      mode: positional ? "range" : "CST",
      start: p95(starts),
      update: p95(updates),
      maxKiB: process.resourceUsage().maxRSS,
    }),
  );
}

test("safe label changes reuse grammar structure and match full parsing", () => {
  let calls = 0;
  const d = editor(
    two,
    (src) => {
      calls++;
      return parse(src);
    },
    check,
  );
  for (const value of ["短", 'long 🪑 "quote"', "// {} \n \\ \t", ""]) {
    const before = calls;
    change(d, { ...labelEdit, value });
    change(d, { ...labelEdit, id: "Review.submit", value: "次" + value });
    assert.equal(calls, before);
    const baseline = open(d.print());
    assert.deepEqual(d.fields, baseline.fields);
    assert.deepEqual(d.diagnostics, baseline.diagnostics);
    assert.equal(baseline.format(), d.format());
  }
  assert.equal(calls, 5); // initial parse plus four explicit format checks
  assert.throws(() => d.preview({ ...labelEdit, value: "\ud800" }));
});

test("FORMS: distinguish cart and confirmation totals with the same label", () => {
  const d = open(cart);
  assert.deepEqual(
    [...d.fields].filter(([, f]) => f.label === "合計").map(([key]) => key),
    ["CartBody.total", "Review.amount"],
  );
  change(d, { kind: "label", id: "Review.amount", value: "お支払い合計" });
  assert.equal(d.print(), cart.replace('amount "合計"', 'amount "お支払い合計"'));
  assert.equal(open(d.print()).fields.get("CartBody.total").label, "合計");
  d.undo();
  assert.equal(d.print(), cart);
});

test("FORMS: add a visible ordering message without changing transitions", () => {
  const d = open(cart);
  const added = '  label progress "注文を送信しています" when ordering\n';
  d.replace(cart.replace("  label done", added + "  label done"));
  assert.deepEqual(d.diagnostics, []);
  assert.equal(d.fields.get("progress").label, "注文を送信しています");
  assert.equal(d.print().replace(added, ""), cart);
});

const routeDraft = cart.replace("agreed bool = false", "agreed bool = false\n    routeChecked bool = false");
const routeInput = '    checkbox route "搬入経路を確認した" bind routeChecked\n';
const withRoute = routeDraft.replace("    button next", routeInput + "    button next");
const routeCondition = { kind: "condition", id: "canBuy", value: "routeChecked" };
test("FORMS: a type-correct partial change can leave checkout unreachable or unguarded", () => {
  const noInput = open(routeDraft);
  change(noInput, routeCondition);
  assert.deepEqual(noInput.diagnostics, []);
  assert.match(noInput.print(), /&& agreed && routeChecked/);
  assert.doesNotMatch(noInput.print(), /bind routeChecked|routeChecked = true/);
  const noGuard = open(withRoute);
  assert.deepEqual(noGuard.diagnostics, []);
  assert.ok(noGuard.fields.has("CartBody.route"));
  assert.doesNotMatch(noGuard.print(), /&& routeChecked/);
});
test("FORMS: adding one purchase requirement touches three sites and both original buttons", () => {
  const d = open(withRoute);
  const plan = d.preview(routeCondition);
  assert.deepEqual(plan.buttons, ["CartBody.next", "Review.submit"]);
  assert.deepEqual(plan.actions, ["checkout", "submitOrder"]);
  d.apply(plan);
  const result = d.print();
  assert.equal(result, withRoute.replace("&& agreed", "&& agreed && routeChecked"));
  assert.deepEqual(open(result).diagnostics, []);
  assert.equal(result.split("require canBuy").length - 1, 2);
  assert.equal(
    result
      .replace(" && routeChecked", "")
      .replace(routeInput, "")
      .replace("\n    routeChecked bool = false", ""),
    cart,
  );
  d.undo();
  assert.equal(d.print(), withRoute);
});
test("FORMS: distinguish a replacement coupon draft from the applied coupon", () => {
  assert.match(cart, /text couponCode .* bind code /);
  assert.match(cart, /Store\.quote\(items, coupon\)/);
  assert.match(cart, /failure \{ show "クーポンを確認してください" \}/);
  const rules = cart.slice(cart.indexOf("rules {"), cart.indexOf("group CartBody"));
  assert.match(rules, /!applyCoupon.pending/);
  assert.doesNotMatch(rules, /\b(code|coupon)\b/);
});

// Shared acceptance cases for the first Rust comparison. Keep expected outcomes independent.
const handoff = JSON.parse(readFileSync(new URL("./handoff.json", import.meta.url), "utf8"));
for (const { name, screen, edits, expected, at } of handoff) {
  test("handoff / " + name, () => {
    let source = new Map([
      ["Cart", cart],
      ["Room", room],
      ["Stock", stock],
    ]).get(screen);
    for (const [before, after] of edits) {
      assert.equal(source.split(before).length, 2, before);
      source = source.replace(before, () => after);
    }
    if (expected === "accept") {
      check(source);
      return;
    }
    if (expected === "syntax") {
      assert.throws(() => parse(source), { code: "syntax" });
      return;
    }
    const root = parse(source);
    assert.throws(
      () => check(source, root),
      (error) => {
        assert.equal(error.code, expected);
        assert.ok(at && source.startsWith(at, error.offset), source.slice(error.offset, error.offset + 30));
        return true;
      },
    );
  });
}
test("row identity keeps distinct ordered columns", () => {
  const src =
    'screen Grid "表" { state { initial ok } model Row { member string week string } data { rows Row[] } repeat row in rows key (row.member, row.week) { label title "週" = row.week } }';
  check(src);
  assert.throws(() => check(src.replace("row.member, row.week", "row.week, row.week")), { code: "key" });
  assert.throws(() => check(src.replace("row.member, row.week", "row.week")), { code: "syntax" });
});
