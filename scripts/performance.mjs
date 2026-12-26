import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const [mode, phase, directory, operation] = process.argv.slice(2);

async function measure(phase, dir, id) {
  const file = resolve(dir, "screen.view.json");
  const output = resolve(dir, "screen.mjs");
  let batch;
  let count;
  if (phase === "validate") {
    const { validateDocument } = await import("@screen-spec/core/node");
    count = 3;
    batch = async () => {
      for (let n = 0; n < count; n++) {
        const result = await validateDocument(file);
        assert.equal(result.valid, true, result.issues[0]?.message);
      }
    };
  } else if (phase === "build") {
    const { resolveDocument } = await import("@screen-spec/core/node");
    const { generateScreenModule } = await import("@screen-spec/core");
    const { transformWithOxc } = await import("vite");
    const { screen } = await resolveDocument(file);
    const compilerOptions = { target: "es2022", sourcemap: false };
    count = 3;
    let code;
    batch = async () => {
      for (let n = 0; n < count; n++) {
        const source = generateScreenModule(screen, { candidateTaskCount: "number", replace: "boolean" });
        code = (await transformWithOxc(source, "screen.ts", compilerOptions)).code;
      }
    };
    await batch();
    writeFileSync(output, code);
  } else {
    assert.equal(phase, "evaluate");
    const { createScreen } = await import(pathToFileURL(output).href);
    const runtime = createScreen();
    const inputs = [false, true].map((replace) => ({
      state: "preview",
      fields: { candidateTaskCount: 1, replace },
    }));
    for (const [i, branch] of ["append", "replace"].entries()) {
      assert.deepEqual(runtime.evaluate(id, inputs[i]), { kind: "selected", branch, to: "applied" });
    }
    count = 100000;
    batch = () => {
      let replaced = 0;
      for (let n = 0; n < count; n++) {
        const result = runtime.evaluate(id, inputs[n % 2]);
        if (result.kind === "selected" && result.branch === "replace") replaced++;
      }
      assert.equal(replaced, count / 2);
    };
  }
  await batch();
  const times = [];
  for (let i = 0; i < 9; i++) {
    const start = performance.now();
    await batch();
    times.push(((performance.now() - start) * 1000) / count);
  }
  return { us: times.sort((a, b) => a - b)[4], peakMiB: process.resourceUsage().maxRSS / 1024 };
}

async function report() {
  const { workload, regression } = await import("./workload.mjs");
  const baseline = mode && JSON.parse(readFileSync(mode, "utf8"));
  const results = {
    transform: "vite-oxc",
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    rows: {},
  };
  if (baseline) {
    for (const key of ["transform", "node", "platform", "arch"])
      assert.equal(baseline[key], results[key], key);
  }
  const dir = mkdtempSync(resolve(".screen-bench-"));
  try {
    for (const extra of [0, 300]) {
      writeFileSync(resolve(dir, "screen.view.json"), workload(extra));
      for (const phase of ["validate", "build", "evaluate"]) {
        const key = (extra ? "large." : "small.") + phase;
        const args = [fileURLToPath(import.meta.url), "--worker", phase, dir, extra ? "apply300" : "apply"];
        const row = JSON.parse(execFileSync(process.execPath, args, { encoding: "utf8" }));
        results.rows[key] = row;
        if (!baseline) continue;
        for (const [metric, floor] of [
          ["us", phase === "evaluate" ? 0.05 : 100],
          ["peakMiB", 8],
        ]) {
          const before = baseline.rows[key][metric];
          assert.ok(Number.isFinite(before) && before > 0, key + "." + metric);
          if (regression(before, row[metric], floor)) {
            console.error(key, metric, before, "→", row[metric]);
            process.exitCode = 1;
          }
        }
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return results;
}

console.log(
  JSON.stringify(mode === "--worker" ? await measure(phase, directory, operation) : await report(), null, 2),
);
