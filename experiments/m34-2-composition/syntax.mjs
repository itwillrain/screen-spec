// Compile both complete examples and compare the nested components.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCompiledRuntime } from "../../packages/core/dist/runtime.js";

const read = (path) =>
  readFileSync(new URL("../../" + path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const csv = read("examples/yabane/screens/exchange.screen");
const weekly = read("examples/yabane/screens/weekly.screen");
const short = [...read("docs/domain/composition-syntax.md").matchAll(/```text\n([\s\S]*?)\n```/g)].find((m) =>
  m[1].startsWith("derive shown "),
)[1];
const tmp = mkdtempSync(join(tmpdir(), "screen-review-"));
function compile(text) {
  const file = join(tmp, "case.screen");
  writeFileSync(file, text);
  return JSON.parse(execFileSync(process.argv[2], [file, "--ir"], { encoding: "utf8" }));
}
function flow() {
  assert.deepEqual(compile(csv).flows[0][1], compile(read("examples/yabane/exchange.screen")));
  console.log("CSV flow IR matches");
}
function array() {
  const original = compile(read("examples/yabane/weekly.screen"));
  const shorter = weekly.replace(/derive shown[^\n]+\n +derive effective[^\n]+/, short);
  const proposed = compile(weekly).arrays[0];
  const minimal = compile(shorter).arrays[0];
  const rows = [];
  for (const inPeriod of [false, true])
    for (let standard = 0; standard <= 100; standard++)
      for (let value = -1; value <= 100; value++)
        rows.push({
          member: String(rows.length),
          week: "w",
          standard,
          inPeriod,
          ...(value === -1 ? {} : { override: value }),
        });
  const [base, full, small] = [original, proposed, minimal].map((ir) => createCompiledRuntime(ir, rows));
  for (const row of rows) {
    const key = [row.member, row.week];
    const expected = [
      row.inPeriod,
      row.inPeriod ? row.override : 0,
      row.inPeriod ? (row.override ?? row.standard) : 0,
    ];
    for (const rt of [base, full, small]) {
      assert.deepEqual(
        [rt.editable(key), rt.get(key, rt === base ? "display" : "shown"), rt.get(key, "effective")],
        expected,
      );
    }
  }
  assert.equal(rows.length, 20604);
  const result = [weekly, shorter].map((source) => {
    const changed = source.replace("if inPeriod then override else 0", "override");
    const rt = createCompiledRuntime(compile(changed).arrays[0], [
      { member: "a", week: "w", standard: 80, inPeriod: false, override: 50 },
    ]);
    return [rt.get(["a", "w"], "shown"), rt.get(["a", "w"], "effective")];
  });
  assert.deepEqual(result, [
    [50, 0],
    [50, 50],
  ]);
  console.log(rows.length, "weekly rows; [shown,effective] after display change", result);
}
try {
  flow();
  array();
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
