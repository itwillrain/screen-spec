import assert from "node:assert/strict";
import { cartSource } from "./compile.mjs";

export function edit(source, before, after) {
  assert.equal(source.split(before).length, 2, before);
  return source.replace(before, after);
}

export function deliveryChange() {
  const cart = cartSource();
  const draft = edit(cart, "agreed bool = false", "agreed bool = false\n    routeChecked bool = false");
  const form = edit(
    draft,
    "    button next",
    '    checkbox route "搬入経路を確認した" bind routeChecked\n    button next',
  );
  return { cart, form, source: edit(form, "&& agreed", "&& agreed && routeChecked") };
}
