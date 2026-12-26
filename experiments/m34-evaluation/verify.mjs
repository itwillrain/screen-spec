import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { verifyOperationUnavailable } from "../../packages/core/src/invariant.ts";

const root = process.argv[2];
assert.ok(root, "Pass the checkout to verify");
const { createIrRuntime } = await import(
  pathToFileURL(resolve(root, "packages/core/src/ir-runtime.ts")).href
);
const compiler = resolve(root, "crates/screen-model/target/debug/examples/check_screen");
const compile = (source) =>
  JSON.parse(execFileSync(compiler, ["--ir"], { input: source, encoding: "utf8", stdio: "pipe" }));
const { cases, violations, controls } = JSON.parse(
  readFileSync(new URL("./cases.json", import.meta.url), "utf8"),
);
const ids = ["R1", "R3", "P1", "P2", "U1", "U2"];
assert.deepEqual(
  violations.map(([id]) => id),
  ids,
);
assert.deepEqual(
  cases.filter(([id]) => ids.includes(id)).map(([id]) => id),
  ids,
);
assert.equal(controls.length, 3);
function edit(source, before, after) {
  assert.equal(source.split(before).length, 2, before);
  return source.replace(before, after);
}
const doc = readFileSync(resolve(root, "docs/domain/action-grammar.md"), "utf8").replaceAll("\r\n", "\n");
const cart = doc.split("```screen\n")[1].split("\n```")[0];
const draft = edit(cart, "agreed bool = false", "agreed bool = false\n    routeChecked bool = false");
const form = edit(
  draft,
  "    button next",
  '    checkbox route "搬入経路を確認した" bind routeChecked\n    button next',
);
const source = edit(form, "&& agreed", "&& agreed && routeChecked");
const base = compile(source);
assert.equal(base.version, 1);
const rule = (ir) => ir.rules.find((r) => r.name === "canBuy").expr;
const get = (name) => ["get", name.split(".")];
const action = (ir, name) => ir.actions.find((a) => a.name === name);
const quote = { id: "A", total: 1200 };
const fresh = { id: "B", total: 1800 };
function one(requests, api) {
  assert.equal(requests.length, 1);
  assert.equal(requests[0].api, api);
  return requests[0].id;
}
function settle(rt, requests, result) {
  assert.deepEqual(rt.reply(one(requests, "Store.quote"), { kind: "success", result }), []);
}

// Specialize only the final checkbox predicates. All observations below have
// valid nonempty items, a settled quote and no pending quote/coupon request.
function verify(ir, snapshot, submit) {
  const { state, data } = snapshot;
  assert.ok(data.items.length > 0 && data.items.every((i) => i.quantity >= 1 && i.quantity <= i.limit));
  assert.ok(data.quote);
  const name = submit ? "submitOrder" : "checkout";
  const op = action(ir, name);
  assert.equal(op.from.length, 1);
  assert.deepEqual(op.guard, get("canBuy"));
  const [kind, terms] = rule(ir);
  assert.equal(kind, "and");
  assert.deepEqual(terms.slice(0, 4), [
    ["not", get("items.empty")],
    get("stocked"),
    ["not", get("applyCoupon.pending")],
    get("priced"),
  ]);
  assert.deepEqual(
    ir.rules.filter((r) => r.name !== "canBuy"),
    base.rules.filter((r) => r.name !== "canBuy"),
  );
  const flags = terms.slice(4);
  assert.deepEqual(flags, flags.length === 1 ? [get("agreed")] : [get("agreed"), get("routeChecked")]);
  // The legacy evaluator accepts a single condition. Supply the second
  // conjunct through its external gate only when present in the compiled IR.
  assert.equal(typeof data.agreed, "boolean");
  assert.equal(typeof data.routeChecked, "boolean");
  const externalAvailability = flags.length === 1 || data.routeChecked;
  const report = verifyOperationUnavailable(
    {
      fields: { button: { type: "button", enabledWhen: "fields.agreed == true" } },
      events: { [name]: { from: op.from[0], target: "button", trigger: "click" } },
    },
    name,
    { state, externalAvailability, fields: { agreed: [data.agreed] } },
  );
  assert.ok(report.exhaustive && report.evaluatedInputs === 1 && report.status !== "inconclusive");
  return report;
}

function replay(ir, id) {
  const rt = createIrRuntime(ir, { items: [{ id: "chair", quantity: 2, limit: 3 }] });
  settle(rt, rt.send("CartBody.retry"), quote);
  assert.deepEqual(rt.send("CartBody.consent", { value: true }), []);
  if (id !== "R1") assert.deepEqual(rt.send("CartBody.route", { value: true }), []);
  let order;
  let repriced = false;
  if (id === "R3") {
    settle(rt, rt.send("CartBody.item.quantity", { key: ["chair"], value: 3 }), fresh);
    assert.equal(rt.read("CartBody.route"), true);
  } else if (id !== "R1") {
    assert.deepEqual(rt.send("CartBody.next"), []);
    order = one(rt.send("Review.submit"), "Store.createOrder");
    if (id === "P1") {
      const requests = rt.reply(order, { kind: "failure", code: "PRICE_CHANGED" });
      assert.ok(Array.isArray(requests));
      if (requests.length) {
        settle(rt, requests, fresh);
        repriced = true;
      }
    } else if (id === "P2") assert.deepEqual(rt.reply(order, { kind: "failure" }), []);
    else if (id === "U1") assert.deepEqual(rt.reply(order, { kind: "unknown" }), []);
  }
  const before = rt.snapshot();
  const submit = id === "U2";
  const report = verify(ir, before, submit);
  const decision = rt.send(submit ? "Review.submit" : "CartBody.next");
  const allowed = decision !== false;
  assert.equal(allowed, report.status === "counterexample", id);
  let behavior = allowed;
  if (id === "P1") behavior ||= !repriced || before.data.quote.id !== "B";
  if (id === "U1") behavior ||= before.state !== "checking" || !rt.read("Status.message")?.includes("履歴");
  if (submit && !allowed) {
    assert.deepEqual(rt.reply(order, { kind: "success", result: {} }), []);
    behavior ||= rt.snapshot().state !== "completed";
  }
  if (allowed && !submit) {
    assert.equal(rt.snapshot().state, "reviewing");
    one(rt.send("Review.submit"), "Store.createOrder");
  }
  if (!allowed && ["R3", "P1", "P2"].includes(id)) {
    assert.deepEqual(rt.send("CartBody.consent", { value: true }), []);
    assert.deepEqual(rt.send("CartBody.next"), []);
    const [retry] = rt.send("Review.submit");
    assert.equal(retry.api, "Store.createOrder");
    assert.deepEqual(retry.args, [before.data.quote.id]);
  }
  return {
    allowed,
    behavior,
    state: before.state,
    agreed: before.data.agreed,
    route: before.data.routeChecked,
    quote: before.data.quote.id,
  };
}

// Positive control for R2. A blanket denial cannot satisfy this test.
function backAndReturn(ir) {
  const rt = createIrRuntime(ir, { items: [{ id: "chair", quantity: 2, limit: 3 }] });
  settle(rt, rt.send("CartBody.retry"), quote);
  for (const name of ["consent", "route"]) assert.deepEqual(rt.send("CartBody." + name, { value: true }), []);
  assert.deepEqual(rt.send("CartBody.next"), []);
  assert.deepEqual(rt.send("Review.back"), []);
  assert.equal(rt.read("CartBody.consent"), true);
  assert.equal(rt.read("CartBody.route"), true);
  assert.deepEqual(rt.send("CartBody.next"), []);
  one(rt.send("Review.submit"), "Store.createOrder");
}
function measure(label, ir, expected) {
  backAndReturn(ir);
  const detected = [];
  for (const id of ids) {
    const result = replay(ir, id);
    if (result.behavior) {
      detected.push(id);
      assert.equal(result.allowed, true, "Behavioral failure without an operation counterexample");
      console.log(label, id, result);
    }
  }
  assert.deepEqual(detected, expected, label);
  if (!detected.length) console.log(label, "no counterexamples");
}
measure("base", base, []);
for (const [id, title, before, after] of controls)
  measure(id + " " + title, compile(edit(source, before, after)), []);
for (const [id, title, before, after] of violations) {
  const changed = edit(source, before, after);
  if (id === "U2") {
    const position = changed.indexOf("latest", changed.indexOf("call Store.createOrder"));
    assert.ok(position > 0);
    const lines = changed.slice(0, position).split("\n");
    // The pinned compiler used zero-based line:offset. Current diagnostics use one-based positions.
    const column = lines.at(-1).length;
    const diagnostics = [
      `policy ${lines.length - 1}:${column}`,
      `policy ${lines.length} column ${column + 1}`,
    ];
    let diagnostic;
    assert.throws(
      () => compile(changed),
      (error) => {
        diagnostic = diagnostics.find((message) => String(error.stderr).includes(JSON.stringify(message)));
        return error.status === 1 && diagnostic !== undefined;
      },
    );
    console.log(id, title, diagnostic);
  } else {
    measure(id + " " + title, compile(changed), id === "R3" ? ["R3", "P1"] : [id]);
  }
}
