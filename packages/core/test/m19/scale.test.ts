import { it, expect } from "vitest";
import { createScreenRuntime } from "../../src/runtime.js";
import { fixture, project, formats } from "./scale.js";
import { readModel } from "./notation.js";
it.each(formats)("300項目中、最後の1項目だけ操作条件を変更できる %s", (format) => {
  const before = readModel(format, fixture(format, 179, 300, "before"));
  const after = readModel(format, fixture(format, 179, 300, "after"));
  expect(after[0].id).toBe("s179");
  expect(after[0].events).toHaveLength(300);
  expect(before[0].events.slice(0, -1)).toEqual(after[0].events.slice(0, -1));
  const screen = project(after[0]);
  expect(Object.keys(screen.fields ?? {})).toHaveLength(300);
  const input = { state: "editing", fields: { f299: 0 } };
  expect(createScreenRuntime(project(before[0])).evaluate("e299", input).kind).toBe("denied");
  expect(createScreenRuntime(screen).evaluate("e299", input).kind).toBe("selected");
  expect(() => readModel(format, fixture(format, 179, 300, "error"))).toThrow(/s179\.e299.*typo/);
});
