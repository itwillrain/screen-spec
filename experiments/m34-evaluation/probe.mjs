// Run against a disposable copy of the M34.1 experiment, never a working tree.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const root = process.argv[2];
assert.ok(root, "Pass the pinned source directory");
const inputs = JSON.parse(readFileSync(new URL("./cases.json", import.meta.url), "utf8"));
const suite = "experiments/m34-1/semantics.node-test.mjs";
const files = [
  suite,
  "experiments/m34-1/editor.mjs",
  "experiments/m34-1/handoff.json",
  "docs/domain/action-grammar.md",
  "crates/screen-model/src/screen.ebnf",
];
const ids = new Set(inputs.cases.map(([id]) => id));
assert.equal(ids.size, 11);
assert.equal(inputs.violations.length, 6);
assert.equal(inputs.controls.length, 3);
const scratch = mkdtempSync(join(tmpdir(), "forms-"));
try {
  const hash = createHash("sha256");
  for (const file of files) {
    const source = readFileSync(join(root, file), "utf8").replaceAll("\r\n", "\n").trimEnd();
    hash.update(file).update("\0").update(source).update("\0");
    mkdirSync(dirname(join(scratch, file)), { recursive: true });
    writeFileSync(join(scratch, file), source + "\n");
  }
  assert.equal(hash.digest("hex"), "d53a06a2bff4debb61f45017f0b10fb6c08af9e413ab632205f95abe74ecbb73");
  const tests = readFileSync(join(scratch, suite), "utf8");
  const probe = `
test("FORMS review", () => {
  const edited = withRoute.replace("&& agreed", "&& agreed && routeChecked");
  assert.equal(edited.split("routeChecked").length - 1, 3);
  check(edited);
  assert.throws(() => check(edited.replace("&& routeChecked", "&& missingName")), { code: "unbound" });
  const samples = JSON.parse(process.env.FORMS_SAMPLES);
  for (const [id, label, before, after] of samples) {
    assert.equal(edited.split(before).length, 2, label);
    const variant = edited.replace(before, after);
    assert.notEqual(variant, edited);
    let result = "accepted";
    try {
      check(variant);
    } catch (error) {
      if (!error.code || !Number.isInteger(error.offset)) throw error;
      result = error.code;
    }
    console.log("FORMS", id, label, result);
  }
});
`;
  const samples = [...inputs.violations, ...inputs.controls];
  for (const [id] of samples) assert.ok(ids.has(id));
  const target = join(scratch, suite);
  writeFileSync(target, tests + probe);
  const run = spawnSync(process.execPath, ["--test", "--test-reporter=tap", target], {
    encoding: "utf8",
    env: { ...process.env, FORMS_SAMPLES: JSON.stringify(samples) },
  });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(run.stdout + run.stderr);
  const rows = run.stdout.split("\n").filter((line) => line.startsWith("# FORMS "));
  assert.equal(rows.length, samples.length);
  for (const row of rows) console.log(row);
  const rejected = (lines) => lines.filter((line) => !line.endsWith(" accepted")).length;
  const split = inputs.violations.length;
  console.log("Detected", rejected(rows.slice(0, split)), "/", split);
  console.log("False positives", rejected(rows.slice(split)), "/", inputs.controls.length);
  console.log(run.stdout.match(/^# pass .+$/m)[0]);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
