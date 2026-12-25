import assert from "node:assert/strict";
import { createCompiledRuntime } from "../../packages/core/src/compiled-runtime.ts";

// Start each review question with a fresh cart. Never infer expected outcomes from the IR.
export function checkRecovery(ir, initial, cases) {
  const checks = {
    S1({ cart, next }) {
      assert.equal(cart.read("CartBody.item.quantity", ["chair"]), 2);
      assert.equal(cart.read("CartBody.total"), undefined);
      assert.equal(next(), false);
      assert.deepEqual(cart.snapshot().data.items, [{ id: "chair", quantity: 2, limit: 3 }]);
    },
    S2({ cart, quantity, next }) {
      assert.equal(quantity(4), false);
      assert.equal(cart.read("CartBody.item.quantity", ["chair"]), 2);
      assert.equal(next(), false);
      // A restored out-of-range cart must also be blocked with all other guards satisfied.
      const invalid = fixture(createCompiledRuntime(ir, { items: [{ id: "chair", quantity: 4, limit: 3 }] }));
      invalid.ready();
      assert.equal(invalid.next(), false);
    },
    Q1({ cart, retry, quantity, quote }) {
      const old = retry();
      const latest = quantity(3);
      quote(latest, "B", 1800);
      assert.equal(cart.reply(request(old, "Store.quote").id, { kind: "failure" }), false);
      assert.equal(cart.read("CartBody.total"), 1800);
      assert.deepEqual(cart.snapshot().messages, []);
    },
    Q2({ cart, retry, quote, route, renew }) {
      assert.deepEqual(cart.reply(request(retry(), "Store.quote").id, { kind: "failure" }), []);
      assert.equal(cart.read("CartBody.total"), undefined);
      assert.deepEqual(cart.snapshot().messages, ["金額を再計算してください"]);
      quote(retry(), "A", 1200);
      route();
      renew();
    },
    R1({ price, consent, next, route, review }) {
      price();
      consent();
      assert.equal(next(), false);
      route();
      review();
    },
    R2({ ready, review, cart }) {
      ready();
      review();
      assert.deepEqual(cart.send("Review.back"), []);
      assert.equal(cart.read("CartBody.consent"), true);
      assert.equal(cart.read("CartBody.route"), true);
      review();
    },
    R3({ ready, quantity, quote, renew }) {
      ready();
      quote(quantity(3), "B", 1800);
      renew();
    },
    P1({ cart, order, quote, renew, submit, complete }) {
      const updated = cart.reply(order(), { kind: "failure", code: "PRICE_CHANGED" });
      quote(updated, "A2", 1500);
      renew();
      complete(submit("A2"));
    },
    P2({ cart, order, renew, submit, complete }) {
      assert.deepEqual(cart.reply(order(), { kind: "failure" }), []);
      assert.equal(cart.read("CartBody.total"), 1200);
      renew();
      complete(submit("A"));
    },
    U1({ cart, order, next }) {
      assert.deepEqual(cart.reply(order(), { kind: "unknown" }), []);
      assert.equal(cart.snapshot().state, "checking");
      assert.match(cart.read("Status.message"), /再注文せず履歴をご確認ください/);
      assert.equal(next(), false);
      assert.equal(cart.send("Review.submit"), false);
    },
    U2({ cart, order, complete }) {
      const first = order();
      assert.equal(cart.send("Review.submit"), false);
      complete(first);
    },
  };
  assert.deepEqual(
    Object.keys(checks),
    cases.map(([id]) => id),
  );
  const failures = [];
  for (const [id, check] of Object.entries(checks)) {
    try {
      check(fixture(createCompiledRuntime(ir, initial)));
    } catch (cause) {
      if (!(cause instanceof assert.AssertionError)) throw cause;
      failures.push({ id, cause });
    }
  }
  return failures;
}

function fixture(cart) {
  const quantity = (value) => cart.send("CartBody.item.quantity", { key: ["chair"], value });
  const retry = () => cart.send("CartBody.retry");
  function quote(out, id, total) {
    const token = request(out, "Store.quote").id;
    assert.deepEqual(cart.reply(token, { kind: "success", result: { id, total } }), []);
    assert.equal(cart.read("CartBody.total"), total);
  }
  const price = () => quote(retry(), "A", 1200);
  const consent = () => assert.deepEqual(cart.send("CartBody.consent", { value: true }), []);
  const route = () => assert.deepEqual(cart.send("CartBody.route", { value: true }), []);
  const next = () => cart.send("CartBody.next");
  function review() {
    assert.deepEqual(next(), []);
    assert.equal(cart.snapshot().state, "reviewing");
  }
  function ready() {
    price();
    consent();
    route();
  }
  function renew() {
    assert.equal(cart.read("CartBody.route"), true);
    assert.equal(cart.read("CartBody.consent"), false);
    assert.equal(next(), false);
    consent();
    review();
  }
  function submit(id) {
    const sent = request(cart.send("Review.submit"), "Store.createOrder");
    assert.deepEqual(sent.args, [id]);
    assert.equal(cart.snapshot().state, "ordering");
    return sent.id;
  }
  function order() {
    ready();
    review();
    return submit("A");
  }
  function complete(token) {
    assert.deepEqual(cart.reply(token, { kind: "success", result: {} }), []);
    assert.equal(cart.snapshot().state, "completed");
    assert.equal(cart.read("done"), "注文が完了しました");
  }
  return {
    cart,
    quantity,
    retry,
    quote,
    price,
    consent,
    route,
    next,
    review,
    ready,
    renew,
    submit,
    order,
    complete,
  };
}

function request(out, api) {
  assert.ok(Array.isArray(out));
  assert.deepEqual(
    out.map((r) => r.api),
    [api],
  );
  return out[0];
}
