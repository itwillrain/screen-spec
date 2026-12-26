import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { test } from "node:test";
import { ciTime, compareWork } from "./measure.mjs";

const job = {
  status: "completed",
  conclusion: "failure",
  created_at: "2026-12-25T23:59:55Z",
  started_at: "2026-12-26T00:00:02Z",
  completed_at: "2026-12-26T00:01:02Z",
};
test("count failed jobs and distinguish missing times from zero", () => {
  assert.deepEqual(ciTime(job), { result: "failure", wait: 7, run: 60 });
  assert.equal(ciTime({ ...job, created_at: job.started_at }).wait, 0);
  assert.equal(ciTime({ ...job, created_at: null }).wait, null);
  assert.equal(ciTime({ ...job, status: "queued", started_at: null }).run, null);
  assert.throws(() => ciTime({ ...job, started_at: job.created_at, completed_at: "2026-12-20T00:00:00Z" }));
});
const row = {
  person: "A",
  method: "manual",
  order: 1,
  passed: true,
  active: 100,
  wait: 10,
  edits: 2,
  sync: 0,
};
const pair = [row, { ...row, method: "dsl", order: 2, active: 70, wait: 99, edits: 3 }];
const trial = { kind: "spec", task: "route", revision: "a".repeat(40), rows: pair };
test("use medians of active work only, preserving automatic waits and sync counts", () => {
  const reverse = pair.map((r) => ({ ...r, person: "B", order: 3 - r.order, active: r.active * 2 }));
  const result = compareWork({ ...trial, rows: [...pair, ...reverse] });
  assert.equal(result.people, 2);
  assert.deepEqual(result.manual.active, { median: 150, max: 200 });
  assert.equal(result.dsl.wait.median, 99);
  assert.equal(result.dsl.sync.max, 0);
  assert.equal(result.reductionPercent, 30);
});
test("do not silently drop incomplete trials, missing time, or zero baseline", () => {
  for (const rows of [
    [],
    [row],
    [row, { ...pair[1], passed: false }],
    [row, { ...pair[1], active: null }],
    [{ ...row, active: 0 }, pair[1]],
  ]) {
    assert.equal(compareWork({ ...trial, rows }).reductionPercent, null);
  }
});
test("reject duplicate methods, duplicate order, bad counts and mixed cohorts", () => {
  for (const extra of [
    { method: "manual" },
    { order: 1 },
    { edits: 1.5 },
    { wait: -1 },
    { kind: "fix" },
    { revision: "other" },
  ]) {
    assert.throws(() => compareWork({ ...trial, rows: [row, { ...pair[1], ...extra }] }));
  }
});
test("CLI preserves both run ID and seconds, rejects partial responses", () => {
  function invoke(totalCount) {
    return spawnSync(process.execPath, [fileURLToPath(new URL("./measure.mjs", import.meta.url)), "ci"], {
      encoding: "utf8",
      input: JSON.stringify({
        total_count: totalCount,
        jobs: [{ ...job, run_id: 123, run_attempt: 1, name: "check" }],
      }),
    });
  }
  assert.deepEqual(JSON.parse(invoke(1).stdout), {
    runId: 123,
    attempt: 1,
    job: "check",
    result: "failure",
    wait: 7,
    run: 60,
  });
  assert.notEqual(invoke(2).status, 0);
});
