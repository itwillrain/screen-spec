import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { run, summarize } from "./trial.mjs";

test("only a complete, unaided first visit can meet the inclusive deadline", () => {
  const record = {
    participant: "first",
    attempts: 2,
    firstDiagnosticMs: 90000,
    elapsedMs: 300000,
    setupMs: 50000,
    operationMs: 200000,
    outcome: "verified",
    helped: false,
    clean: true,
  };
  assert.equal(summarize(record).withinFiveMinutes, true);
  assert.equal(summarize(record).editAndRecheckMs, 210000);
  assert.equal(summarize({ ...record, firstDiagnosticMs: null }).editAndRecheckMs, null);
  assert.equal(summarize({ ...record, elapsedMs: 300001 }).withinFiveMinutes, false);
  for (const change of [
    { participant: "developer" },
    { elapsedMs: null },
    { helped: true },
    { attempts: 1 },
    { clean: false },
    { outcome: "stopped" },
    { elapsedMs: 1 },
    { setupMs: -1 },
    { firstDiagnosticMs: 300001 },
    { firstDiagnosticMs: 49999 },
    { clean: undefined },
  ])
    assert.equal(summarize({ ...record, ...change }).withinFiveMinutes, null);
});

test("a syntax error and a fixed ceiling cannot pass the real recheck", async () => {
  const source = new URL("../../ir-verification/catalog.screen", import.meta.url);
  const original = readFileSync(source, "utf8");
  let path;
  const errors = [];
  const result = await run((file, error) => {
    path = file;
    errors.push(error);
    if (errors.length > 3) return false;
    writeFileSync(file, ["screen {", original.replace("product.limit", "3"), original][errors.length - 1]);
    return true;
  });
  assert.match(errors[0], /chair.*4.*実際.*受理/);
  assert.match(errors[1], /コンパイル/);
  assert.match(errors[2], /desk.*5/);
  assert.equal(result.outcome, "verified");
  assert.equal(result.attempts, 4);
  assert.equal(existsSync(path), false);
  assert.equal(readFileSync(source, "utf8"), original);
  console.log(result);
});

test("stopping at the initial fault is incomplete", async () => {
  const result = await run(() => false);
  assert.equal(result.outcome, "stopped");
  assert.equal(result.attempts, 1);
});

test("missing rustc yields an actionable incomplete record without an identity or stack", () => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("./trial.mjs", import.meta.url))], {
    encoding: "utf8",
    env: { ...process.env, PATH: "/nonexistent" },
  });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /rustc/);
  assert.equal(result.stderr, "");
  const record = JSON.parse(result.stdout.trim().split("\n").at(-1));
  assert.equal(record.outcome, "setup-failed");
  assert.equal(summarize(record).withinFiveMinutes, null);
});
