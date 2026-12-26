import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { it } from "vitest";
import { prepareOperation, type EvaluationScreen } from "../src/evaluate.js";
import { verifyOperationUnavailable } from "../src/invariant.js";
import { resolveDocument, validateDocument } from "../src/node.js";

const example = (path: string) => fileURLToPath(new URL(`../../../examples/${path}`, import.meta.url));
const json = (path: string): unknown => JSON.parse(readFileSync(example(path), "utf8"));
type Screen = EvaluationScreen & { id: string };
async function screen(path: string): Promise<Screen> {
  return ((await resolveDocument(example(path))) as { screen: Screen }).screen;
}

it("CSV と週別の独立した Fixture が v0.1 で有効", async () => {
  for (const path of ["yabane/exchange.fixtures.yaml", "yabane/weekly.fixtures.yaml"]) {
    const result = await validateDocument(example(path));
    assert.equal(result.valid, true, JSON.stringify(result.issues));
  }
});

it("ユーザー編集では Actor と編集対象ロールを独立に評価する", async () => {
  const operation = prepareOperation(await screen("pages/users/edit.screen.yaml"), "edit");
  const input = { state: "viewing", actor: "admin", fields: { role: "admin" } };
  assert.deepEqual(operation.evaluate(input), { kind: "selected", branch: "editable", to: "editing" });
  assert.deepEqual(operation.evaluate({ ...input, fields: { role: "viewer" } }), {
    kind: "selected",
    branch: "readOnly",
    to: "viewing",
  });
  assert.deepEqual(operation.evaluate({ ...input, actor: "viewer" }), {
    kind: "denied",
    reason: "permission",
  });
  assert.equal(operation.evaluate({ ...input, fields: {} }).kind, "inconclusive");
});

// Keep the v0.1 evaluator mutation test independent of the published examples.
// Canonical guards, reread transitions and fixture coverage run against Rust output in screen.e2e.mjs.
const spec: EvaluationScreen = {
  fields: { applyButton: { type: "button", enabledWhen: "fields.candidateTaskCount != 0" } },
  events: {
    apply: {
      from: "preview",
      target: "applyButton",
      branches: [
        { id: "replace", when: "fields.replace == true", to: "applied" },
        { id: "append", when: "fields.replace == false", to: "applied" },
      ],
    },
  },
};

it("v0.1 の条件は未観測と明示的な0を区別する", () => {
  const operation = prepareOperation(spec, "apply");
  const evaluate = (fields: Record<string, unknown>) => operation.evaluate({ state: "preview", fields });
  assert.deepEqual(evaluate({ candidateTaskCount: 0, replace: false }), {
    kind: "denied",
    reason: "enabled",
  });
  assert.equal(evaluate({}).kind, "inconclusive");
  assert.deepEqual(evaluate({ candidateTaskCount: 1, replace: true }), {
    kind: "selected",
    branch: "replace",
    to: "applied",
  });
});

it("失敗状態の操作禁止を検証し、状態制約を壊すと旧候補の反例が出る", () => {
  const domain = json("yabane/exchange.failed.domain.json");
  const report = verifyOperationUnavailable(spec, "apply", domain);
  assert.equal(report.status, "verified");
  assert.deepEqual(report.counts, { denied: 4, allowed: 0, inconclusive: 0 });
  const apply = spec.events?.apply;
  if (!apply) throw new Error("apply missing");
  const broken = { ...spec, events: { ...spec.events, apply: { ...apply, from: "failed" } } };
  const counterexample = verifyOperationUnavailable(broken, "apply", domain);
  assert.equal(counterexample.status, "counterexample");
  assert.deepEqual(counterexample.counterexample?.input.fields, { candidateTaskCount: 1, replace: false });
  assert.deepEqual(counterexample.counterexample?.result, {
    kind: "selected",
    branch: "append",
    to: "applied",
  });
});
