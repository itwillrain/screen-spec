import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import {
  branchCandidates,
  calculateBranchCoverage,
  counterexampleCandidate,
  generateReplayTests,
} from "../../packages/core/dist/index.js";
import { resolveDocument } from "../../packages/core/dist/node.js";

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const json = (relative) => JSON.parse(readFileSync(path(relative), "utf8"));
await import("../pages/users/generate.mjs");
const { screen } = await resolveDocument(path("../pages/users/edit.view.json"));
const { testData } = await resolveDocument(path("../fixtures/users/edit.fixtures.yaml"));
const coverage = calculateBranchCoverage(screen, "edit", json("../pages/users/edit.edit.coverage.json"), [
  testData,
]);
const missing = branchCandidates(coverage);
assert.deepEqual(
  missing.map((c) => [c.id, c.initial.fields.role]),
  [["edit/readOnly", "viewer"]],
);
const stale = counterexampleCandidate(
  "csv-stale",
  { state: "idle", fields: {} },
  ["read-A", "refresh-B", "success-A", "success-B"],
  json("../../crates/screen-model/tests/stale.trace.json"),
);
assert.deepEqual(generateReplayTests([...missing, stale]).pending, ["edit/readOnly", "csv-stale"]);
// Reviewed independently. A late success must leave the second read pending.
const cases = [
  { ...missing[0], expected: ["viewing"] },
  { ...stale, expected: ["reading:A", "reading:B", "reading:B"] },
];
const suites = generateReplayTests(cases);
assert.deepEqual(suites.pending, []);
const samples = [];
for (let i = 0; i < 8; i++) {
  const begin = performance.now();
  for (let j = 0; j < 1000; j++) generateReplayTests(cases);
  if (i) samples.push(performance.now() - begin);
}
console.log("generation_us", samples.sort((a, b) => a - b)[3]);
const dir = mkdtempSync(path("./replay-"));
try {
  copyFileSync(path("./driver.mjs"), join(dir, "driver.mjs"));
  writeFileSync(join(dir, "generated.test.mjs"), suites.vitest);
  writeFileSync(join(dir, "generated.e2e.mjs"), suites.playwright);
  writeFileSync(
    join(dir, "playwright.config.mjs"),
    'export default { testDir:".",testMatch:"**/generated.e2e.mjs",retries:0,workers:1,outputDir:"./results",use:{channel:process.env.REPLAY_CHANNEL,actionTimeout:3000},expect:{timeout:1500} };',
  );
  const runners = [["vitest", "run", "generated.test.mjs", "--reporter=verbose"]];
  if (!process.argv.includes("--unit-only"))
    runners.push(["playwright", "test", "--config=playwright.config.mjs", "--reporter=list"]);
  for (const args of runners) {
    for (const fault of ["1", "0"]) {
      const run = spawnSync(
        process.execPath,
        [
          path(
            args[0] === "vitest"
              ? "../../node_modules/vitest/vitest.mjs"
              : "../../node_modules/@playwright/test/cli.js",
          ),
          ...args.slice(1),
        ],
        {
          cwd: dir,
          encoding: "utf8",
          timeout: 60000,
          env: { ...process.env, REPLAY_FAULT: fault, FORCE_COLOR: "0" },
        },
      );
      if (run.error) throw run.error;
      const log = run.stdout + run.stderr;
      console.log(args[0], fault === "1" ? "defective" : "fixed", run.status);
      assert.equal(run.status, fault === "1" ? 1 : 0, "\n" + log);
      assert.match(log, /csv-stale/, "\n" + log);
      assert.match(log, /edit\/readOnly/, "\n" + log);
      if (fault === "1") {
        assert.match(log, /reading:B/, "\n" + log);
        assert.match(log, /preview:A/, "\n" + log);
        assert.match(log, /1 failed/, "\n" + log);
        assert.match(log, /1 passed/, "\n" + log);
      } else assert.match(log, /2 passed/, "\n" + log);
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
