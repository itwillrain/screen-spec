import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

function median(count, run) {
  const batch = () => {
    for (let i = 0; i < count; i++) run(i);
  };
  batch();
  return Array.from({ length: 9 }, () => {
    const start = performance.now();
    batch();
    return ((performance.now() - start) * 1000) / count;
  }).sort((a, b) => a - b)[4];
}

async function measure(file, id, mode) {
  const { create } = await import(pathToFileURL(file).href);
  const inputs = [false, true].map((replace) => ({
    state: "preview",
    fields: { candidateTaskCount: 1, replace },
  }));
  const message = { kind: "input", fields: { candidate: "UI" } };
  let runtime;
  const init = median(100, () => {
    runtime = create();
  });
  const operate =
    mode === "full" ? (input) => runtime[id](input, message) : (input) => runtime.evaluate(id, input);
  if (mode === "full") {
    const result = operate(inputs[0]);
    assert.equal(result.next.fields.applied, true);
    assert.deepEqual(result.requests, [{ name: "updatePlan", arguments: { candidate: "UI" } }]);
  }
  let replaced = 0;
  const operation = median(100000, (i) => {
    if (operate(inputs[i % 2]).branch === "replace") replaced++;
  });
  assert.equal(replaced, 500000);
  return { init, operation, peakMiB: process.resourceUsage().maxRSS / 1024 };
}

async function report(dir, extra) {
  const { workload } = await import("./workload.mjs");
  const { resolveDocument } = await import("@screen-spec/core/node");
  const { generateScreenModule } = await import("@screen-spec/core");
  const { build } = await import("vite");
  const path = resolve(dir, "screen.view.json");
  writeFileSync(path, workload(extra));
  const { screen } = await resolveDocument(path);
  const id = extra ? "apply300" : "apply";
  const rules = Object.fromEntries(
    Object.keys(screen.events)
      .filter((key) => key.startsWith("apply"))
      .map((key) => [
        key,
        {
          kind: "input",
          set: { applied: true },
          request: { name: "updatePlan", arguments: { candidate: "string" } },
        },
      ]),
  );
  const entry = resolve(dir, "entry.ts");
  const file = resolve(dir, "bundle.mjs");
  let baseline;
  for (const mode of ["plain", "unused", "full"]) {
    let source;
    const generate = median(20, () => {
      source = generateScreenModule(screen, {}, mode === "plain" ? {} : rules);
    });
    writeFileSync(resolve(dir, "screen.ts"), source);
    writeFileSync(
      entry,
      "export { " +
        (mode === "full" ? "createTransitions" : "createScreen") +
        ' as create } from "./screen.ts";',
    );
    const [result] = await build({
      configFile: false,
      logLevel: "error",
      build: { write: false, minify: "oxc", lib: { entry, formats: ["es"], fileName: "runtime" } },
    });
    assert.equal(result.output.length, 1);
    const code = result.output[0].code;
    assert.equal(code.includes("updatePlan"), mode === "full");
    assert.equal(code.includes("Duplicate transition assignment"), mode === "full");
    if (mode === "plain") baseline = code;
    if (mode === "unused") assert.equal(code === baseline, true, "unused transitions changed the bundle");
    writeFileSync(file, code);
    const run = execFileSync(process.execPath, [process.argv[1], file, id, mode], { encoding: "utf8" });
    console.log({
      extra,
      mode,
      generate,
      bytes: Buffer.byteLength(code),
      gzip: gzipSync(code).length,
      ...JSON.parse(run),
    });
  }
}
if (process.argv[2]) console.log(JSON.stringify(await measure(...process.argv.slice(2))));
else {
  const dir = mkdtempSync(resolve("packages/core/dist/.runtime-"));
  try {
    for (const extra of [0, 300]) await report(dir, extra);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
