import { expect, it } from "vitest";
import { parseYaml, validateSpec } from "@screen-spec/core";
import { createScreenRuntime } from "@screen-spec/core/runtime";
import { workload, regression } from "./workload.mjs";

const uri = "file:///exchange.view.json";
const noRefs = () => {
  throw new Error("unexpected reference");
};

it.each([0, 300])("Yabane + %i 操作の規模・妥当性と末尾の操作を固定する", async (extra) => {
  const yaml = workload(extra);
  const { screen } = parseYaml(yaml);
  expect(Object.keys(screen.fields)).toHaveLength(3 + extra);
  expect(Object.keys(screen.events)).toHaveLength(6 + extra);
  const result = await validateSpec(yaml, uri, noRefs);
  expect(result.issues).toEqual([]);
  const runtime = createScreenRuntime(screen);
  const id = extra ? "apply300" : "apply";
  const fields = { candidateTaskCount: 1, replace: false };
  expect(runtime.evaluate(id, { state: "preview", fields })).toEqual({
    kind: "selected",
    branch: "append",
    to: "applied",
  });
  expect(runtime.evaluate(id, { state: "failed", fields })).toEqual({ kind: "denied", reason: "state" });
});

it("相対差と絶対差の両方がしきい値以上なら調査対象にする", () => {
  expect(regression(100, 120, 20)).toBe(true);
  expect(regression(100, 119, 10)).toBe(false);
  expect(regression(1, 1.5, 1)).toBe(false);
});
