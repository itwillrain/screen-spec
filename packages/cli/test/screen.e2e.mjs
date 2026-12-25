import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const model = "crates/screen-model";
const compiler = resolve(model, "target/debug/screen-check");
const contracts = model + "/examples/contracts.tsv";
const exchange = "examples/yabane/exchange.screen";
const weekly = "examples/yabane/weekly.screen";
function cli(args, status = 0, binary = compiler) {
  const out = spawnSync(process.execPath, ["packages/cli/dist/index.js", ...args], {
    env: { ...process.env, SCREEN_SPEC_COMPILER: binary },
    encoding: "utf8",
  });
  assert.equal(out.status, status, out.stderr);
  if (status) {
    assert.equal(out.stdout, "");
    assert.ok(out.stderr);
  }
  return out;
}
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "screen spec "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return (name, text) => {
    const path = join(dir, name);
    writeFileSync(path, text);
    return path;
  };
}
test("compile and validate use external signatures without fallback", (t) => {
  const save = fixture(t);
  const screens = readFileSync("docs/domain/action-grammar.md", "utf8")
    .replaceAll("\r\n", "\n")
    .split("```screen\n")
    .slice(1)
    .map((b, i) => save(i + ".screen", b.split("\n```")[0]));
  assert.equal(screens.length, 3);
  cli(["validate", ...screens, "--contracts", contracts]);
  for (const file of screens) {
    const ir = JSON.parse(cli(["compile", file, "--contracts", contracts]).stdout);
    assert.equal(ir.version, 1);
    assert.match(cli(["validate", file], 1).stderr, /\.screen:\d+: api/);
  }
  cli(["compile", weekly, exchange], 2);
  cli(["compile", weekly, "--contracts"], 2);
  cli(["compile", weekly], 2, "relative");
  cli(["compile", weekly, "--contracts", save("bad.tsv", "x\twrong\tbool")], 2);
  for (const [file, name] of [
    [weekly, "weekly"],
    [exchange, "exchange"],
  ]) {
    assert.deepEqual(
      JSON.parse(cli(["compile", file]).stdout),
      JSON.parse(readFileSync(model + "/tests/" + name + ".generated.json", "utf8")),
    );
  }
});
test("trace exposes observations and availability, never CSV contents", (t) => {
  const save = fixture(t);
  const read = { input: "read", data: { csv: "private csv" } };
  const steps = [
    read,
    { reply: "success", to: 1, data: { count: 0, candidate: "zero" } },
    read,
    { reply: "success", to: 3, data: { count: 2, candidate: "two" } },
    read,
    { cancel: "cancelRead", to: 5 },
    { reply: "success", to: 5, data: { count: 4, candidate: "late" } },
  ];
  const file = save(
    "trace.json",
    JSON.stringify({ observe: ["count"], probe: { apply: { replace: false } }, steps }),
  );
  const result = cli(["trace", exchange, file]).stdout;
  assert.ok(!result.includes("private csv"));
  const rows = JSON.parse(result);
  assert.deepEqual(
    rows.map((r) => [r.state, r.received.count, r.available.apply, r.accepted]),
    [
      ["reading", undefined, false, true],
      ["preview", 0, false, true],
      ["reading", undefined, false, true],
      ["preview", 2, true, true],
      ["reading", undefined, false, true],
      ["idle", undefined, false, true],
      ["idle", undefined, false, false],
    ],
  );
  cli(["trace", weekly, file], 2);
  cli(["trace", exchange, save("bad.json", JSON.stringify({ steps: [{ reply: "success", to: 1 }] }))], 2);
});

test("documented replay clears observed values on failed reload", () => {
  const rows = JSON.parse(cli(["trace", exchange, model + "/examples/exchange.trace.json"]).stdout);
  assert.deepEqual(
    rows.map((r) => r.received),
    [{}, { count: 0 }, {}, { count: 2 }, {}, {}],
  );
  assert.deepEqual(
    rows.map((r) => r.available.apply),
    [false, false, false, true, false, false],
  );
  assert.equal(rows.at(-1).state, "failed");
});

test("testgen follows changes to DSL outcomes and preserves independent cases", (t) => {
  const save = fixture(t);
  const cart = readFileSync("docs/domain/action-grammar.md", "utf8")
    .replaceAll("\r\n", "\n")
    .split("```screen\n")[1]
    .split("\n```")[0];
  const generate = (source) =>
    cli(["testgen", save("order.screen", source), "--contracts", contracts]).stdout;
  const cases = generate(cart);
  assert.match(cases, /submitOrder\.unknown .*checking/);
  assert.match(cases, /submitOrder\.error\.PRICE_CHANGED .*recalculate/);
  assert.match(cases, /submitOrder\.failure .*ready/);
  assert.match(
    generate(cart.replace("unknown -> checking", "unknown -> ready")),
    /submitOrder\.unknown .*ready/,
  );
  const target = save("cases.csv", "before");
  cli(["testgen", weekly, "--format", "csv", "--output", target]);
  const table = readFileSync(target, "utf8");
  assert.match(table, /chosen\.missing.*standard/);
  assert.match(table, /chosen\.zero.*0/);
  const flow = cli(["testgen", exchange]).stdout;
  assert.match(flow, /apply\.denied.*count/);
  assert.match(flow, /apply\.accepted.*updatePlan/);
  cli(["testgen", exchange, "--test-data", "fixture.yaml"], 2);
});

test("stale CSV failures cannot interrupt a refresh or discard its preview", (t) => {
  const save = fixture(t);
  const stale = { reply: "failure", to: 1, data: { error: "obsolete" } };
  const steps = [
    { input: "read", data: { csv: "old" } },
    { input: "refresh", data: { csv: "new" } },
    stale,
    { reply: "success", to: 2, data: { candidate: "fresh", count: 2 } },
    stale,
    { input: "apply", data: { replace: true } },
  ];
  const plan = { observe: ["count", "error"], probe: { apply: { replace: true } }, steps };
  const rows = JSON.parse(cli(["trace", exchange, save("refresh.json", JSON.stringify(plan))]).stdout);
  assert.deepEqual(
    rows.map((r) => [r.accepted, r.state, r.received, r.available.apply, r.request]),
    [
      [true, "reading", {}, false, "parseCsv"],
      [true, "reading", {}, false, "parseCsv"],
      [false, "reading", {}, false, null],
      [true, "preview", { count: 2 }, true, null],
      [false, "preview", { count: 2 }, true, null],
      [true, "applied", { count: 2 }, false, "updatePlan"],
    ],
  );
});
