import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parseYaml } from "../src/parse.js";
import { generateTestItems } from "../src/testgen.js";

const file = new URL("../../../examples/yabane/matrix.fixtures.yaml", import.meta.url);
const { testData } = parseYaml(readFileSync(file, "utf8")) as { testData: unknown };
const items = generateTestItems({ id: "yabane-matrix" }, testData);

test("週別アサインの並びが逆でもセルの初期値は変わらない", () => {
  for (const [id, order] of [
    ["original", ["a", "b"]],
    ["reversed", ["b", "a"]],
  ] as const) {
    const item = items.find((item) => item.id === `fixture.${id}.initial`);
    expect(item?.given).toMatchObject({ members: order.map((memberId) => ({ id: memberId })) });
    expect(item?.expectedFields).toEqual({ a14: 0, a21: "", b14: 0, b21: 30 });
  }
});

test("期間外でも保持値を残し、空欄と明示0の入力を区別する", () => {
  for (const item of items.filter((item) => item.category === "fixture")) {
    expect(item.given).toMatchObject({
      members: expect.arrayContaining([
        expect.objectContaining({ id: "a", weeks: { "2026-12-14": 0 } }),
        expect.objectContaining({
          id: "b",
          from: "2026-12-21",
          weeks: { "2026-12-14": 50, "2026-12-21": 30 },
        }),
      ]),
    });
  }
});
