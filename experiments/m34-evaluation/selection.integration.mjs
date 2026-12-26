import assert from "node:assert/strict";
import { test } from "node:test";
import { observe, sheets } from "./selection.mjs";

// Fixed independently of Catalog, Cart and generated HTML.
const expected = {
  selected: { id: "chair", quantity: 2, limit: 3 },
  before: { id: "chair", quantity: 2, limit: 3, quoted: false, next: false },
  four: { id: "chair", quantity: 2, limit: 3, quoted: false, next: false, accepted: false, requests: [] },
  boundary: {
    id: "chair",
    quantity: 3,
    limit: 3,
    quoted: false,
    next: false,
    accepted: true,
    requests: ["Store.quote"],
  },
};
test("the same row key survives reordering, invalid edits and the upper boundary", () => {
  assert.deepEqual(observe(), expected);
  assert.deepEqual(observe({ reverse: true }), expected);
});
test("distinguish equal quantities, wrong limits and lost edits", () => {
  const other = observe({ id: "desk" });
  assert.equal(other.before.quantity, 2);
  assert.equal(other.before.id, "desk");
  assert.equal(other.four.accepted, true);
  assert.notDeepEqual(other, expected);
  const high = observe({ limit: 5 });
  assert.equal(high.before.id, "chair");
  assert.equal(high.four.accepted, true);
  assert.notDeepEqual(high, expected);
  assert.equal(observe({ quantity: 1 }).four.quantity, 1);
});
test("give both groups the same two prompts and keep runtime evidence out of the design", () => {
  const [design, record] = sheets();
  for (const s of [design, record]) {
    assert.match(s, /1行目.*desk.*2.*5/);
    assert.match(s, /2行目.*chair.*1.*3/);
    assert.match(s, /S1.*商品ID/);
    assert.match(s, /S2.*4脚/);
    assert.doesNotMatch(s, /<script|採点表|正答率/);
  }
  assert.match(design, /見積なし/);
  assert.match(design, /範囲外の数量.*直前の値.*再計算しない/);
  assert.doesNotMatch(design, /受付拒否/);
  assert.match(record, /カート到着.*chair.*2脚.*上限3脚.*見積なし.*確認不可/);
  assert.match(record, /4脚を入力.*受付拒否.*chair.*2脚.*上限3脚.*確認不可.*要求0件/);
});
