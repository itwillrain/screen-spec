import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parseYaml } from "../src/parse.js";
import { generateTestItems } from "../src/testgen.js";

function readExample(name: string) {
  const file = new URL(`../../../examples/yabane/matrix.${name}.yaml`, import.meta.url);
  return parseYaml(readFileSync(file, "utf8"));
}

test("週別アサインの初期表示で、明示した0と期間外の0の編集可否を区別する", () => {
  const { screen } = readExample("screen") as { screen: unknown };
  const { testData } = readExample("fixtures") as { testData: unknown };
  const items = generateTestItems(screen, testData);
  const opened = items.find((item) => item.id === "event.openMatrix.transition");
  for (const expected of ["a14=0", "a14.enabled=true", "b14=0", "b14.enabled=false"]) {
    expect(opened?.expected.split(" / ")).toContain(expected);
  }

  for (const [id, order] of [
    ["original", ["a", "b"]],
    ["reversed", ["b", "a"]],
  ] as const) {
    const item = items.find((item) => item.id === `fixture.${id}.initial`);
    expect(item?.given).toMatchObject({ members: order.map((memberId) => ({ id: memberId })) });
    expect(item?.expectedFields).toEqual({ a14: 0, a21: "", b14: 0, b21: 30 });
  }
});

test("4つの入力欄がメンバーID・週開始日・未加工の文字列を同じイベントに渡す契約を持つ", () => {
  const document = readExample("screen");
  for (const key of ["a14", "a21", "b14", "b21"]) {
    expect(document).toMatchObject({
      screen: {
        fields: {
          [key]: {
            eventId: "changeWeek",
            eventContext: {
              memberId: { type: "string" },
              weekStart: { type: "string" },
              rawValue: { type: "string" },
            },
          },
        },
      },
    });
  }
});
