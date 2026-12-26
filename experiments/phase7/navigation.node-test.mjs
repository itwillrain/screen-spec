import assert from "node:assert/strict";
import { test } from "node:test";
import { destination, selectedUser } from "./navigation.mjs";
test("M37: refuse unresolved bindings before transport", () => {
  const link = { to: "user-edit", args: { userId: "selectedId" } };
  for (const [binding, data, reason] of [
    [{ to: "gone" }, { selectedId: "B" }, "gone"],
    [{ to: link.to }, { selectedId: "B" }, "unmapped"],
    [link, {}, "undefined"],
    [link, { selectedId: " " }, '" "'],
    [link, { selectedId: 12 }, "12"],
  ]) {
    assert.throws(
      () => selectedUser(binding, data),
      (e) =>
        e.message.includes(reason) &&
        e.message.includes("toUserEdit") &&
        e.message.includes("params/path/userId"),
    );
  }
  assert.equal(selectedUser(link, { selectedId: "12" }), "/users/12/edit");
  for (const url of [
    "/users//edit",
    "/users/%20/edit",
    "/users/../edit",
    "/users/B/edit?tab=x",
    "/users/B/edit?tab=profile&tab=security",
  ])
    assert.throws(() => destination(url));
});
