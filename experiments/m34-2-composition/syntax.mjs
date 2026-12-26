// Review only. Project the two documented examples onto the existing component compilers.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCompiledRuntime } from "../../packages/core/dist/runtime.js";

const read = (path) =>
  readFileSync(new URL("../../" + path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const [csv, weekly, short] = [
  ...read("docs/domain/composition-syntax.md").matchAll(/```text\n([\s\S]*?)\n```/g),
].map((m) => m[1]);
const tmp = mkdtempSync(join(tmpdir(), "screen-review-"));
function compile(text) {
  const file = join(tmp, "case.screen");
  writeFileSync(file, text);
  return JSON.parse(execFileSync(process.argv[2], [file, "--ir"], { encoding: "utf8" }));
}
function flow() {
  const [, states, body] = csv.match(/flow importCsv \{\n    state \{ initial (.+) \}\n([\s\S]*?)\n  \}/);
  // Let the compiler resolve compact defaults. Omit rules during this first pass.
  const header = "screen exchange " + states.replaceAll(",", "") + "\n";
  const declarations = body.slice(0, body.indexOf("rules"));
  const initial = new Map(compile(header + declarations).fields);
  const [, rule, condition] = body.match(/rules \{ (\w+) = (.+) \}/);
  const expanded = body
    .replace(/    rules .+\n/, "")
    .replace(/from ([a-z, ]+) ->/g, (_, from) => "from " + from.replaceAll(",", "") + " ->")
    .replace("require " + rule, "when " + condition)
    .replace(/(reset|copy) (.+)/g, (_, verb, words) =>
      words
        .split(", ")
        .map((k) => {
          assert.ok(initial.has(k));
          return verb === "reset" ? "set " + k + " " + JSON.stringify(initial.get(k)) : "copy " + k;
        })
        .join("\n"),
    );
  const source = header + expanded;
  assert.deepEqual(compile(source), compile(read("examples/yabane/exchange.screen")));
  console.log("CSV flow IR matches");
}
function array() {
  const [, name, keys, body] = weekly.match(/array (\w+) key \((.+)\) \{\n([\s\S]*?)\n  \}/);
  const header = "array " + name + " key " + keys.replaceAll(",", "") + "\n";
  const fields = body.slice(0, body.indexOf("derive"));
  const expanded =
    body.replace(/\((\w+ \?\? \w+)\)/, "chosen") + "\nderive chosen = " + body.match(/\((\w+ \?\? \w+)\)/)[1];
  const original = compile(read("examples/yabane/weekly.screen"));
  const proposed = compile(header + expanded);
  const minimal = compile(header + fields + short);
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
  const result = [expanded, fields + short].map((source) => {
    const changed = source.replace("if inPeriod then override else 0", "override");
    const rt = createCompiledRuntime(compile(header + changed), [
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
