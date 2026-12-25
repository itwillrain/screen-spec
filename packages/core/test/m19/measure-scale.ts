import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { transformWithOxc } from "vite";
import { generateScreenModule } from "../../src/generate-screen.js";
import type { ScreenRuntime } from "../../src/runtime.js";
import { readModel } from "./notation.js";
import { fixture, formats, project } from "./scale.js";

function median(fn: () => void, repeat = 1) {
  fn();
  const times = [];
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    for (let n = 0; n < repeat; n++) fn();
    times.push((performance.now() - start) / repeat);
  }
  return +times.sort((a, b) => a - b)[2].toFixed(5);
}
async function run(format: (typeof formats)[number], screens: number, count: number) {
  const sources = Array.from({ length: screens }, (_, i) => fixture(format, i, count, "before"));
  const last = screens - 1;
  const changed = fixture(format, last, count, "after");
  const bad = fixture(format, last, count, "error");
  const id = "e" + (count - 1);
  const full = median(() => {
    let total = 0;
    for (const source of sources) total += readModel(format, source)[0].events.length;
    assert.equal(total, screens * count);
  });
  const edit = median(() => {
    readModel(format, changed);
  }, 10);
  const diagnostic = median(() => {
    assert.throws(() => readModel(format, bad), { message: "s" + last + "." + id + " unknown state typo" });
  }, 10);
  const model = readModel(format, changed)[0];
  let source = "";
  const generate = median(() => {
    source = generateScreenModule(project(model));
  }, 10);
  const code = (await transformWithOxc(source, "screen.ts", { target: "es2022", sourcemap: false })).code;
  const dir = mkdtempSync(fileURLToPath(new URL("./.measure-", import.meta.url)));
  try {
    const file = dir + "/screen.mjs";
    writeFileSync(file, code);
    const { createScreen } = (await import(pathToFileURL(file).href)) as {
      createScreen: () => ScreenRuntime;
    };
    const init = median(
      () => {
        createScreen();
      },
      count === 300 ? 1 : 20,
    );
    const runtime = createScreen();
    const inputs = [0, 1].map((value) => ({ state: "editing", fields: { ["f" + (count - 1)]: value } }));
    assert.deepEqual(runtime.evaluate(id, inputs[0]), { kind: "selected", to: "applied" });
    assert.deepEqual(runtime.evaluate(id, inputs[1]), { kind: "denied", reason: "enabled" });
    const operation = median(() => {
      let hits = 0;
      for (let i = 0; i < 100000; i++) if (runtime.evaluate(id, inputs[i % 2]).kind === "selected") hits++;
      assert.equal(hits, 50000);
    });
    console.log(
      JSON.stringify({
        format,
        screens,
        count,
        fullMs: full,
        editMs: edit,
        diagnosticMs: diagnostic,
        generateMs: generate,
        initMs: init,
        operationNs: Math.round(operation * 10),
        rssMiB: Math.round(process.resourceUsage().maxRSS / 1024),
      }),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const selected = process.argv[2];
if (selected) {
  const format = formats.find((x) => x === selected);
  assert(format);
  await run(format, Number(process.argv[3]), Number(process.argv[4]));
} else {
  for (const [screens, count] of [
    [1, 3],
    [1, 300],
    [180, 300],
  ]) {
    for (const format of formats)
      execFileSync(
        process.execPath,
        ["--import", "tsx", fileURLToPath(import.meta.url), format, String(screens), String(count)],
        { stdio: "inherit" },
      );
  }
}
