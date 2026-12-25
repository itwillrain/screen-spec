import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { it } from "vitest";
import { prepareOperation, type EvaluationScreen } from "../src/evaluate.js";
import { calculateBranchCoverage } from "../src/branch-coverage.js";
import { verifyOperationUnavailable } from "../src/invariant.js";
import { resolveDocument, validateDocument } from "../src/node.js";

const example = (path: string) => fileURLToPath(new URL(`../../../examples/${path}`, import.meta.url));
const json = (path: string): unknown => JSON.parse(readFileSync(example(path), "utf8"));
type Screen = EvaluationScreen & { id: string };
async function screen(path: string): Promise<Screen> {
  return ((await resolveDocument(example(path))) as { screen: Screen }).screen;
}

it("M11: CSV サンプルと Fixture が既存 v0.1 で有効", async () => {
  for (const path of ["yabane/exchange.screen.yaml", "yabane/exchange.fixtures.yaml"]) {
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

it("CSV 反映は候補ありの preview でのみ可能。入力不足を不可とみなさない", async () => {
  const apply = prepareOperation(await screen("yabane/exchange.screen.yaml"), "apply");
  const input = { state: "preview", fields: { candidateTaskCount: 1, replace: false } };
  assert.deepEqual(apply.evaluate(input), { kind: "selected", branch: "append", to: "applied" });
  assert.deepEqual(apply.evaluate({ ...input, fields: { ...input.fields, replace: true } }), {
    kind: "selected",
    branch: "replace",
    to: "applied",
  });
  assert.deepEqual(apply.evaluate({ ...input, fields: { ...input.fields, candidateTaskCount: 0 } }), {
    kind: "denied",
    reason: "enabled",
  });
  assert.equal(apply.evaluate({ ...input, fields: {} }).kind, "inconclusive");
  for (const state of ["idle", "reading", "failed", "applied"]) {
    assert.deepEqual(apply.evaluate({ ...input, state }), { kind: "denied", reason: "state" });
  }
});

it("再読込失敗までの遷移先は求められるが候補消去の実行結果は得られない", async () => {
  const spec = await screen("yabane/exchange.screen.yaml");
  const input = { state: "idle", fields: { candidateTaskCount: 0, replace: false } };
  const first = prepareOperation(spec, "readFirst").evaluate(input);
  assert.deepEqual(first, { kind: "selected", to: "reading" });
  if (first.kind !== "selected") throw new Error("readFirst not selected");
  const success = prepareOperation(spec, "readSucceeded").evaluate({ ...input, state: first.to });
  assert.deepEqual(success, { kind: "selected", to: "preview" });
  if (success.kind !== "selected") throw new Error("readSucceeded not selected");
  // 1 は外部観測から供給する。readSucceeded の expects から生成しない。
  const previous = { state: success.to, fields: { candidateTaskCount: 1, replace: false } };
  const again = prepareOperation(spec, "readAgain").evaluate(previous);
  assert.deepEqual(again, { kind: "selected", to: "reading" });
  if (again.kind !== "selected") throw new Error("readAgain not selected");
  assert.equal(previous.fields.candidateTaskCount, 1);
  const failed = prepareOperation(spec, "readFailed").evaluate({ ...previous, state: again.to });
  assert.deepEqual(failed, { kind: "selected", to: "failed" });
  if (failed.kind !== "selected") throw new Error("readFailed not selected");
  // 旧候補が残った仮の入力でも状態により不可。この結果だけでは消去を証明できない。
  const apply = prepareOperation(spec, "apply");
  assert.deepEqual(apply.evaluate({ ...previous, state: failed.to }), { kind: "denied", reason: "state" });
  assert.deepEqual(apply.evaluate({ state: failed.to, fields: input.fields }), {
    kind: "denied",
    reason: "state",
  });
});

it("失敗状態の操作禁止を検証し、状態制約を壊すと旧候補の反例が出る", async () => {
  const spec = await screen("yabane/exchange.screen.yaml");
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

it("追加・入替の分岐網羅率は観測 Fixture で計算し、計画更新の正しさとは区別する", async () => {
  const spec = await screen("yabane/exchange.screen.yaml");
  const data = (
    (await resolveDocument(example("yabane/exchange.fixtures.yaml"))) as {
      testData: { fixtures: unknown[]; screen: string };
    }
  ).testData;
  const config = json("yabane/exchange.apply.coverage.json");
  const partial = calculateBranchCoverage(spec, "apply", config, [
    { ...data, fixtures: data.fixtures.slice(0, 1) },
  ]);
  assert.equal(partial.ratio, 0.5);
  assert.deepEqual(partial.branches.find((branch) => branch.id === "replace")?.missingExample?.fields, {
    candidateTaskCount: 1,
    replace: true,
  });
  const full = calculateBranchCoverage(spec, "apply", config, [data]);
  assert.equal(full.ratio, 1);
  assert.equal(full.domainComplete, true);
  assert.deepEqual(full.diagnostics.counts, { selected: 2, denied: 2, noMatch: 0, inconclusive: 0 });
  assert.deepEqual(
    full.fixtures.map((fixture) => fixture.result),
    [
      { kind: "selected", branch: "append", to: "applied" },
      { kind: "selected", branch: "replace", to: "applied" },
    ],
  );
});
