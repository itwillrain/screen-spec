import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const [cart, room, stock] = read("../../../docs/domain/action-grammar.md")
  .split("```screen\n")
  .slice(1)
  .map((b) => b.split("\n```")[0]);
const compile = (source) =>
  JSON.parse(execFileSync(process.argv[2], ["--ir"], { input: source, encoding: "utf8" }));
test("Rust lowers the three source screens to one versioned contract", () => {
  for (const source of [cart, room, stock]) {
    const ir = compile(source);
    assert.equal(ir.version, 1);
    assert.equal(ir.name, source.split(" ")[1]);
    assert.equal(ir.initial, "ready");
  }
});
import { createIrRuntime } from "../../../packages/core/src/ir-runtime.ts";
const items = [{ id: "chair", quantity: 1, limit: 3 }];
const quote = { id: "q1", total: 1200 };
const init = (source = cart) => createIrRuntime(compile(source), { items });
const success = (rt, request, result) => rt.reply(request.id, { kind: "success", result });
const ready = (rt) => {
  const [req] = rt.send("CartBody.retry");
  assert.equal(req.api, "Store.quote");
  success(rt, req, quote);
  rt.send("CartBody.consent", { value: true });
};
test("Cart: only last accepted quantity wins, then order once and reconcile unknown", () => {
  const rt = init();
  assert.equal(rt.send("CartBody.next"), false);
  const qty = (n) => rt.send("CartBody.item.quantity", { key: ["chair"], value: n });
  const [a] = qty(2),
    [b] = qty(3);
  assert.equal(qty(4), false);
  assert.equal(a.args[0][0].quantity, 2);
  assert.equal(b.args[0][0].quantity, 3);
  success(rt, b, quote);
  assert.equal(rt.reply(a.id, { kind: "failure" }), false);
  assert.equal(rt.read("CartBody.total"), 1200);
  assert.equal(rt.snapshot().messages.length, 0);
  rt.send("CartBody.consent", { value: true });
  assert.deepEqual(rt.send("CartBody.next"), []);
  assert.equal(rt.snapshot().state, "reviewing");
  const [order] = rt.send("Review.submit");
  assert.deepEqual(order.args, ["q1"]);
  assert.equal(rt.snapshot().state, "ordering");
  assert.equal(rt.send("Review.submit"), false);
  rt.reply(order.id, { kind: "unknown" });
  assert.equal(rt.snapshot().state, "checking");
  assert.equal(success(rt, order, {}), false);
  assert.match(rt.read("Status.message"), /再注文せず/);
});
test("Room: lost write, failed probe, successful new observation including zero", () => {
  const rt = createIrRuntime(compile(room));
  const [set] = rt.send("power");
  assert.deepEqual(set.args, [true]);
  rt.reply(set.id, { kind: "unknown" });
  assert.equal(rt.send("power"), false);
  const [bad] = rt.send("refresh");
  rt.reply(bad.id, { kind: "failure" });
  assert.equal(rt.snapshot().state, "checking");
  const [probe] = rt.send("refresh");
  success(rt, probe, { temperature: 0, powered: false });
  assert.equal(rt.read("temperature"), 0);
  assert.equal(rt.read("current"), false);
  assert.equal(rt.snapshot().state, "ready");
});
test("Stock: separate keys, reordered rows and deletion followed by reinsertion", () => {
  const a = { id: "A", stock: null },
    b = { id: "B", stock: null };
  const rt = createIrRuntime(compile(stock), { items: [a, b] });
  const refresh = (id) => rt.send("item.refresh", { key: [id] })[0];
  const old = refresh("A"),
    second = refresh("B"),
    latest = refresh("A");
  rt.replaceRows("items", [b, a]);
  assert.equal(success(rt, old, 123), false);
  success(rt, second, 0);
  success(rt, latest, 3);
  assert.equal(rt.read("item.count", ["B"]), 0);
  assert.equal(rt.read("item.count", ["A"]), 3);
  const removed = refresh("A");
  rt.replaceRows("items", [b]);
  rt.replaceRows("items", [b, a]);
  assert.equal(success(rt, removed, 7), false);
  assert.equal(rt.read("item.count", ["A"]), null);
});

test("Cart: reprice and require consent again, distinguish failure from success", () => {
  const rt = init();
  ready(rt);
  rt.send("CartBody.next");
  const [order] = rt.send("Review.submit");
  const [again] = rt.reply(order.id, { kind: "failure", code: "PRICE_CHANGED" });
  assert.equal(again.api, "Store.quote");
  assert.equal(rt.read("CartBody.total"), undefined);
  success(rt, again, { id: "q2", total: 1500 });
  assert.equal(rt.read("CartBody.consent"), false);
  assert.equal(rt.send("CartBody.next"), false);
  rt.send("CartBody.consent", { value: true });
  rt.send("CartBody.next");
  const [retry] = rt.send("Review.submit");
  assert.deepEqual(retry.args, ["q2"]);
  rt.reply(retry.id, { kind: "failure" });
  assert.equal(rt.read("CartBody.consent"), false);
  assert.equal(rt.snapshot().messages.at(-1), "注文できませんでした");
  rt.send("CartBody.consent", { value: true });
  rt.send("CartBody.next");
  success(rt, rt.send("Review.submit")[0], {});
  assert.equal(rt.snapshot().state, "completed");
  assert.equal(rt.read("done"), "注文が完了しました");
});

test("Cart #150 #151: pending checks, draft mismatch, restore, remove, consent and route", () => {
  const { edits } = JSON.parse(read("../../../experiments/m34-1/handoff.json")).find(
    (c) => c.name === "combined purchase conditions",
  );
  const rt = init(edits.reduce((s, [from, to]) => s.replace(from, () => to), cart));
  ready(rt);
  const next = () => rt.send("CartBody.next");
  const enter = (value) => rt.send("CartBody.couponCode", { value, event: "enter" })[0];
  assert.equal(next(), false);
  rt.send("CartBody.route", { value: true });
  assert.deepEqual(next(), []);
  rt.send("Review.back");
  const a = enter("A");
  assert.equal(rt.send("CartBody.apply"), false);
  assert.equal(next(), false);
  const [refresh] = success(rt, a, { code: "A" });
  assert.deepEqual(refresh.args, [items, { code: "A" }]);
  assert.equal(next(), false);
  success(rt, refresh, quote);
  assert.equal(rt.read("CartBody.applied"), "A");
  rt.send("CartBody.consent", { value: true });
  rt.send("CartBody.couponCode", { value: "B" });
  assert.equal(next(), false);
  rt.reply(rt.send("CartBody.apply")[0].id, { kind: "failure" });
  assert.equal(next(), false);
  rt.send("CartBody.restore");
  assert.deepEqual(next(), []);
  assert.equal(rt.read("Review.discount"), "A");
  rt.send("Review.back");
  const b = enter("B");
  rt.send("CartBody.couponCode", { value: "C" });
  assert.equal(rt.send("CartBody.remove"), false);
  success(rt, success(rt, b, { code: "B" })[0], quote);
  rt.send("CartBody.consent", { value: true });
  assert.equal(next(), false);
  const [removed] = rt.send("CartBody.remove");
  assert.equal(removed.args[1], null);
  success(rt, removed, quote);
  assert.equal(rt.read("CartBody.route"), true);
  assert.equal(next(), false);
  rt.send("CartBody.consent", { value: true });
  assert.deepEqual(next(), []);
});

test("Room: a successful write starts a probe, not another write", () => {
  const rt = createIrRuntime(compile(room));
  const [probe] = success(rt, rt.send("power")[0], true);
  assert.equal(probe.api, "Lab.read");
  assert.equal(rt.send("power"), false);
  assert.equal(rt.reply(probe.id, { kind: "unknown" }), false);
  success(rt, probe, { temperature: 22, powered: true });
  assert.equal(rt.read("current"), true);
});

test("Stock: invalid input does not disturb live requests, other screen cannot consume result", () => {
  const source = compile(stock.replace("latest key", "reject key"));
  const data = { items: [{ id: "chair", stock: null }] };
  const rt = createIrRuntime(source, data),
    other = createIrRuntime(source, data);
  const refresh = (x) => x.send("item.refresh", { key: ["chair"] });
  const [a] = refresh(rt);
  refresh(other);
  assert.equal(success(other, a, 1), false);
  assert.equal(refresh(rt), false);
  assert.equal(rt.replaceRows("items", [...data.items, ...data.items]), false);
  assert.equal(success(rt, a, "0"), false);
  assert.deepEqual(success(rt, a, 0), []);
  assert.equal(rt.read("item.count", ["chair"]), 0);
  assert.equal(data.items[0].stock, null);
});
test("IR follows changes to range, guard and target rather than screen names", () => {
  const rt = init(
    cart
      .replace("Cart ", "Shop ")
      .replace("range 1..item.limit", "range 1..2")
      .replace("require canBuy", "require false"),
  );
  ready(rt);
  assert.equal(rt.send("CartBody.item.quantity", { key: ["chair"], value: 3 }), false);
  assert.equal(rt.send("CartBody.next"), false);
  assert.throws(() => createIrRuntime({ ...compile(room), version: 99 }), /Unsupported/);
});
test("Null guards never turn into absent guards; unknown values are short-circuited", () => {
  const subject = (expr) => {
    const bad = spawnSync(process.argv[2], ["--ir"], {
      input: cart.replace("require canBuy", "require " + expr),
      encoding: "utf8",
    });
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, expr === "null" ? /type/ : /unbound/);
    assert.equal(bad.stdout, "");
    // Check the defensive runtime boundary separately with deliberately malformed IR.
    const ir = compile(cart);
    ir.actions.find((a) => a.name === "checkout").guard =
      expr === "null" ? ["null"] : ["or", [expr.startsWith("true"), ["get", ["missing"]]]];
    return createIrRuntime(ir, { items });
  };
  assert.equal(subject("null").send("CartBody.next"), false);
  assert.equal(subject("false || missing").send("CartBody.next"), false);
  assert.deepEqual(subject("true || missing").send("CartBody.next"), []);
});
test("A quote and consent cannot survive an out-of-band cart list edit", () => {
  const rt = init();
  ready(rt);
  assert.equal(rt.replaceRows("items", [{ ...items[0], quantity: 2 }]), false);
  assert.equal(rt.snapshot().data.items[0].quantity, 1);
});

test("Room: invalid replies cannot consume the write or trigger the next request", () => {
  const rt = createIrRuntime(compile(room));
  const [write] = rt.send("power");
  const before = rt.snapshot();
  for (const reply of [
    { kind: "success", result: "true" },
    { kind: "success" },
    null,
    { kind: "failure", code: 1 },
    { kind: "unknown", result: true },
  ]) {
    assert.equal(rt.reply(write.id, reply), false);
    assert.deepEqual(rt.snapshot(), before);
  }
  const [probe] = success(rt, write, false);
  assert.equal(probe.api, "Lab.read");
  assert.equal(success(rt, probe, { temperature: 22 }), false);
  assert.equal(success(rt, probe, { temperature: 22, powered: "false" }), false);
  assert.deepEqual(success(rt, probe, { temperature: 22, powered: false }), []);
  assert.equal(rt.read("current"), false);
});

test("Cart: an opaque receipt still requires an object before completion", () => {
  const rt = init();
  ready(rt);
  rt.send("CartBody.consent", { value: true });
  rt.send("CartBody.next");
  const [write] = rt.send("Review.submit");
  for (const bad of [null, [], false, "ok", 0, { bad: () => false }])
    assert.equal(success(rt, write, bad), false);
  assert.deepEqual(success(rt, write, {}), []);
  assert.equal(rt.snapshot().state, "completed");
});

test("Room: replies follow the IR type even if the action ignores the value", () => {
  const ir = compile(room);
  const call = ir.actions.find((a) => a.call?.api === "Lab.setPower").call;
  call.resultType = "Reading[]?";
  for (const valid of [null, [], [{ temperature: 0, powered: true }]]) {
    const rt = createIrRuntime(ir);
    const [write] = rt.send("power");
    assert.equal(success(rt, write, [{ temperature: 0, powered: 1 }]), false);
    assert.equal(success(rt, write, {}), false);
    assert.equal(success(rt, write, valid)[0].api, "Lab.read");
  }
  delete call.resultType;
  assert.throws(() => createIrRuntime(ir), /Recompile/);
});
