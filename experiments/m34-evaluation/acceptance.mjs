import assert from "node:assert/strict";

// Only compare the delivery check change. Browser rendering and networking are outside this trial.
export function acceptance(open, after) {
  const cart = open();
  assert.equal(cart.read("route"), after ? false : undefined, "搬入確認の初期値");
  assert.equal(cart.next(), false);
  cart.quote();
  if (after) {
    cart.set("route", true);
    assert.equal(cart.read("route"), true);
    assert.equal(cart.next(), false, "金額同意なし");
    cart.set("route", false);
    assert.equal(cart.read("route"), false);
  }
  cart.set("consent", true);
  if (after) {
    assert.equal(cart.next(), false, "R1 搬入未確認");
    cart.set("route", true);
  }
  assert.equal(cart.next(), true);
  cart.back();
  assert.equal(cart.read("consent"), true, "R2 金額同意");
  assert.equal(cart.read("route"), after ? true : undefined, "R2 搬入確認");
  assert.equal(cart.next(), true);
  cart.back();
  cart.changeQuantity();
  assert.equal(cart.read("route"), after ? true : undefined, "R3 搬入確認");
  assert.equal(cart.read("consent"), false, "R3 再同意");
  assert.equal(cart.next(), false);
  cart.set("consent", true);
  assert.equal(cart.next(), true);
  assert.equal(cart.submit(), "B", "更新した見積で注文");
}
