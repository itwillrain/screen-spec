import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { resolveDocument } from "../src/node.js";
import { prepareOperation, type EvaluationScreen } from "../src/evaluate.js";
import { prepareTransition, type TransitionRule } from "../src/transition.js";
import { editCases, weeklyCases } from "./evaluation-cases.js";

async function example(path: string) {
  const file = fileURLToPath(new URL(path, import.meta.url));
  return ((await resolveDocument(file)) as { screen: EvaluationScreen }).screen;
}
const csv = await example("./fixtures/exchange-v01.view.json");
const users = await example("../../../examples/pages/users/edit.view.json");
const success = prepareTransition(csv, "readSucceeded", {
  kind: "outcome",
  copy: { candidateTaskCount: "number" },
});
const apply = prepareOperation(csv, "apply");

it.each([
  [0, false],
  [1, true],
  [2, true],
] as const)("読込成功 %i 件では件数に応じて反映可否を照合する", (count, enabled) => {
  const result = success(
    { state: "reading", fields: { replace: false } },
    { kind: "outcome", fields: { candidateTaskCount: count } },
  );
  if (result.kind !== "transition") throw new Error(result.kind);
  expect(result.next.state).toBe("preview");
  const actual = apply.checkAvailability(result.next);
  expect(actual.kind).toBe(enabled ? "allowed" : "denied");
  expect(csv.events?.readSucceeded).toHaveProperty("expects.state", result.next.state);
  const event = csv.events?.readSucceeded as {
    expects?: { fields?: { applyButton?: { enabled?: boolean } } };
  };
  const unconditional = event.expects?.fields?.applyButton?.enabled;
  if (unconditional !== undefined) expect(unconditional).toBe(enabled);
});

const input = { kind: "input", fields: {} } as const;
const rule = { kind: "input", request: { name: "record", arguments: {} } } as const satisfies TransitionRule;
it.each(editCases)("対象ロールの未観測と操作者の権限不足を区別する $input", ({ input: given, expected }) => {
  const step = prepareTransition(users, "edit", { kind: "input" });
  const result = step({ ...given, state: "viewing" }, input);
  if ("reason" in expected) {
    expect(result.kind).toBe(expected.reason);
    expect(result).not.toHaveProperty("next");
    expect(result).not.toHaveProperty("requests");
  } else
    expect(result).toMatchObject({
      kind: "transition",
      branch: expected.branch,
      next: { state: expected.to },
      requests: [],
    });
});

// Isolate the two external observations. The CLI suite checks the real DSL button binding.
const weekly: EvaluationScreen = {
  fields: { weeklyRate: { type: "number" }, applyButton: { type: "button" } },
  events: {
    editCell: { from: "editing", target: "weeklyRate", trigger: "change", to: "editing" },
    applyPlan: { from: "editing", target: "applyButton", trigger: "click", to: "applied" },
  },
};
const cell = prepareTransition(weekly, "editCell", { kind: "input" });
const plan = prepareTransition(weekly, "applyPlan", { kind: "input" });
it.each(weeklyCases)(
  "同じ表示値0でも期間と試算結果は別の操作を制約する $input",
  ({ input: given, expected }) => {
    const current = { state: "editing", fields: { weeklyRate: 0 } };
    const edit = cell(
      { ...current, externalAvailability: "inPeriod" in given ? given.inPeriod : "unknown" },
      input,
    );
    const applyPlan = plan({ ...current, externalAvailability: given.previewReady }, input);
    expect(edit.kind).toBe(expected.edit === "allowed" ? "transition" : expected.edit);
    expect(applyPlan.kind).toBe(expected.apply === "allowed" ? "transition" : expected.apply);
  },
);

it("全分岐が偽の場合と先行条件が不明な場合は、いずれも更新や要求を返さない", () => {
  const step = prepareTransition(
    {
      events: { choose: { from: "ready", branches: [{ id: "yes", when: "fields.ok == true", to: "done" }] } },
    },
    "choose",
    rule,
  );
  expect(step({ state: "ready", fields: { ok: false } }, input)).toEqual({ kind: "no-match" });
  const unknown = step({ state: "ready", fields: {} }, input);
  expect(unknown.kind).toBe("inconclusive");
  expect(unknown).not.toHaveProperty("next");
  expect(unknown).not.toHaveProperty("requests");
  expect(step({ state: "ready", fields: { ok: true } }, input)).toMatchObject({
    kind: "transition",
    requests: [{ name: "record", arguments: {} }],
  });
});
