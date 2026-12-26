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

// Compatibility only. The canonical behavior is tested against compiled screens in screen.e2e.mjs.
const compatibilityFile = fileURLToPath(new URL("./fixtures/exchange-v01.view.json", import.meta.url));
const { screen: legacy } = (await resolveDocument(compatibilityFile)) as { screen: Screen };

it("v0.1 互換の固定入力と独立した Fixture が有効", async () => {
  for (const path of [
    compatibilityFile,
    example("yabane/exchange.fixtures.yaml"),
    example("yabane/weekly.fixtures.yaml"),
  ]) {
    const result = await validateDocument(path);
    assert.equal(result.valid, true, JSON.stringify(result.issues));
  }
});

it("ユーザー編集では Actor と編集対象ロールを独立に評価する", async () => {
  const operation = prepareOperation(await screen("pages/users/edit.view.json"), "edit");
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

it("v0.1 互換: CSV 反映は候補ありの preview でのみ可能。入力不足を不可とみなさない", () => {
  const apply = prepareOperation(legacy, "apply");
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

it("v0.1 互換: 再読込失敗までの遷移先は求められるが候補消去の実行結果は得られない", () => {
  const input = { state: "idle", fields: { candidateTaskCount: 0, replace: false } };
  const first = prepareOperation(legacy, "readFirst").evaluate(input);
  assert.deepEqual(first, { kind: "selected", to: "reading" });
  if (first.kind !== "selected") throw new Error("readFirst not selected");
  const success = prepareOperation(legacy, "readSucceeded").evaluate({ ...input, state: first.to });
  assert.deepEqual(success, { kind: "selected", to: "preview" });
  if (success.kind !== "selected") throw new Error("readSucceeded not selected");
  // 1 は外部観測から供給する。readSucceeded の expects から生成しない。
  const previous = { state: success.to, fields: { candidateTaskCount: 1, replace: false } };
  const again = prepareOperation(legacy, "readAgain").evaluate(previous);
  assert.deepEqual(again, { kind: "selected", to: "reading" });
  if (again.kind !== "selected") throw new Error("readAgain not selected");
  assert.equal(previous.fields.candidateTaskCount, 1);
  const failed = prepareOperation(legacy, "readFailed").evaluate({ ...previous, state: again.to });
  assert.deepEqual(failed, { kind: "selected", to: "failed" });
  if (failed.kind !== "selected") throw new Error("readFailed not selected");
  // 旧候補が残った仮の入力でも状態により不可。この結果だけでは消去を証明できない。
  const apply = prepareOperation(legacy, "apply");
  assert.deepEqual(apply.evaluate({ ...previous, state: failed.to }), { kind: "denied", reason: "state" });
  assert.deepEqual(apply.evaluate({ state: failed.to, fields: input.fields }), {
    kind: "denied",
    reason: "state",
  });
});

it("v0.1 互換: 失敗状態の操作禁止を検証し、状態制約を壊すと旧候補の反例が出る", () => {
  const domain = json("yabane/exchange.failed.domain.json");
  const report = verifyOperationUnavailable(legacy, "apply", domain);
  assert.equal(report.status, "verified");
  assert.deepEqual(report.counts, { denied: 4, allowed: 0, inconclusive: 0 });
  const apply = legacy.events?.apply;
  if (!apply) throw new Error("apply missing");
  const broken = { ...legacy, events: { ...legacy.events, apply: { ...apply, from: "failed" } } };
  const counterexample = verifyOperationUnavailable(broken, "apply", domain);
  assert.equal(counterexample.status, "counterexample");
  assert.deepEqual(counterexample.counterexample?.input.fields, { candidateTaskCount: 1, replace: false });
  assert.deepEqual(counterexample.counterexample?.result, {
    kind: "selected",
    branch: "append",
    to: "applied",
  });
});

it("v0.1 互換: 追加・入替の分岐網羅率は観測 Fixture で計算し、計画更新の正しさとは区別する", async () => {
  const data = (
    (await resolveDocument(example("yabane/exchange.fixtures.yaml"))) as {
      testData: { fixtures: unknown[]; screen: string };
    }
  ).testData;
  const config = json("yabane/exchange.apply.coverage.json");
  const partial = calculateBranchCoverage(legacy, "apply", config, [
    { ...data, fixtures: data.fixtures.slice(0, 1) },
  ]);
  assert.equal(partial.ratio, 0.5);
  assert.deepEqual(partial.branches.find((branch) => branch.id === "replace")?.missingExample?.fields, {
    candidateTaskCount: 1,
    replace: true,
  });
  const full = calculateBranchCoverage(legacy, "apply", config, [data]);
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
