import { expect, it } from "vitest";
import { mappingRef } from "./connections";

it("送信側は直接参照だけをリンクにする", () => {
  expect(mappingRef("{screen.route.userId}", "request")).toEqual({ kind: "path", key: "userId" });
  expect(mappingRef("{screen.query.tab}", "request")).toEqual({ kind: "query", key: "tab" });
  expect(mappingRef("{fields.name}", "request")).toEqual({ kind: "fields", key: "name" });
  for (const literal of [
    "fields.name",
    "{fields.name} {fields.id}",
    "{fields.name + 1}",
    "prefix-{fields.id}",
    "{fields.user.id}",
  ])
    expect(mappingRef(literal, "request")).toBeUndefined();
});

it("反映先は項目と画面データを区別する", () => {
  expect(mappingRef("fields.name", "response")).toEqual({ kind: "fields", key: "name" });
  expect(mappingRef("data.name", "response")).toEqual({ kind: "data", key: "name" });
  expect(mappingRef("screen.route.name", "response")).toBeUndefined();
});
