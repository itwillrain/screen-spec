import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { it } from "vitest";
import { prepareSequenceSearch, type SequenceStep, type TransitionCase } from "../src/sequence.js";
import { resolveDocument } from "../src/node.js";
import type { EvaluationScreen } from "../src/evaluate.js";
import { prepareTransition, type TransitionRule } from "../src/transition.js";

const path = fileURLToPath(new URL("../../../examples/yabane/exchange.screen.yaml", import.meta.url));
const { screen } = (await resolveDocument(path)) as { screen: EvaluationScreen };
const start = {
  kind: "input",
  set: { candidate: null, candidateTaskCount: 0, error: null },
  request: { name: "parseCsv", arguments: { csv: "string" } },
} as const satisfies TransitionRule;
const first = prepareTransition(screen, "readFirst", start);
const again = prepareTransition(screen, "readAgain", start);
const success = prepareTransition(screen, "readSucceeded", {
  kind: "outcome",
  copy: { candidate: "string", candidateTaskCount: "number" },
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
  assert.deepEqual(preview.next, {
    state: "preview",
    fields: { ...empty, candidate: "UI", candidateTaskCount: 1 },
  });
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
    kind: "invalid-value",
    at: ["input", "csv"],
    reason: "missing",
    expected: "string",
  });
});

it("不正な外部結果は一部だけ反映しない", () => {
  const reading = { state: "reading", fields: Object.freeze({ ...empty }) };
  for (const count of ["1", NaN, null]) {
    const result = success(reading, {
      kind: "outcome",
      fields: { candidate: "UI", candidateTaskCount: count },
    });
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
  assert.throws(
    () => prepareTransition(screen, "readFirst", { ...start, copy: { candidate: "string" } }),
    /candidate/,
  );
  assert.throws(
    () => prepareTransition(screen, "readFirst", { kind: "input", set: { count: Infinity } }),
    /count/,
  );
});

function exchangeSearch(broken: boolean, extra: TransitionCase[] = []) {
  const events = screen.events!;
  const model = broken
    ? { ...screen, events: { ...events, apply: { ...events.apply, from: "failed" } } }
    : screen;
  return prepareSequenceSearch(model, [
    ...extra,
    { eventId: "apply", rule: { kind: "input" }, message: { kind: "input", fields: {} } },
    {
      eventId: "readFailed",
      rule: { kind: "outcome", copy: { error: "string" } },
      message: { kind: "outcome", fields: { error: "missing-days" } },
    },
    {
      eventId: "readAgain",
      rule: broken ? { ...start, set: {} } : start,
      message: { kind: "input", fields: { csv: "task\nUX" } },
    },
    {
      eventId: "readSucceeded",
      rule: { kind: "outcome", copy: { candidate: "string", candidateTaskCount: "number" } },
      message: parsed,
    },
    { eventId: "readFirst", rule: start, message: file },
  ]);
}

const forbidden = (step: SequenceStep) => step.before.state === "failed" && step.eventId === "apply";

it("M14: 旧候補の反映に至る最短の5操作を返し、修正版では循環を含めて探索を終える", () => {
  const search = exchangeSearch(true);
  const report = search(initial, forbidden);
  assert.equal(report.status, "counterexample");
  assert.equal(report.depth, 5);
  assert.deepEqual(
    report.counterexample?.map((s) => s.eventId),
    ["readFirst", "readSucceeded", "readAgain", "readFailed", "apply"],
  );
  assert.equal(report.counterexample?.[4].before.fields.candidate, "UI");
  assert.equal(report.counterexample?.[4].result.branch, "append");
  assert.deepEqual(search(initial, forbidden), report);
  const fixed = exchangeSearch(false)(initial, forbidden);
  assert.equal(fixed.status, "verified");
  assert.equal(fixed.exhaustive, true);
  assert.equal(fixed.visited, 5);
  assert.equal(fixed.evaluated, 25);
  assert.equal(fixed.unknown, 0);
});

it("深さと件数の上限を区別し、最後の試行で得た反例を保持する", () => {
  const search = exchangeSearch(true);
  const shallow = search(initial, forbidden, { maxDepth: 4 });
  assert.equal(shallow.status, "inconclusive");
  assert.equal(shallow.stop, "depth-limit");
  assert.equal(shallow.depth, 4);
  const short = search(initial, forbidden, { maxEvaluations: 1 });
  assert.equal(short.status, "inconclusive");
  assert.equal(short.stop, "evaluation-limit");
  assert.equal(short.evaluated, 1);
  const { evaluated } = search(initial, forbidden);
  assert.equal(search(initial, forbidden, { maxEvaluations: evaluated }).status, "counterexample");
  for (const n of [0, -1, 1.5, Infinity, NaN, 100001]) {
    assert.throws(() => search(initial, forbidden, { maxDepth: n }), RangeError);
    assert.throws(() => search(initial, forbidden, { maxEvaluations: n }), RangeError);
  }
});

it("無効な入力を報告し、別経路の反例の探索を続ける", () => {
  const invalid: TransitionCase = {
    eventId: "readFirst",
    rule: start,
    message: { kind: "input", fields: {} },
  };
  const result = exchangeSearch(false, [invalid])(initial, forbidden);
  assert.equal(result.status, "inconclusive");
  assert.equal(result.unknown, 1);
  assert.equal(result.firstUnknown?.result.kind, "invalid-value");
  assert.equal(exchangeSearch(true, [invalid])(initial, forbidden).status, "counterexample");
});

it("空の探索対象を拒否し、不明なイベントで安全を断定しない", () => {
  assert.throws(() => prepareSequenceSearch(screen, []), RangeError);
  const search = prepareSequenceSearch(screen, [{ eventId: "unknown", rule: start, message: file }]);
  assert.equal(search(initial, forbidden).status, "inconclusive");
  assert.throws(() => search({ state: "idle", fields: { invalid: NaN } }, forbidden), TypeError);
});

it("既知の観測点に戻る遷移も検査する", () => {
  const report = exchangeSearch(false)(initial, (step) => step.eventId === "readAgain");
  assert.equal(report.status, "counterexample");
  assert.deepEqual(
    report.counterexample?.map((step) => step.eventId),
    ["readFirst", "readSucceeded", "readAgain"],
  );
});

it("生成した操作列と検証器で再読込・拒否・引数・全項目が一致する", async () => {
  const { generateScreenModule } = await import("../src/generate-screen.js");
  const { readFileSync } = await import("node:fs");
  const { createTransitions } = await import("./fixtures/flow.generated.js");
  const rules = {
    readFirst: start,
    readAgain: start,
    readSucceeded: { kind: "outcome", copy: { candidate: "string", candidateTaskCount: "number" } },
    apply: { kind: "input" },
  } as const;
  assert.equal(
    generateScreenModule(screen, {}, rules),
    readFileSync(new URL("./fixtures/flow.generated.ts", import.meta.url), "utf8"),
  );
  const generated = createTransitions();
  const verifier = { readFirst: first, readAgain: again, readSucceeded: success, apply };
  let current: import("../src/evaluate.js").EvaluationInput = initial;
  for (const [id, message, kind] of [
    ["apply", file, "denied"],
    ["readFirst", parsed, "invalid-message"],
    ["readFirst", file, "transition"],
    ["readSucceeded", { kind: "outcome", fields: { candidate: "UI" } }, "invalid-value"],
    ["readSucceeded", parsed, "transition"],
    ["readAgain", file, "transition"],
    ["readSucceeded", parsed, "transition"],
    ["apply", file, "transition"],
  ] as const) {
    const result = generated[id](current, message);
    assert.deepEqual(result, verifier[id](current, message));
    assert.equal(result.kind, kind);
    if (result.kind === "transition") {
      current = result.next;
      if (id === "readAgain") {
        assert.deepEqual(current.fields, empty);
        assert.deepEqual(result.requests, [{ name: "parseCsv", arguments: file.fields }]);
      }
    }
  }
  assert.equal(current.state, "applied");
});

it("専用DSLと同じ判定表でCSV応答の欠損・0件・追加・入替を区別する", () => {
  const cases = new URL("../../../crates/screen-model/tests/exchange-apply.csv", import.meta.url);
  const rows = readFileSync(cases, "utf8").trim().split(/\r?\n/).slice(1);
  assert.equal(rows.length, 8);
  for (const row of rows) {
    const [count, replace, expected] = row.split(",");
    assert.ok(count && (replace === "true" || replace === "false"));
    const reading = { state: "reading", fields: { ...empty, replace: replace === "true" } };
    const fields =
      count === "missing" ? { candidate: "new" } : { candidate: "new", candidateTaskCount: Number(count) };
    const result = success(reading, { kind: "outcome", fields });
    if (expected === "invalid") {
      assert.equal(result.kind, "invalid-value", row);
      assert.deepEqual(result.at, ["input", "candidateTaskCount"]);
      assert.equal(result.reason, "missing");
      assert.ok(!("next" in result || "requests" in result));
      continue;
    }
    assert.equal(result.kind, "transition", row);
    assert.equal(result.next.state, "preview");
    const applied = apply(result.next, { kind: "input", fields: {} });
    if (expected === "denied") {
      assert.deepEqual(applied, { kind: "denied", reason: "enabled" });
    } else {
      assert.equal(applied.kind, "transition", row);
      assert.equal(applied.branch, expected);
      assert.equal(applied.next.state, "applied");
    }
  }
});
