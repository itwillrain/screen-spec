import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createScreenEngine } from "../../packages/core/src/ir-runtime.ts";
import { compile } from "../ir-verification/compile.mjs";
import { checkRecovery } from "../ir-verification/recovery.mjs";
const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const { cases } = JSON.parse(read("cases.json"));
const ready = ["見積を依頼", "見積A成功", "金額に同意", "搬入を確認"];
const confirm = "注文確認へ";
const send = "注文確定";
const order = [...ready, confirm, send];
const retry = ["金額に同意", confirm, send, "注文成功"];
const sequences = {
  S1: ["一覧から追加"],
  S2: ["4脚を入力"],
  Q1: ["見積を依頼", "3脚に変更", "見積B成功", "旧見積A失敗"],
  Q2: ["見積を依頼", "見積失敗", ...ready, confirm],
  R1: [...ready, confirm],
  R2: [...ready, confirm, "戻る", confirm],
  R3: [...ready, "3脚に変更", "見積B成功", "金額に同意", confirm],
  P1: [...order, "価格変更", "新見積成功", ...retry],
  P2: [...order, "決済不成立", ...retry],
  U1: [...order, "結果不明", send],
  U2: [...order, send, "注文成功"],
};
function selected() {
  const { runtime } = createScreenEngine(compile(read("../ir-verification/catalog.screen")), {
    products: [{ id: "chair", quantity: 1, limit: 3 }],
  });
  const key = ["chair"];
  assert.deepEqual(runtime.send("product.quantity", { key, value: 2 }), []);
  assert.deepEqual(runtime.send("product.add", { key }), []);
  const items = [runtime.snapshot().data.selected];
  assert.deepEqual(items, [{ id: "chair", quantity: 2, limit: 3 }]);
  return { items };
}
function play(ir, initial, steps) {
  const engine = createScreenEngine(ir, initial);
  const cart = engine.runtime;
  const requestIds = [];
  let orders = 0;
  function reply(response, index = -1) {
    const id = requestIds.at(index);
    assert.ok(id, "Missing request");
    return cart.reply(id, response);
  }
  function quote(id, total) {
    return reply({ kind: "success", result: { id, total } });
  }
  const commands = {
    一覧から追加: () => [],
    "4脚を入力": () => cart.send("CartBody.item.quantity", { key: ["chair"], value: 4 }),
    "3脚に変更": () => cart.send("CartBody.item.quantity", { key: ["chair"], value: 3 }),
    見積を依頼: () => cart.send("CartBody.retry"),
    見積A成功: () => quote("A", 1200),
    見積B成功: () => quote("B", 1800),
    旧見積A失敗: () => reply({ kind: "failure" }, 0),
    見積失敗: () => reply({ kind: "failure" }),
    金額に同意: () => cart.send("CartBody.consent", { value: true }),
    搬入を確認: () => cart.send("CartBody.route", { value: true }),
    [confirm]: () => cart.send("CartBody.next"),
    戻る: () => cart.send("Review.back"),
    [send]: () => cart.send("Review.submit"),
    価格変更: () => reply({ kind: "failure", code: "PRICE_CHANGED" }),
    新見積成功: () => quote("A2", 1500),
    決済不成立: () => reply({ kind: "failure" }),
    結果不明: () => reply({ kind: "unknown" }),
    注文成功: () => reply({ kind: "success", result: {} }),
  };
  return steps.map((label) => {
    const prior = cart.snapshot().messages.length;
    const out = commands[label]();
    for (const request of out || []) {
      requestIds.push(request.id);
      if (request.api === "Store.createOrder") orders++;
    }
    const { state, data, messages } = cart.snapshot();
    const message = cart.read("Status.message") ?? cart.read("done") ?? messages.slice(prior).join(" ");
    return {
      label,
      accepted: out !== false,
      state,
      quantity: data.items[0].quantity,
      total: cart.read("CartBody.total") ?? cart.read("Review.amount"),
      agreed: cart.read("CartBody.consent"),
      route: cart.read("CartBody.route"),
      next: engine.visible("CartBody.next") ? engine.available("CartBody.next") : undefined,
      orders,
      message,
    };
  });
}
export function scenarios(source) {
  const ir = compile(source);
  const initial = selected();
  assert.deepEqual(checkRecovery(ir, initial, cases), [], "Existing acceptance checks failed");
  assert.deepEqual(
    Object.keys(sequences),
    cases.map(([id]) => id),
  );
  return Object.fromEntries(Object.entries(sequences).map(([id, steps]) => [id, play(ir, initial, steps)]));
}
