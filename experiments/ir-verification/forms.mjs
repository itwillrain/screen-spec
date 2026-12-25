import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compareIr, verifyIr } from "../../packages/core/src/verify-ir.ts";
import { createCompiledRuntime } from "../../packages/core/src/compiled-runtime.ts";
import { checkRecovery } from "./recovery.mjs";
import { cartSource, compile } from "./compile.mjs";
const { cases, violations, controls } = JSON.parse(
  readFileSync(process.argv[2] ?? "experiments/m34-evaluation/cases.json", "utf8"),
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
const cart = cartSource();
const draft = edit(cart, "agreed bool = false", "agreed bool = false\n    routeChecked bool = false");
const form = edit(
  draft,
  "    button next",
  '    checkbox route "搬入経路を確認した" bind routeChecked\n    button next',
);
const source = edit(form, "&& agreed", "&& agreed && routeChecked");
function selectChair(ir) {
  const list = createCompiledRuntime(ir, {
    products: [
      { id: "desk", quantity: 1, limit: 1 },
      { id: "chair", quantity: 1, limit: 3 },
    ],
  });
  const key = ["chair"];
  assert.deepEqual(list.send("product.quantity", { key, value: 2 }), []);
  assert.deepEqual(list.send("product.add", { key }), []);
  return { items: [list.snapshot().data.selected] };
}
const catalog = readFileSync(new URL("./catalog.screen", import.meta.url), "utf8");
const initial = selectChair(compile(catalog));
assert.deepEqual(initial, { items: [{ id: "chair", quantity: 2, limit: 3 }] });
const next = { send: "CartBody.next" };
const submit = { send: "Review.submit" };
const success = (request, id, total) => ({ request, reply: { kind: "success", result: { id, total } } });
const consent = { send: "CartBody.consent", input: { value: true } };
const price = [{ send: "CartBody.retry" }, success(0, "A", 1200), consent];
const ready = [...price, { send: "CartBody.route", input: { value: true } }];
const order = [...ready, next, submit];
const scenarios = {
  R1: [...price, next],
  R3: [
    ...ready,
    { send: "CartBody.item.quantity", input: { key: ["chair"], value: 3 } },
    success(4, "B", 1800),
    next,
  ],
  P1: [
    ...order,
    { request: 5, reply: { kind: "failure", code: "PRICE_CHANGED" } },
    success(6, "B", 1800),
    next,
  ],
  P2: [...order, { request: 5, reply: { kind: "failure" } }, next],
  U1: [...order, { request: 5, reply: { kind: "unknown" } }, next],
  U2: [...order, submit],
};
const baseline = compile(source);
function run(label, ir, expected) {
  const found = [];
  const differences = [];
  for (const id of ids) {
    const sequence = scenarios[id];
    const steps = sequence.map((step) => [step]);
    const delta = compareIr(baseline, ir, { initial, steps });
    assert.notEqual(delta.status, "inconclusive", JSON.stringify(delta));
    if (delta.status === "changed") {
      differences.push([id, delta.path.length]);
      console.log("DIFF", label, id, delta.path.length, delta.changes.join(","));
    }
    const report = verifyIr(ir, {
      initial,
      steps,
      check(trace) {
        const last = trace.at(-1);
        if (trace.length === sequence.length) return !last.accepted;
        if (!last.accepted) return false;
        if (trace.length === 6 && sequence[5] === submit)
          return last.requests.length === 1 && last.requests[0] === "Store.createOrder";
        if (id === "P1" && trace.length === 7)
          return last.requests.length === 1 && last.requests[0] === "Store.quote";
        return undefined;
      },
    });
    if (report.status === "counterexample") {
      found.push(id);
      const last = report.trace.at(-1);
      assert.ok(last.accepted);
      console.log(
        label,
        id,
        report.trace.map((t) => t.step.send ?? t.step.reply.kind),
        last.state,
        last.requests,
      );
    } else assert.equal(report.status, "verified", JSON.stringify(report));
  }
  assert.deepEqual(found, expected, label);
  // R3 sets consent on the first quote, before any user interaction with it.
  // All six traces diverge, but only two violate the selected end conditions.
  const expectedDiff =
    label === "R3" ? ids.map((id) => [id, 1]) : expected.map((id) => [id, id === "R1" ? 4 : 7]);
  assert.deepEqual(differences, expectedDiff, label);
}
assert.deepEqual(checkRecovery(baseline, initial, cases), []);
const lostQuantity = compile(edit(catalog, "selected = product", "product.quantity = 1 selected = product"));
assert.deepEqual(
  checkRecovery(baseline, selectChair(lostQuantity), cases).map((f) => f.id),
  ["S1", "S2"],
);
run("baseline", baseline, []);
for (const [, label, a, b] of controls) {
  const control = compile(edit(source, a, b));
  run(label, control, []);
  assert.deepEqual(checkRecovery(control, initial, cases), []);
}

// These changes keep the original negative checks green. Exercise the missing positive paths.
for (const [expected, before, after] of [
  [["S2"], " && stocked", ""],
  [["R2"], "cancel: reviewing -> ready", "cancel: reviewing -> checking"],
  [["U1"], "再注文せず履歴をご確認ください", "再注文してください"],
  [["P1", "P2", "U2"], "success -> completed", "success -> ready"],
]) {
  const changed = compile(edit(source, before, after));
  run("recovery", changed, []);
  const found = checkRecovery(changed, initial, cases).map((failure) => failure.id);
  assert.deepEqual(found, expected);
  console.log("Recovery violation", before, found.join(","));
}
for (const [id, , a, b] of violations) {
  const changed = edit(source, a, b);
  if (id === "U2") {
    assert.throws(
      () => compile(changed),
      (error) => error.status === 1 && String(error.stderr).includes('"policy '),
    );
    console.log(id, "policy");
  } else run(id, compile(changed), id === "R3" ? ["R3", "P1"] : [id]);
}
