import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const compiler = process.env.SCREEN_SPEC_COMPILER;
assert.ok(compiler);
const ir = JSON.parse(
  execFileSync(compiler, [resolve(import.meta.dirname, "complete.screen"), "--ir"], { encoding: "utf8" }),
);
const single = structuredClone(ir);
single.actions[0].guard = ["==", ["get", ["connected"]], true];
const inputs = [false, true].map((connected) => ({
  state: "idle",
  fields: { connected, pending: false, todo: "ready" },
}));
const jobs = [];
for (const dist of process.argv.slice(2)) {
  const load = (file) => import(pathToFileURL(resolve(dist, file)).href);
  const { resolveOperation } = await load("compiled-operation.js");
  const { toViewerIr } = await load("viewer-ir.js");
  for (const screen of [single, ir]) {
    const { operation } = resolveOperation(toViewerIr(screen), "submit", {
      state: "idle",
      fields: Object.entries(inputs[0].fields).map(([key, value]) => [key, [value]]),
      maxInputs: 2,
    });
    const run = () => {
      let allowed = 0;
      const start = performance.now();
      for (let i = 0; i < 10000; i++) if (operation.evaluate(inputs[i % 2]).kind === "selected") allowed++;
      const elapsed = performance.now() - start;
      assert.equal(allowed, 5000);
      return elapsed;
    };
    jobs.push({ dist, guard: screen === single ? "single" : "compound", run, samples: [] });
  }
}
assert.ok(jobs.length);
for (const job of jobs) job.run();
for (let i = 0; i < 9; i++) {
  for (const job of jobs) job.samples.push(job.run());
  jobs.reverse();
}
for (const { dist, guard, samples } of jobs) {
  samples.sort((a, b) => a - b);
  console.log(
    dist,
    guard,
    "min/median/max ms per 10000",
    [samples[0], samples[4], samples[8]].map((v) => v.toFixed(2)),
  );
}
