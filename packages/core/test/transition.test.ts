import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { it } from "vitest";
import { resolveDocument } from "../src/node.js";
import type { EvaluationScreen } from "../src/evaluate.js";
import { prepareTransition, type TransitionRule } from "../src/transition.js";

const path = fileURLToPath(new URL("../../../examples/yabane/exchange.screen.yaml", import.meta.url));
const { screen } = await resolveDocument(path) as { screen: EvaluationScreen };
const start = {
  kind: "input",
  set: { candidate: null, candidateTaskCount: 0, error: null },
  request: { name: "parseCsv", arguments: { csv: "string" } },
} as const satisfies TransitionRule;
const first = prepareTransition(screen, "readFirst", start);
const again = prepareTransition(screen, "readAgain", start);
const success = prepareTransition(screen, "readSucceeded", {
  kind: "outcome", copy: { candidate: "string", candidateTaskCount: "number" },
});
const failure = prepareTransition(screen, "readFailed", { kind: "outcome", copy: { error: "string" } });
const apply = prepareTransition(screen, "apply", { kind: "input" });
const initial = Object.freeze({ state: "idle", fields: Object.freeze({ plan: "existing", replace: false }) });
const file = { kind: "input", fields: { csv: "task,days\nUI,5" } } as const;
const parsed = { kind: "outcome", fields: { candidate: "UI", candidateTaskCount: 1 } } as const;
const empty = { plan: "existing", replace: false, candidate: null, candidateTaskCount: 0, error: null };

it("読込を再現し、再読込の開始時点で旧候補を破棄し、失敗後も計画を保持する", () => {
  const reading = first(initial, file);
  assert.deepEqual(first(initial, file), reading);
  assert.equal(reading.kind, "transition");
  assert.deepEqual(reading.next, { state: "reading", fields: empty });
  assert.deepEqual(reading.requests, [{ name: "parseCsv", arguments: { csv: "task,days\nUI,5" } }]);
  const preview = success(reading.next, parsed);
  assert.equal(preview.kind, "transition");
  assert.deepEqual(preview.requests, []);
  assert.deepEqual(preview.next, { state: "preview", fields: { ...empty, candidate: "UI", candidateTaskCount: 1 } });
  const applied = apply(preview.next, { kind: "input", fields: {} });
  assert.equal(applied.kind, "transition");
  assert.equal(applied.branch, "append");
  const retry = again(preview.next, { kind: "input", fields: { csv: "task\nUX", extra: "ignore" } });
  assert.equal(retry.kind, "transition");
  assert.deepEqual(retry.next, { state: "reading", fields: empty });
  assert.deepEqual(retry.requests, [{ name: "parseCsv", arguments: { csv: "task\nUX" } }]);
  assert.equal(preview.next.fields.candidate, "UI");
  const failed = failure(retry.next, { kind: "outcome", fields: { error: "missing-days" } });
  assert.equal(failed.kind, "transition");
  assert.deepEqual(failed.next, { state: "failed", fields: { ...empty, error: "missing-days" } });
  assert.deepEqual(failed.requests, []);
  assert.deepEqual(apply(failed.next, { kind: "input", fields: {} }), { kind: "denied", reason: "state" });
});

it("異なる状態や入力種別では遷移も要求も返さない", () => {
  assert.deepEqual(success(initial, parsed), { kind: "denied", reason: "state" });
  assert.deepEqual(first(initial, parsed), { kind: "invalid-message", expected: "input" });
  assert.deepEqual(first(initial, { ...file, fields: {} }), {
    kind: "invalid-value", at: ["input", "csv"], reason: "missing", expected: "string",
  });
});

it("不正な外部結果は一部だけ反映しない", () => {
  const reading = { state: "reading", fields: Object.freeze({ ...empty }) };
  for (const count of ["1", NaN, null]) {
    const result = success(reading, { kind: "outcome", fields: { candidate: "UI", candidateTaskCount: count } });
    assert.equal(result.kind, "invalid-value");
    assert.deepEqual(result.at, ["input", "candidateTaskCount"]);
    assert.deepEqual(reading.fields, empty);
  }
});

it("更新規則を省くと expects があっても旧候補は消えない", () => {
  const broken = prepareTransition(screen, "readAgain", { kind: "input" });
  const result = broken({ state: "preview", fields: parsed.fields }, file);
  assert.equal(result.kind, "transition");
  assert.equal(result.next.fields.candidateTaskCount, 1);
});

it("更新先の重複と非有限数は準備時に拒否する", () => {
  assert.throws(() => prepareTransition(screen, "readFirst", { ...start, copy: { candidate: "string" } }), /candidate/);
  assert.throws(() => prepareTransition(screen, "readFirst", { kind: "input", set: { count: Infinity } }), /count/);
});
