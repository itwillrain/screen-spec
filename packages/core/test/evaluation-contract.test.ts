import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parseCondition } from "../src/expr.js";
import { parseYaml } from "../src/parse.js";
import { editCases, weeklyCases } from "./evaluation-cases.js";

function example(path: string) {
  return parseYaml(readFileSync(new URL(`../../../examples/${path}`, import.meta.url), "utf8"));
}

test("編集の判定表が参照する権限と分岐が画面例に存在する", () => {
  const { screen } = example("pages/users/edit.screen.yaml") as {
    screen: { events: { edit: { from: string; branches: { id: string; to: string; when?: string }[] } } };
  };
  const edit = screen.events.edit;
  expect(edit.from).toBe("viewing");
  expect(parseCondition(edit.branches[0].when ?? "").ast).toMatchObject({
    type: "comparison",
    left: { type: "ref", root: "fields", path: ["role"] },
    op: "!=",
    right: { type: "literal", value: "viewer" },
  });
  expect(edit.branches[1]).toMatchObject({ id: "readOnly", otherwise: true });
  for (const { input, expected } of editCases) {
    expect(screen).toHaveProperty(["accessControl", "roles", input.actor]);
    if ("branch" in expected) {
      expect(edit.branches).toContainEqual(expect.objectContaining({ id: expected.branch, to: expected.to }));
    }
  }
});

test("期間と試算の全組み合わせを含み、セルの期待値は期間内と期間外の表示契約に対応する", () => {
  const matrix = example("yabane/matrix.screen.yaml");
  const pairs = new Set<string>();
  for (const { input, expected } of weeklyCases) {
    if (!("inPeriod" in input)) {
      expect(expected).toEqual({ edit: "inconclusive", apply: "allowed" });
      continue;
    }
    pairs.add(`${input.inPeriod}/${input.previewReady}`);
    const field = input.inPeriod ? "a14" : "b14";
    expect(matrix).toHaveProperty(["screen", "events", "openMatrix", "expects", "fields", field], {
      value: 0,
      enabled: expected.edit === "allowed",
    });
  }
  expect(pairs.size).toBe(4);
  expect(example("yabane/weekly.screen.yaml")).toHaveProperty(
    "screen.events.applyPlan.target",
    "applyButton",
  );
});
