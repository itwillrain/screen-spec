import "../../../experiments/m36-fields/rules.node-test.mjs";
import "../../../experiments/phase7/navigation.node-test.mjs";
import { notificationDocument } from "../../../examples/pages/notifications/project.mjs";
import "../../../experiments/admin-migration/notification.node-test.mjs";
import { notificationRequest } from "../../../examples/pages/notifications/request.mjs";
import { auditDocument } from "../../../examples/pages/audit/project.mjs";
import { roleDocument } from "../../../examples/pages/permissions/project.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import "../../../experiments/admin-migration/contracts.node-test.mjs";
import { roleDestination } from "../../../experiments/admin-migration/roles.mjs";

const model = "crates/screen-model";
const compiler = resolve(model, "target/debug/screen-check");
const contracts = model + "/examples/contracts.tsv";
const exchange = "examples/yabane/exchange.screen";
const weekly = "examples/yabane/weekly.screen";
const csvScreen = "examples/yabane/screens/exchange.screen";
const weeklyScreen = "examples/yabane/screens/weekly.screen";
function cli(args, status = 0, binary = compiler) {
  const out = spawnSync(process.execPath, ["packages/cli/dist/index.js", ...args], {
    env: { ...process.env, SCREEN_SPEC_COMPILER: binary },
    encoding: "utf8",
  });
  assert.equal(out.status, status, out.stderr);
  if (status && !(args[0] === "verify" && (status === 3 || status === 4))) {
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

async function casesFor(name) {
  const { parseYaml } = await import("@screen-spec/core");
  return parseYaml(readFileSync("examples/yabane/" + name + ".fixtures.yaml", "utf8")).testData.fixtures;
}

test("weekly DSL replays all fixture cells, keyed edits and application results", async (t) => {
  const save = fixture(t);
  const cases = await casesFor("weekly");
  const week = "2026-12-14";
  const initial = cases
    .map(({ id, given: { member: m } }) => ({
      member: id,
      week,
      standard: m.rate,
      inPeriod: (!m.from || m.from <= week) && (!m.through || week <= m.through),
      override: m.weeks[week],
    }))
    .reverse();
  const cell = (id, change = {}) => ({ key: [id, week], ...change });
  const steps = [
    ...cases.map(({ id }) => cell(id)),
    cell("beforeStart", { edit: 25 }),
    cell("beforeStart", { set: "inPeriod", value: true }),
    cell("inherited", { edit: 0 }),
    cell("inherited", { apply: false }),
    cell("inherited", { apply: true }),
    cell("inherited", { edit: "" }),
    cell("overridden"),
  ];
  const plan = { initial, observe: ["display", "effective"], steps };
  const rows = JSON.parse(cli(["trace", weekly, save("cells.json", JSON.stringify(plan))]).stdout);
  assert.deepEqual(
    rows.slice(0, 5).map((r) => r.values.display ?? ""),
    cases.map((c) => c.expected.fields.weeklyRate),
  );
  assert.deepEqual(
    rows.slice(0, 5).map((r) => [r.editable, r.values.effective]),
    [
      [true, 80],
      [true, 0],
      [true, 50],
      [false, 0],
      [false, 0],
    ],
  );
  assert.deepEqual(
    rows.slice(5).map((r) => [r.accepted, r.values.display, r.values.effective, r.applied]),
    [
      [false, 0, 0, 50],
      [true, 50, 50, 50],
      [true, 0, 0, null],
      [true, 0, 0, null],
      [true, 0, 0, 0],
      [true, undefined, 80, 0],
      [true, 50, 50, 50],
    ],
  );
  for (const step of [
    cell("missing"),
    cell("inherited", { edit: 0, apply: true }),
    cell("inherited", { apply: "true" }),
    cell("inherited", { edit: 101 }),
  ]) {
    cli(["trace", weekly, save("bad.json", JSON.stringify({ ...plan, steps: [steps[0], step] }))], 2);
  }
});

test("CSV DSL forwards the selected append or replace mode and the current candidate", async () => {
  const { createCompiledRuntime } = await import("@screen-spec/core/runtime");
  const ir = JSON.parse(cli(["compile", exchange]).stdout);
  const cases = await casesFor("exchange");
  assert.deepEqual(
    cases.map((c) => c.expected.fields.replace),
    [false, true],
  );
  for (const { id, given, expected } of cases) {
    const rt = createCompiledRuntime(ir);
    const read = rt.input("read", { csv: given.csv });
    assert.equal(rt.received("count"), undefined);
    assert.equal(rt.reply(read.id, "success", { candidate: id, count: given.candidateTasks.length }), null);
    assert.equal(rt.received("count"), expected.fields.candidateTaskCount);
    const args = { replace: given.observed.replace };
    assert.equal(rt.available("apply", args), true);
    assert.deepEqual(rt.input("apply", args), {
      name: "updatePlan",
      id: null,
      args: { candidate: id, replace: expected.fields.replace },
    });
    assert.equal(rt.snapshot().state, "applied");
    assert.equal(rt.input("apply", args), false);
  }
});

test("CSV DSL discards the old candidate and never treats missing count as zero", async () => {
  const { createCompiledRuntime } = await import("@screen-spec/core/runtime");
  const rt = createCompiledRuntime(JSON.parse(cli(["compile", exchange]).stdout));
  const read = () => rt.input("read", { csv: "x" }).id;
  const check = (count, candidate, enabled) => {
    assert.equal(rt.received("count"), count);
    assert.equal(rt.received("candidate"), candidate);
    assert.equal(rt.snapshot().data.candidate, candidate ?? null);
    for (const replace of [false, true]) {
      assert.equal(rt.available("apply", { replace }), enabled);
      if (!enabled) assert.equal(rt.input("apply", { replace }), false);
    }
  };
  check(undefined, undefined, false);
  rt.reply(read(), "success", { candidate: "old", count: 2 });
  check(2, "old", true);
  const retry = read();
  check(undefined, undefined, false);
  assert.equal(rt.reply(retry, "success", { candidate: "incomplete" }), false);
  check(undefined, undefined, false);
  assert.equal(rt.reply(retry, "failure", { error: "invalid" }), null);
  assert.equal(rt.snapshot().state, "failed");
  check(undefined, undefined, false);
  rt.reply(read(), "success", { candidate: "empty", count: 0 });
  check(0, "empty", false);
  const pending = read();
  assert.equal(rt.cancel(pending, "cancelRead"), null);
  assert.equal(rt.reply(pending, "success", { candidate: "late", count: 3 }), false);
  check(undefined, undefined, false);
});

test("testgen and trace use the named screen component", (t) => {
  const save = fixture(t);
  const csv = csvScreen;
  const plan = save(
    "plan.json",
    JSON.stringify({ component: "importCsv", plan: { steps: [{ input: "read", data: { csv: "a" } }] } }),
  );
  assert.equal(JSON.parse(cli(["trace", csv, plan]).stdout)[0].state, "reading");
  assert.match(cli(["testgen", csv]).stdout, /importCsv\.apply\.denied.*count/);
  const week = weeklyScreen;
  assert.match(cli(["testgen", week]).stdout, /applyPlan\.failure/);
  cli(["trace", week, plan], 2);
});
function composed(file) {
  const ir = JSON.parse(cli(["compile", file]).stdout);
  assert.equal(ir.format, "composition-v1");
  return ir;
}
test("CSV controls share the flow guard but distinguish zero from missing", async () => {
  const { createCompiledRuntime } = await import("@screen-spec/core/runtime");
  const rt = createCompiledRuntime(composed(csvScreen));
  const read = () => rt.input("importCsv", "read", { csv: "a" }).id;
  const success = (id, count) => rt.reply("importCsv", id, "success", { candidate: "data", count });
  assert.equal(rt.read("candidateTaskCount"), undefined);
  const first = read();
  assert.equal(success(first, -1), false);
  assert.equal(rt.read("candidateTaskCount"), undefined);
  assert.equal(success(first, 0), null);
  assert.equal(rt.read("candidateTaskCount"), 0);
  assert.equal(rt.visible("replace"), false);
  assert.equal(rt.send("applyButton"), false);
  const second = read();
  assert.equal(rt.read("candidateTaskCount"), undefined);
  assert.equal(success(first, 2), false);
  assert.equal(success(second, 2), null);
  assert.equal(rt.send("replace", { value: true }), true);
  assert.deepEqual(rt.send("applyButton"), {
    id: null,
    name: "updatePlan",
    args: { candidate: "data", replace: true },
  });
  assert.equal(rt.visible("replace"), true);
  assert.equal(rt.send("applyButton"), false);
});
test("weekly screen ties preview and apply to the current draft and instance", async () => {
  const { createCompiledRuntime } = await import("@screen-spec/core/runtime");
  const ir = composed(weeklyScreen);
  assert.deepEqual(ir.views.find((view) => view.id === "applyButton")?.binding, ["apply", "applyPlan"]);
  const key = ["a", "w"];
  const make = () =>
    createCompiledRuntime(ir, { assignments: [{ member: "a", week: "w", standard: 80, inPeriod: true }] });
  const rt = make();
  const preview = () => rt.requestPreview("assignments");
  const apply = () => rt.send("applyButton");
  assert.equal(apply(), false);
  const stale = preview();
  assert.equal(rt.send("weeklyRate", { key, value: 0 }), true);
  assert.equal(rt.resolvePreview(stale, true), false);
  assert.equal(rt.read("weeklyRate", key), 0);
  assert.equal(rt.get("assignments", key, "effective"), 0);
  const first = preview(),
    second = preview();
  assert.equal(rt.resolvePreview(first, true), false);
  assert.equal(rt.resolvePreview(second, false), true);
  assert.equal(apply(), false);
  assert.equal(rt.resolvePreview(preview(), true), true);
  const pending = apply();
  assert.equal(apply(), false);
  assert.equal(rt.finishApply(pending.id, false), true);
  assert.equal(rt.applied("assignments", key), undefined);
  const retry = apply();
  rt.setField("assignments", key, "inPeriod", false);
  assert.equal(rt.finishApply(retry.id, true), false);
  assert.equal(rt.send("weeklyRate", { key, value: 40 }), false);
  rt.setField("assignments", key, "inPeriod", true);
  assert.equal(apply(), false);
  rt.resolvePreview(preview(), true);
  const last = apply();
  assert.equal(make().finishApply(last.id, true), false);
  assert.equal(rt.finishApply(last.id, true), true);
  assert.equal(rt.finishApply(last.id, true), false);
  assert.equal(rt.applied("assignments", key), 0);
  assert.equal(rt.snapshot().state, "applied");
  assert.equal(rt.visible("weeklyRate"), false);
  assert.equal(rt.send("weeklyRate", { key, value: "" }), false);
});

test("ordinary screen rules and actions govern embedded array controls", async (t) => {
  const { createCompiledRuntime } = await import("@screen-spec/core/runtime");
  const source = readFileSync(weeklyScreen, "utf8").replace(
    "group allocation when editing {",
    `
   draft { enabled: bool = true }
   rules { open = enabled && editing }
   action close: editing { enabled = false }
   group allocation when open {
     button off "閉じる" -> close`,
  );
  const file = fixture(t)("mixed.screen", source);
  const rt = createCompiledRuntime(JSON.parse(cli(["compile", file]).stdout), { assignments: [] });
  assert.equal(rt.visible("weeklyRate"), true);
  rt.resolvePreview(rt.requestPreview("assignments"), true);
  const pending = rt.send("applyButton");
  assert.deepEqual(rt.send("allocation.off"), []);
  assert.equal(rt.visible("weeklyRate"), false);
  assert.equal(rt.finishApply(pending.id, true), false);
  assert.equal(rt.snapshot().state, "editing");
});

test("viewer contract and deterministic full-screen replay", async (t) => {
  const { toViewerIr, replayScreen } = await import("@screen-spec/core/runtime");
  const save = fixture(t);
  const file = csvScreen;
  const ir = JSON.parse(cli(["compile", file]).stdout);
  const viewer = toViewerIr(ir);
  assert.equal(viewer.format, "viewer-v1");
  assert.equal(viewer.items.find((x) => x.id === "applyButton").kind, "button");
  const read = { input: "read", flow: "importCsv", data: { csv: "private CSV" } };
  const success = (to, count) => ({ reply: "success", to, data: { candidate: "private candidate", count } });
  const plan = {
    observe: ["candidateTaskCount", "replace", "applyButton"],
    steps: [
      read,
      { cancel: "cancelRead", to: 1 },
      success(1, 2),
      read,
      success(4, 0),
      read,
      success(6, 2),
      { send: "replace", value: true },
      read,
      { reply: "failure", to: 9, data: { error: "private error" } },
      read,
      success(11, 2),
      { send: "applyButton" },
      { send: "applyButton" },
    ],
  };
  const result = replayScreen(viewer, plan);
  const trace = (p, status = 0) => cli(["trace", file, save("trace.json", JSON.stringify(p))], status).stdout;
  assert.deepEqual(JSON.parse(trace(plan)), result);
  assert.deepEqual(replayScreen(viewer, plan), result);
  assert.ok(!JSON.stringify(result).includes("private"));
  const rows = result.steps;
  assert.equal(rows[2].accepted, false);
  assert.equal(rows[4].after.items[0].value, 0);
  assert.equal(rows[4].after.items[1].visible, false);
  assert.equal(rows[6].after.items[2].available, true);
  assert.equal(rows[9].after.items[0].value, null);
  assert.equal(rows[9].after.flows.importCsv, "failed");
  assert.equal(rows[7].after.items[1].value, true);
  assert.equal(rows[11].after.items[1].value, false);
  assert.deepEqual(rows[12].requests, ["updatePlan"]);
  assert.equal(rows[13].accepted, false);
  for (const bad of [
    { send: "missing" },
    { send: "replace", input: "read" },
    { reply: "success", to: 1 },
    { send: "applyButton", value: 1 },
  ])
    trace({ steps: [bad] }, 2);
  assert.throws(() => toViewerIr({ ...ir, format: "composition-v2" }));
});
test("full-screen weekly replay ignores superseded previews and late apply", async () => {
  const { toViewerIr, replayScreen } = await import("@screen-spec/core/runtime");
  const viewer = toViewerIr(composed(weeklyScreen));
  const key = ["a", "w"];
  assert.deepEqual(viewer.items.find((x) => x.id === "weeklyRate").keys, ["member", "week"]);
  const preview = { preview: "assignments" };
  const edit = (value) => ({ send: "weeklyRate", key, value });
  const apply = { send: "applyButton" };
  const result = replayScreen(viewer, {
    initial: { assignments: [{ member: "a", week: "w", standard: 80, inPeriod: true }] },
    observe: [{ id: "weeklyRate", key, fields: ["effective"] }, "applyButton"],
    steps: [
      preview,
      edit(0),
      { resolve: 1, ok: true },
      preview,
      { resolve: 4, ok: true },
      apply,
      edit(50),
      { finish: 6, ok: true },
      preview,
      { resolve: 9, ok: true },
      apply,
      { finish: 11, ok: false },
      apply,
      { finish: 13, ok: true },
    ],
  });
  assert.equal(result.initial.items[0].fields.effective, 80);
  assert.equal(result.steps[1].after.items[0].fields.effective, 0);
  assert.equal(result.steps[2].accepted, false);
  assert.equal(result.steps[7].accepted, false);
  assert.equal(result.steps[11].after.items[0].applied, null);
  assert.equal(result.steps[13].after.items[0].applied, 50);
  assert.equal(result.steps[13].after.state, "applied");
});
test("ordinary screen: keyed inputs, source lines and host responses", async (t) => {
  const { toViewerIr, replayScreen } = await import("@screen-spec/core/runtime");
  const save = fixture(t);
  const source = readFileSync("docs/domain/action-grammar.md", "utf8").split("```screen")[1].split("```")[0];
  const file = save("cart.screen", source);
  const viewer = toViewerIr(JSON.parse(cli(["compile", file, "--contracts", contracts]).stdout));
  const id = "CartBody.item.quantity";
  const item = viewer.items.find((x) => x.id === id);
  assert.deepEqual(item.keys, ["id"]);
  assert.match(source.split("\n")[item.line - 1], /number quantity/);
  const key = ["chair"];
  const plan = {
    initial: { items: [{ id: "chair", quantity: 1, limit: 3 }] },
    observe: [{ id, key }, "CartBody.next"],
    steps: [
      { send: id, key, value: 4 },
      { send: id, key, value: 2 },
      { respond: 2, response: { kind: "success", result: { id: "secret", total: 100 } } },
      { send: "CartBody.consent", value: true },
      { send: "CartBody.next" },
    ],
  };
  const result = replayScreen(viewer, plan);
  assert.equal(result.steps[0].accepted, false);
  assert.deepEqual(result.steps[1].requests, ["Store.quote"]);
  assert.equal(result.steps[4].after.state, "reviewing");
  assert.deepEqual(
    JSON.parse(
      cli(["trace", file, save("cart.json", JSON.stringify(plan)), "--contracts", contracts]).stdout,
    ),
    result,
  );
});

test("Catalog Viewer and CLI share a keyed replay without touching the live session", async (t) => {
  const { toViewerIr, createCompiledRuntime, replayScreen } = await import("@screen-spec/core/runtime");
  const file = "experiments/ir-verification/catalog.screen";
  const viewer = toViewerIr(JSON.parse(cli(["compile", file]).stdout));
  assert.deepEqual(JSON.parse(cli(["compile", file, "--viewer"]).stdout), viewer);
  cli(["compile", exchange, "--viewer"], 2);
  const products = [
    { id: "a", quantity: 1, limit: 2 },
    { id: "b", quantity: 1, limit: 4 },
  ];
  const initial = { products };
  const live = createCompiledRuntime(viewer.program, initial);
  const id = "product.quantity";
  assert.equal(viewer.items.find((x) => x.id === id).rows, "products");
  const plan = {
    initial,
    observe: [
      { id, key: ["a"] },
      { id, key: ["b"] },
    ],
    steps: [
      { send: id, key: ["a"], value: 3 },
      { send: id, key: ["b"], value: 3 },
      { replaceRows: "products", rows: [...products].reverse() },
      { send: id, key: ["a"], value: 2 },
    ],
  };
  const result = replayScreen(viewer, plan);
  assert.deepEqual(
    result.steps.map((s) => s.accepted),
    [false, true, true, true],
  );
  assert.deepEqual(
    result.steps[3].after.items.map((x) => x.value),
    [2, 1],
  );
  assert.equal(live.read(id, ["a"]), 1);
  assert.deepEqual(
    JSON.parse(cli(["trace", file, fixture(t)("catalog.json", JSON.stringify(plan))]).stdout),
    result,
  );
});

test("Yabane documentation matches both canonical screen files", () => {
  const check = spawnSync(process.execPath, ["experiments/m34-2-composition/sync.mjs"], { encoding: "utf8" });
  assert.equal(check.status, 0, check.stderr);
});

test("canonical CSV and weekly screens preserve fixture expectations and legacy control IDs", async () => {
  const { createCompiledRuntime, toViewerIr } = await import("@screen-spec/core/runtime");
  // The published control addresses are a contract independent of the current implementation.
  const load = (file, expected) => {
    const viewer = toViewerIr(composed(file));
    const controls = viewer.items.filter((item) => item.group !== null);
    assert.deepEqual(
      controls.map((item) => [item.group, item.id, item.kind]),
      expected,
    );
    return viewer.program;
  };
  const csv = load(csvScreen, [
    ["import", "candidateTaskCount", "label"],
    ["import", "replace", "checkbox"],
    ["import", "applyButton", "button"],
  ]);
  const candidates = await casesFor("exchange");
  assert.equal(candidates.length, 2);
  for (const { id, given, expected } of candidates) {
    const rt = createCompiledRuntime(csv);
    const read = rt.input("importCsv", "read", { csv: given.csv });
    assert.equal(
      rt.reply("importCsv", read.id, "success", { candidate: id, count: given.candidateTasks.length }),
      null,
    );
    assert.equal(rt.read("candidateTaskCount"), expected.fields.candidateTaskCount);
    assert.equal(rt.visible("replace"), true);
    assert.equal(rt.send("replace", { value: given.observed.replace }), true);
    assert.deepEqual(rt.send("applyButton"), {
      name: "updatePlan",
      id: null,
      args: { candidate: id, replace: expected.fields.replace },
    });
    assert.equal(rt.status().flows.importCsv, "applied");
  }
  const week = "2026-12-14";
  const cases = await casesFor("weekly");
  const assignments = cases
    .map(({ id, given: { member: m } }) => ({
      member: id,
      week,
      standard: m.rate,
      inPeriod: (!m.from || m.from <= week) && (!m.through || week <= m.through),
      ...(Object.hasOwn(m.weeks, week) ? { override: m.weeks[week] } : {}),
    }))
    .reverse();
  const rt = createCompiledRuntime(
    load(weeklyScreen, [
      ["allocation", "weeklyRate", "number"],
      ["allocation", "applyButton", "button"],
    ]),
    { assignments },
  );
  assert.deepEqual(
    cases.map(({ id }) => rt.read("weeklyRate", [id, week]) ?? ""),
    cases.map((c) => c.expected.fields.weeklyRate),
  );
  assert.deepEqual(
    cases.map(({ id }) => [
      rt.available("weeklyRate", [id, week]),
      rt.get("assignments", [id, week], "effective"),
    ]),
    [
      [true, 80],
      [true, 0],
      [true, 50],
      [false, 0],
      [false, 0],
    ],
  );
  const key = ["beforeStart", week];
  assert.equal(rt.send("weeklyRate", { key, value: 25 }), false);
  rt.setField("assignments", key, "inPeriod", true);
  assert.equal(rt.read("weeklyRate", key), 50);
  assert.equal(rt.send("weeklyRate", { key, value: 0 }), true);
  assert.equal(rt.send("applyButton"), false);
  rt.resolvePreview(rt.requestPreview("assignments"), true);
  rt.finishApply(rt.send("applyButton").id, false);
  assert.equal(rt.applied("assignments", key), 50);
  rt.finishApply(rt.send("applyButton").id, true);
  assert.equal(rt.applied("assignments", key), 0);
  assert.equal(rt.status().state, "applied");
});

test("a failed reread clears the received count and prevents apply", async () => {
  const { createCompiledRuntime } = await import("@screen-spec/core/runtime");
  const rt = createCompiledRuntime(composed(csvScreen));
  const state = () => rt.status().flows.importCsv;
  const read = () => rt.input("importCsv", "read", { csv: "input" }).id;
  assert.equal(state(), "idle");
  const first = read();
  assert.equal(state(), "reading");
  assert.equal(rt.reply("importCsv", first, "success", { candidate: "old", count: 1 }), null);
  assert.equal(state(), "preview");
  assert.equal(rt.read("candidateTaskCount"), 1);
  const next = read();
  assert.equal(state(), "reading");
  assert.equal(rt.read("candidateTaskCount"), undefined);
  assert.equal(rt.reply("importCsv", next, "failure", { error: "invalid" }), null);
  assert.equal(state(), "failed");
  assert.equal(rt.read("candidateTaskCount"), undefined);
  assert.equal(rt.send("applyButton"), false);
});

test("verify and coverage use observed DSL fields without reading a screen YAML", (t) => {
  const save = fixture(t);
  const domain = "examples/yabane/exchange.failed.domain.json";
  const coverage = "examples/yabane/exchange.apply.coverage.json";
  const fixtures = "examples/yabane/exchange.fixtures.yaml";
  const run = (args, status = 0) => JSON.parse(cli(args, status).stdout);
  const denied = run(["verify", csvScreen, "apply", domain]);
  assert.deepEqual(denied.counts, { allowed: 0, denied: 4, inconclusive: 0 });
  assert.equal(denied.status, "verified");
  const config = JSON.parse(readFileSync(coverage, "utf8"));
  const verify = (data, status) =>
    run(["verify", csvScreen, "apply", save("domain.json", JSON.stringify(data))], status);
  const preview = verify(config.domain, 3);
  assert.equal(preview.counts.allowed, 2);
  assert.equal(preview.counterexample.input.fields.candidateTaskCount, 1);
  for (const state of ["idle", "reading", "applied"]) {
    assert.deepEqual(verify({ ...config.domain, state }).counts, { denied: 4, allowed: 0, inconclusive: 0 });
  }
  assert.equal(verify({ ...config.domain, maxInputs: 1 }, 4).exhaustive, false);
  assert.equal(verify({ state: "preview", fields: { replace: [false] } }, 4).counts.inconclusive, 1);
  const report = run(["coverage", csvScreen, "apply", coverage, fixtures]);
  assert.deepEqual(
    [report.coveredBranches, report.selectableBranches, report.ratio, report.domainComplete],
    [2, 2, 1, true],
  );
  assert.deepEqual(
    report.branches.map((b) => b.fixtureIds),
    [["appendCandidate"], ["replaceCandidate"]],
  );
  assert.deepEqual(
    report.branches.map((b) => b.id),
    ["replace=false", "replace=true"],
  );
  assert.deepEqual(
    run(["diagnose", csvScreen, "apply", save("diag.json", JSON.stringify(config.domain))]),
    report.diagnostics,
  );
  assert.equal(
    verify({ state: "preview", fields: { candidateTaskCount: [-1], replace: [false] } }, 4)
      .inconclusiveExample.result.reason,
    "type-mismatch",
  );
  const limited = save(
    "limit.json",
    JSON.stringify({ ...config, domain: { ...config.domain, maxInputs: 1 } }),
  );
  assert.equal(run(["coverage", csvScreen, "apply", limited, fixtures]).domainComplete, false);
  const partial = save(
    "partial.yaml",
    JSON.stringify({
      specVersion: "0.1",
      testData: {
        screen: "yabane-exchange",
        fixtures: [
          {
            id: "one",
            given: { observed: { candidateTaskCount: 1, replace: false } },
            expected: { fields: { replace: true } },
          },
        ],
      },
    }),
  );
  const half = run(["coverage", csvScreen, "apply", coverage, partial]);
  assert.equal(half.ratio, 0.5);
  assert.deepEqual(half.branches[1].missingExample.fields, { candidateTaskCount: 1, replace: true });
  assert.deepEqual(report.diagnostics.counts, { selected: 2, denied: 2, noMatch: 0, inconclusive: 0 });
  assert.deepEqual(
    report.fixtures.map((f) => f.result),
    [false, true].map((value) => ({ kind: "selected", branch: "replace=" + value, to: "applied" })),
  );
  cli(["coverage", csvScreen, "apply", coverage, "examples/yabane/weekly.fixtures.yaml"], 1);
  const changed = save("changed.screen", readFileSync(csvScreen, "utf8").replace("require hasTasks", ""));
  assert.equal(
    run(["verify", changed, "apply", save("preview.json", JSON.stringify(config.domain))], 3).counts.allowed,
    4,
  );
  cli(["verify", csvScreen, "unknown", domain], 1);
  const weekly = (fields, status) =>
    run(
      [
        "verify",
        weeklyScreen,
        "applyPlan",
        save("weekly.json", JSON.stringify({ state: "editing", fields })),
      ],
      status,
    );
  assert.equal(weekly({ previewReady: [false] }, 0).status, "verified");
  assert.equal(weekly({ previewReady: [true] }, 3).status, "counterexample");
  assert.equal(weekly({}, 4).status, "inconclusive");
});
test("DSL testgen reuses fixture rows, rejecting mismatched screen IDs", async (t) => {
  const { testItemsToCsv, generateTestItems } = await import("@screen-spec/core");
  const save = fixture(t);
  for (const [path, name, count] of [
    [weeklyScreen, "weekly", 5],
    [csvScreen, "exchange", 2],
    ["examples/yabane/screens/matrix.screen", "matrix", 2],
  ]) {
    const args = ["--test-data", "examples/yabane/" + name + ".fixtures.yaml", "--format", "csv"];
    const rows = (file) =>
      cli(["testgen", file, ...args])
        .stdout.split("\n")
        .filter((line) => line.startsWith("fixture."));
    const id = "yabane-" + name;
    const fixtures = await casesFor(name);
    const expected = testItemsToCsv(generateTestItems({ id }, { screen: id, fixtures }))
      .split("\n")
      .filter((line) => line.startsWith("fixture."));
    assert.deepEqual(
      expected.map((line) => line.split(",")[0]),
      fixtures.map((f) => "fixture." + f.id + ".initial"),
    );
    assert.equal(expected.length, count);
    assert.deepEqual(rows(path), expected);
    const isolated = save(name + ".screen", readFileSync(path, "utf8"));
    args[1] = save(name + ".yaml", readFileSync(args[1], "utf8").replace("screen: yabane-", "screen: "));
    assert.deepEqual(rows(isolated), expected);
    const invalid = save(
      "unknown.yaml",
      JSON.stringify({
        testData: { screen: name, fixtures: [{ id: "invalid", expected: { fields: { unknown: true } } }] },
      }),
    );
    cli(["testgen", isolated, "--test-data", invalid], 1);
  }
  cli(["testgen", weeklyScreen, "--test-data", "examples/yabane/exchange.fixtures.yaml"], 1);
});

test("validate resolves project fixtures against compiled screens and keeps real warnings", (t) => {
  const save = fixture(t);
  const csv = "examples/yabane/exchange.fixtures.yaml";
  const weeklyData = "examples/yabane/weekly.fixtures.yaml";
  const matrix = "examples/yabane/screens/matrix.screen";
  const validate = (...files) => cli(["validate", ...files]);
  const result = validate(
    csv,
    weeklyScreen,
    matrix,
    weeklyData,
    csvScreen,
    "examples/yabane/matrix.fixtures.yaml",
  );
  assert.equal(result.stderr, "");
  assert.equal(result.stdout.match(/is valid/g)?.length, 6);
  assert.match(validate(matrix, weeklyScreen, csv).stderr, /\[project\].*yabane-exchange/);
  assert.match(validate(matrix, csvScreen, weeklyData).stderr, /\[project\].*yabane-weekly/);
  const typo = save(
    "typo.fixtures.yaml",
    readFileSync(weeklyData, "utf8").replaceAll("weeklyRate:", "unknownRate:"),
  );
  assert.match(validate(weeklyScreen, typo).stderr, /\[project\].*unknownRate/);
  const duplicate = save("copy.fixtures.yaml", readFileSync(csv, "utf8"));
  const conflict = spawnSync(
    process.execPath,
    ["packages/cli/dist/index.js", "validate", csvScreen, csv, duplicate],
    { env: { ...process.env, SCREEN_SPEC_COMPILER: compiler }, encoding: "utf8" },
  );
  assert.equal(conflict.status, 1);
  assert.match(conflict.stderr, /\[project\].*appendCandidate/);
  cli(["validate", csvScreen, csv, "--contracts"], 2);
});

test("ordinary DSL buttons use the same state, visibility and guard as replay", (t) => {
  const save = fixture(t);
  const source = `screen First "候補確認" {
  draft { agreed: bool = false }
  state { initial preview, applied }
  checkbox consent "同意" bind agreed
  group footer when preview {
    button applyButton "計画に反映" -> apply
  }
  action apply: preview -> applied require agreed
}`;
  const file = save("first.screen", source);
  const run = (fields, status, options = {}) =>
    cli(
      [
        "verify",
        file,
        "apply",
        save("domain.json", JSON.stringify({ state: "preview", fields, ...options })),
      ],
      status,
    );
  const both = { agreed: [false, true] };
  assert.deepEqual(JSON.parse(run(both, 3).stdout).counts, { allowed: 1, denied: 1, inconclusive: 0 });
  run({ agreed: [false] }, 0);
  run(both, 0, { state: "applied" });
  run({}, 4);
  run({ agreed: ["false"] }, 4);
  run({ consent: [false] }, 1);
  run(both, 1, { state: "typo" });
  const send = { send: "footer.applyButton" };
  const plan = { steps: [send, { send: "consent", value: true }, send, send] };
  const trace = JSON.parse(cli(["trace", file, save("plan.json", JSON.stringify(plan))]).stdout);
  assert.deepEqual(
    trace.steps.map((s) => s.accepted),
    [false, true, true, false],
  );
  save("first.screen", source.replace(" require agreed", ""));
  run({ agreed: [false] }, 3);
  save("first.screen", source.replace("  action", '  button second "反映" -> apply\n  action'));
  run(both, 1);
  run(both, 3, { target: "footer.applyButton" });
});

test("matrix fixtures replay on the weekly DSL by member and week in both orders", async (t) => {
  const save = fixture(t);
  const weeks = ["2026-12-14", "2026-12-21"];
  const keys = ["a", "b"].flatMap((id) => weeks.map((week) => [id, week]));
  const observe = keys.map((key) => ({ id: "weeklyRate", key, fields: ["effective"] }));
  const edit = (index, value) => ({ send: "weeklyRate", key: keys[index], value });
  for (const { given, expected } of await casesFor("matrix")) {
    for (const order of [weeks, [...weeks].reverse()]) {
      const assignments = given.members.flatMap((m) =>
        order.map((week) => ({
          member: m.id,
          week,
          standard: m.rate,
          inPeriod: (!m.from || m.from <= week) && (!m.through || week <= m.through),
          override: m.weeks[week],
        })),
      );
      const replay = (steps) =>
        JSON.parse(
          cli([
            "trace",
            weeklyScreen,
            save("matrix.json", JSON.stringify({ initial: { assignments }, observe, steps })),
          ]).stdout,
        );
      const result = replay([
        edit(3, 65),
        edit(2, 65),
        { set: "inPeriod", array: "assignments", key: keys[2], value: true },
      ]);
      const items = result.initial.items;
      assert.deepEqual(
        items.map((x) => x.value ?? ""),
        ["a14", "a21", "b14", "b21"].map((id) => expected.fields[id]),
      );
      assert.deepEqual(
        items.map((x) => x.available),
        [true, true, false, true],
      );
      assert.deepEqual(
        items.map((x) => x.fields.effective),
        [0, 80, 0, 30],
      );
      assert.deepEqual(
        result.steps.map((x) => x.accepted),
        [true, false, true],
      );
      assert.deepEqual(
        result.steps[0].after.items.map((x) => x.draft),
        [0, null, 50, 65],
      );
      assert.equal(result.steps[2].after.items[2].value, 50);
      assert.equal(result.steps[2].after.items[2].available, true);
      const cleared = replay([edit(1, 50), edit(1, "")]).steps;
      assert.deepEqual(
        cleared.map((x) => x.after.items[1].fields.effective),
        [50, 80],
      );
      assert.deepEqual(
        cleared[1].after.items.map((x) => x.applied),
        [0, null, 50, 30],
      );
    }
  }
});

test("DSL quickstart diagnoses the typo and verifies the corrected screen", (t) => {
  const save = fixture(t);
  const guide = readFileSync("docs/domain/quickstart.md", "utf8").replaceAll("\r\n", "\n");
  const block = (lang) => guide.split("```" + lang + "\n")[1].split("\n```")[0];
  const source = block("screen");
  const file = save("first.screen", source);
  assert.match(cli(["validate", file], 1).stderr, /first\.screen:6: state/);
  save("first.screen", source.replace("applid", "applied"));
  cli(["validate", file]);
  const result = cli(["verify", file, "apply", save("domain.json", block("json"))]);
  assert.equal(JSON.parse(result.stdout).counts.denied, 1);
  const plan = guide.split("```json\n")[2].split("\n```")[0];
  const trace = JSON.parse(cli(["trace", file, save("plan.json", plan)]).stdout);
  assert.deepEqual(
    trace.steps.map((s) => s.accepted),
    [false, true, true],
  );
  assert.equal(trace.steps[2].after.state, "applied");
});

test("matrix DSL preserves cell IDs, state, event keys and nullable rates", async (t) => {
  const file = "examples/yabane/screens/matrix.screen";
  const save = fixture(t);
  const { createCompiledRuntime } = await import("@screen-spec/core/runtime");
  const ir = JSON.parse(cli(["compile", file]).stdout);
  const fields = ["a14", "a21", "b14", "b21"];
  const fixtures = await casesFor("matrix");
  for (const { given, expected } of fixtures) {
    const initial = {};
    for (const member of given.members) {
      for (const day of ["14", "21"]) {
        const id = member.id + day;
        const view = ir.views.find((v) => v.id === id);
        const week = "2026-12-" + day;
        assert.equal(view.change.name, "changeWeek");
        assert.deepEqual(view.change.args.slice(0, 2), [member.id, week]);
        const inPeriod = !member.from || member.from <= week;
        initial[view.bind[0]] = inPeriod ? (member.weeks[week] ?? null) : 0;
        if (id === "b14") initial.b14InPeriod = inPeriod;
      }
    }
    const rt = createCompiledRuntime(ir, initial);
    assert.equal(rt.snapshot().state, "opening");
    assert.equal(rt.send("a14", { value: 12 }), false);
    rt.send("openButton");
    assert.equal(rt.snapshot().state, "ready");
    const values = () => Object.fromEntries(fields.map((id) => [id, rt.read(id) ?? ""]));
    assert.deepEqual(values(), expected.fields);
    assert.equal(rt.send("b14", { value: 70 }), false);
    for (const value of [-1, 101, 1.5, "", false]) assert.equal(rt.send("b21", { value }), false);
    assert.deepEqual(values(), expected.fields);
    rt.send("b21", { value: 65 });
    assert.equal(rt.snapshot().state, "edited");
    assert.deepEqual(values(), { ...expected.fields, b21: 65 });
    assert.equal(rt.snapshot().data.memberId, "b");
    assert.equal(rt.snapshot().data.weekStart, "2026-12-21");
    assert.equal(rt.send("a21", { value: 10 }), false);
  }
  const earlier = createCompiledRuntime(ir, { b14InPeriod: true, b14Value: 50 });
  earlier.send("openButton");
  assert.equal(earlier.read("b14"), 50);
  assert.notEqual(earlier.send("b14", { value: 0 }), false);
  assert.equal(earlier.read("b14"), 0);
  const plan = { observe: fields, steps: [{ send: "openButton" }, { send: "a14", value: null }] };
  const result = JSON.parse(cli(["trace", file, save("matrix.json", JSON.stringify(plan))]).stdout);
  assert.deepEqual(
    result.steps[0].after.items.map((x) => x.available),
    [true, true, false, true],
  );
  assert.ok(result.initial.items.every((item) => !item.available));
  assert.ok(result.steps[1].after.items.every((item) => !item.available));
  assert.equal(result.steps[1].after.state, "edited");
  assert.equal(result.steps[1].after.items[0].value, null);
  cli(["testgen", file, "--test-data", "examples/yabane/matrix.fixtures.yaml"]);
});

test("audit DSL sends the OpenAPI query, updates the table and permits retry", async (t) => {
  const save = fixture(t);
  const file = "examples/pages/audit/log.screen";
  const options = ["--contracts", "examples/pages/audit/contracts.tsv"];
  const { createCompiledRuntime } = await import("@screen-spec/core/runtime");
  const ir = JSON.parse(cli(["compile", file, ...options]).stdout);
  const { parseYaml } = await import("@screen-spec/core");
  const { screen } = auditDocument(ir);
  assert.equal(screen.fields.dateFrom.type, "date");
  assert.equal(screen.design.images[0].mappings.length, 8);
  assert.deepEqual(Object.keys(screen.ui).sort(), [
    "adminSidebar",
    "appFooter",
    "appHeader",
    "auditPagination",
    "auditTable",
  ]);
  assert.deepEqual(screen.transitions.toUserList, { to: "user-list", trigger: "navigateFromSidebar" });
  assert.deepEqual(
    screen.ui.auditTable.bindings["header.value"].value.map((c) => c.key),
    ["occurredAt", "actor", "action", "target"],
  );
  assert.equal(screen.ui.auditTable.bindings["rows.rowKey"].value, "id");
  const binding = screen.apiBindings.listAuditLogs;
  const api = parseYaml(readFileSync(resolve("examples/pages/audit", binding.openapi.specRef), "utf8")).paths[
    "/audit-logs"
  ].get;
  assert.equal(api.operationId, binding.openapi.operationId);
  const changed = structuredClone(api);
  changed.parameters.find((p) => p.name === "dateFrom").schema.format = "date-time";
  assert.throws(() => auditDocument(ir, changed), /dateFrom/);
  assert.deepEqual(
    api.parameters.map((p) => p.name),
    Object.keys(binding.request.query),
  );
  assert.equal(api.parameters.find((p) => p.name === "page").schema.default, 1);
  for (const id of Object.keys(screen.fields))
    assert.ok(
      ir.views.some((view) => view.id === id),
      id,
    );
  for (const [name, event] of Object.entries(screen.events)) {
    const action = ir.actions.find((a) => a.name === name);
    assert.deepEqual(action.from, [event.from]);
    if (event.action) {
      const fetch = ir.actions.find((a) => a.name === action.start.effects[0][1].name);
      assert.equal(fetch.call.api, "Audit." + event.action.apiCall);
      assert.equal(fetch.call.pending, event.to);
      assert.equal(fetch.call.success.to, screen.events.onLoaded.to);
    } else assert.equal(action.start.to, event.to);
  }
  const row = { id: "e", occurredAt: "2026-12-21T00:00:00Z", actor: "a", action: "edit", target: "t" };
  const result = { data: [row], total: 35, page: 2, pageSize: 20 };
  const initial = { auditRows: [] };
  const rt = createCompiledRuntime(ir, initial);
  assert.equal(rt.send("searchButton"), false);
  rt.send("loadedButton");
  assert.equal(rt.send("pageInput", { value: null }), false);
  assert.equal(rt.send("pageInput", { value: 0 }), false);
  rt.send("actor", { value: "a" });
  rt.send("dateFrom", { value: "2026-12-21" });
  for (const id of ["logoutButton", "navigationButton"]) {
    assert.deepEqual(rt.send(id), []);
    assert.equal(rt.snapshot().state, "loaded");
  }
  for (const [id, page] of [
    ["searchButton", 1],
    ["pageButton", 2],
    ["sortButton", 2],
  ]) {
    if (id === "pageButton") rt.send("pageInput", { value: 2 });
    const [req] = rt.send(id);
    assert.equal(req.api, "Audit.listAuditLogs");
    assert.deepEqual(req.args, ["a", "2026-12-21", page]);
    assert.equal(rt.snapshot().state, "loading");
    for (const other of ["searchButton", "pageButton", "sortButton", "loadedButton"])
      assert.equal(rt.send(other), false);
    assert.equal(rt.reply(req.id, { kind: "success", result: { ...result, total: "bad" } }), false);
    assert.deepEqual(rt.reply(req.id, { kind: "success", result }), []);
    assert.equal(rt.reply(req.id, { kind: "failure" }), false);
    const { state, data } = rt.snapshot();
    assert.equal(state, "loaded");
    for (const [path, source] of Object.entries(binding.response.mapping))
      assert.deepEqual(data[path.slice("data.".length)], result[source]);
    assert.equal(rt.read("row.operator", ["e"]), "a");
    assert.deepEqual(
      [data.auditRows, data.auditTotal, data.auditPage, data.auditPageSize],
      [[row], 35, 2, 20],
    );
  }
  const [failure] = rt.send("searchButton");
  rt.reply(failure.id, { kind: "failure" });
  assert.deepEqual(rt.snapshot().data.auditRows, [row]);
  const [retry] = rt.send("searchButton");
  rt.reply(retry.id, { kind: "success", result: { ...result, data: [], total: 0, page: 1 } });
  assert.deepEqual(rt.snapshot().data.auditRows, []);
  const plan = {
    initial,
    steps: [
      { send: "loadedButton" },
      { send: "searchButton" },
      { respond: 2, response: { kind: "success", result } },
    ],
  };
  const replay = JSON.parse(
    cli(["trace", file, save("audit.json", JSON.stringify(plan)), ...options]).stdout,
  );
  assert.deepEqual(replay.steps[1].requests, ["Audit.listAuditLogs"]);
  assert.equal(replay.steps[2].after.state, "loaded");
  const example = JSON.parse(cli(["trace", file, "examples/pages/audit/search.json", ...options]).stdout);
  assert.deepEqual(
    example.steps.map((x) => x.accepted),
    [true, true, true, true, false, true, true, true],
  );
  assert.equal(example.steps.at(-1).after.state, "loaded");
  cli(["testgen", file, ...options]);
});

test("M35: explicit observations agree across verify, the runtime and viewer replay", async (t) => {
  const save = fixture(t);
  const { prepareButtonObservation, createCompiledRuntime, toViewerIr, replayScreen } =
    await import("@screen-spec/core/runtime");
  const { verifyIr } = await import("@screen-spec/core");
  const file = "experiments/m35-conditions/complete.screen";
  const source = readFileSync(file, "utf8");
  const cases = JSON.parse(readFileSync("experiments/m35-conditions/cases.json", "utf8"));
  const compile = (path) => JSON.parse(cli(["compile", path]).stdout);
  const ir = compile(file);
  const assess = prepareButtonObservation(ir, "complete", "idle");
  for (const [name, fields, expected] of cases) {
    const allowed = expected === "selected";
    const uncertain = !["selected", "denied"].includes(expected);
    const domain = {
      state: "idle",
      fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, [v]])),
    };
    const report = JSON.parse(
      cli(
        ["verify", file, "submit", save("input.json", JSON.stringify(domain))],
        uncertain ? 4 : allowed ? 3 : 0,
      ).stdout,
    );
    const actual = assess(fields);
    assert.equal(actual.kind === "inconclusive" ? actual.reason : actual.kind, expected, name);
    if (uncertain) {
      assert.equal(actual.reference, "pending");
      assert.deepEqual(report.inconclusiveExample.result, actual);
    } else {
      assert.equal(report.counts[allowed ? "allowed" : "denied"], 1);
      if (allowed) assert.equal(report.counterexample.result.to, "saving");
    }
    // A fresh session initializes omitted data. Observations never do.
    const plan = {
      initial: fields,
      steps: [[{ send: "complete" }]],
      check: ([step]) => step.accepted === allowed && step.state === (allowed ? "saving" : "idle"),
    };
    const verified = verifyIr(ir, plan);
    if (expected === "type-mismatch") {
      assert.throws(() => createCompiledRuntime(ir, fields), /Invalid initial/);
      assert.equal(verified.status, "inconclusive");
      assert.equal(verified.checked, 0);
      continue;
    }
    assert.equal(verified.status, "verified", name);
    const rt = createCompiledRuntime(ir, fields);
    assert.equal(rt.send("complete") !== false, allowed, name);
    const replay = replayScreen(toViewerIr(ir), {
      initial: fields,
      observe: ["complete"],
      steps: [{ send: "complete" }],
    });
    assert.equal(replay.initial.items[0].available, allowed, name);
    assert.equal(replay.steps[0].accepted, allowed, name);
    assert.equal(replay.steps[0].after.state, rt.snapshot().state, name);
  }
  // Observe actual reads, not just the final truth value. A null guard must skip equality.
  const traced = structuredClone(ir);
  const terms = traced.actions[0].guard[1];
  const equality = terms[2];
  let reads = 0;
  Object.defineProperty(terms, "2", {
    get() {
      reads++;
      return equality;
    },
  });
  const probe = prepareButtonObservation(traced, "complete");
  probe({ connected: false, pending: false, todo: "ready" });
  probe({ connected: true, pending: null, todo: "ready" });
  assert.equal(reads, 0);
  probe({ connected: true, pending: false, todo: "ready" });
  assert.equal(reads, 1);
  const { createScreenRuntime } = await import("@screen-spec/core/runtime");
  const model = {
    fields: {
      complete: {
        type: "button",
        eventId: "submit",
        enabledWhen: 'fields.connected == true && fields.pending == false && fields.todo == "ready"',
      },
    },
    events: { submit: { trigger: "click", target: "complete", from: "idle", to: "saving" } },
  };
  const runtime = createScreenRuntime(model);
  const { verifyOperationUnavailable } = await import("@screen-spec/core");
  for (const [name, fields, expected] of cases) {
    const input = { state: "idle", fields };
    const actual = runtime.evaluate("submit", input);
    const outcome = fields.pending === null ? "type-mismatch" : expected;
    assert.equal(actual.kind === "inconclusive" ? actual.reason : actual.kind, outcome, name);
    const report = verifyOperationUnavailable(model, "submit", {
      state: "idle",
      fields: Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, [value]])),
    });
    assert.equal(
      report.status,
      outcome === "selected" ? "counterexample" : outcome === "denied" ? "verified" : "inconclusive",
      name,
    );
    if (outcome === "selected") assert.equal(actual.to, "saving");
  }
  const defaults = compile(
    save(
      "defaults.screen",
      source.replace("pending: bool?", "pending: bool = false").replace("pending != null && ", ""),
    ),
  );
  const missing = { connected: true, todo: "ready" };
  assert.notEqual(createCompiledRuntime(defaults, missing).send("complete"), false);
  assert.equal(prepareButtonObservation(defaults, "complete", "idle")(missing).reason, "missing-input");
  assert.equal(assess({ ...missing, pending: undefined }).reason, "type-mismatch");
  assert.throws(() => prepareButtonObservation(ir, "task", "idle"), /button/);
  assert.throws(() => prepareButtonObservation(ir, "complete", "other"), /state/);
  assert.match(
    cli(["validate", save("bad.screen", source.replace("pending == false", 'pending == "false"'))], 1).stderr,
    /type/,
  );
  for (const [part, id] of [
    ["connected && ", "001"],
    ["pending == false && ", "111"],
    [' && todo == "ready"', "100"],
  ]) {
    const mutant = compile(save("changed.screen", source.replace(part, "")));
    const check = prepareButtonObservation(mutant, "complete", "idle");
    assert.deepEqual(
      cases
        .slice(0, 8)
        .filter(([, input]) => check(input).kind === "selected")
        .map(([key]) => key)
        .sort(),
      [id, "101"].sort(),
    );
  }
});

test("M36: a shared email change reaches only bound inputs, requests and tests", async (t) => {
  const { revision, impact, prepareInput } = await import("../../../experiments/m36-fields/email.mjs");
  const save = fixture(t);
  const before = await revision(50);
  const after = await revision(100);
  const renamed = await revision(50, "連絡先");
  const expected = ["user-create.email", "user-edit.email"];
  assert.deepEqual(impact(before, after), {
    inputs: expected,
    requests: ["createUser.email", "updateUserById.email"],
    tests: ["user-create.email.length", "user-edit.email.length"],
  });
  assert.deepEqual(impact(before, renamed), {
    inputs: expected,
    requests: [],
    tests: ["user-create.email.label", "user-edit.email.label"],
  });
  assert.deepEqual(impact(before, before), { inputs: [], requests: [], tests: [] });
  for (const id of expected) {
    const forms = [before, after, renamed].map((version) => {
      const { attributes, source, observe } = prepareInput(version, id);
      const ir = JSON.parse(cli(["compile", save("email.screen", source)]).stdout);
      return { attributes, label: ir.views[0].label, submit: observe(ir) };
    });
    await t.test(id + ".label", () => {
      assert.deepEqual(
        forms.map((form) => form.label),
        ["メールアドレス", "メールアドレス", "連絡先"],
      );
    });
    await t.test(id + ".length", () => {
      for (const [index, { attributes, submit }] of forms.entries()) {
        const answers = index === 1 ? [true, true, true, true, false] : [true, true, false, false, false];
        assert.equal(attributes.maxLength, index === 1 ? 100 : 50);
        for (const [i, n] of [49, 50, 51, 100, 101].entries()) {
          const email = "x".repeat(n - 5) + "@a.co";
          assert.equal(email.length <= attributes.maxLength, answers[i]);
          assert.equal(submit({ email }).kind, answers[i] ? "selected" : "denied", id + " " + n);
        }
      }
    });
    await t.test(id + ".format", () => {
      for (const { attributes, submit } of forms) {
        assert.equal(attributes.type, "email");
        assert.equal(attributes.required, true);
        for (const email of ["", "broken", "a@b", "a b@c.co"])
          assert.equal(submit({ email, valid: true }).kind, "denied");
        for (const fields of [{}, { email: null }, { email: 1 }])
          assert.equal(submit(fields).kind, "inconclusive");
      }
    });
  }
});

test("M36: report incompatible limits and cycles at their definitions", async () => {
  const { revision, conflicts, catalog, apiDocument } =
    await import("../../../experiments/m36-fields/email.mjs");
  const api = apiDocument();
  const email = api.components.schemas.UserInput.properties.email;
  assert.equal(email.maxLength, undefined);
  assert.deepEqual(conflicts(await revision(100), api), []);
  email.maxLength = 50;
  assert.deepEqual(conflicts(await revision(50), api), []);
  assert.deepEqual(
    conflicts(await revision(100), api),
    ["createUser", "updateUserById"].map(
      (op) =>
        op +
        ": fields.yaml#/components/fields/EmailField/validations/2/value (100) > users.yaml#/components/schemas/UserInput/properties/email/maxLength (50)",
    ),
  );
  assert.equal(email.maxLength, 50);
  const fields = catalog();
  fields.components.fields.EmailField = { $ref: "#/components/fields/EmailField" };
  await assert.rejects(revision(50, undefined, fields), /Circular .*fields.yaml#.*EmailField/);
});

test("CSV sync artifact matches the canonical screen, including draft lifetime", () => {
  const file = "packages/core/test/fixtures/exchange.composition.generated.json";
  assert.deepEqual(
    JSON.parse(readFileSync(file, "utf8")),
    composed(csvScreen),
    "Regenerate from examples/yabane/screens/exchange.screen with screen-check --ir",
  );
});

test("CSV replacement belongs to one candidate across CLI, replay and live requests", async (t) => {
  const { createCompiledRuntime, toViewerIr, replayScreen } = await import("@screen-spec/core/runtime");
  const ir = composed(csvScreen);
  const viewer = toViewerIr(ir);
  const save = fixture(t);
  const flow = "importCsv";
  const read = { flow, input: "read", data: { csv: "same.csv" } };
  const success = (to, candidate, count = 1) => ({ reply: "success", data: { candidate, count }, to });
  const toggle = { send: "replace", value: true };
  const apply = { send: "applyButton" };
  const rejected = { send: "applyButton" };
  for (const route of [
    "direct",
    "failure",
    "empty",
    "cancel",
    "reselect",
    "untouched",
    "lateSuccess",
    "lateFailure",
    "edit",
  ]) {
    const steps = [read, success(1, "A")];
    if (route !== "untouched") steps.push(toggle);
    if (route === "edit") steps.push({ flow, input: "edit" });
    if (route === "failure") steps.push(read, { reply: "failure", to: 4, data: { error: "bad" } });
    if (route === "empty") steps.push(read, success(4, "empty", 0));
    if (route === "cancel") steps.push(read, { cancel: "cancelRead", to: 4 });
    if (["edit", "failure", "cancel", "empty"].includes(route)) steps.push(rejected);
    const late = route.startsWith("late");
    if (late) steps.push(read);
    steps.push(late ? { ...read, input: "refresh" } : read);
    const start = steps.length;
    steps.push(rejected, success(start, "B"));
    const chosen = route === "reselect" || route === "lateSuccess";
    if (chosen) steps.push(toggle);
    if (late)
      steps.push(
        route === "lateSuccess"
          ? success(start - 1, "A")
          : { reply: "failure", to: start - 1, data: { error: "late" } },
      );
    steps.push(apply, rejected);
    const plan = { observe: ["replace", "applyButton"], steps };
    const result = replayScreen(viewer, plan);
    assert.deepEqual(
      JSON.parse(cli(["trace", csvScreen, save("trace.json", JSON.stringify(plan))]).stdout),
      result,
    );
    const rows = result.steps;
    assert.equal(rows[start + 1].after.items[0].value, false, route);
    assert.equal(rows.at(-2).before.items[0].value, chosen);
    assert.deepEqual(
      rows.flatMap((row) => row.requests).filter((name) => name === "updatePlan"),
      ["updatePlan"],
    );
    const rt = createCompiledRuntime(ir);
    const ids = new Map();
    for (const [i, step] of steps.entries()) {
      const action = step.input
        ? rt.input(flow, step.input, step.data)
        : step.reply
          ? rt.reply(flow, ids.get(step.to), step.reply, step.data)
          : step.cancel
            ? rt.cancel(flow, ids.get(step.to), step.cancel)
            : rt.send(step.send, { value: step.value });
      if (action?.id) ids.set(i + 1, action.id);
      if (step === apply)
        assert.deepEqual(action, { id: null, name: "updatePlan", args: { candidate: "B", replace: chosen } });
      else if (step === rejected || (step.to === start - 1 && late)) assert.equal(action, false);
      else assert.notEqual(action, false);
      if (step.input) assert.equal(rt.read("replace"), false);
    }
  }
});

test("M37: hand off the selected row and fail closed at edit boundaries", async (t) => {
  const { catalogSelection, cartInput, adminContract, checkUpdate } =
    await import("../../../experiments/phase7/handoff.mjs");
  const { createCompiledRuntime } = await import("@screen-spec/core/runtime");
  const { deliveryChange } = await import("../../../experiments/ir-verification/delivery.mjs");
  const catalog = JSON.parse(cli(["compile", "experiments/ir-verification/catalog.screen"]).stdout);
  const cart = JSON.parse(
    cli(["compile", fixture(t)("cart.screen", deliveryChange().source), "--contracts", contracts]).stdout,
  );
  const selected = catalogSelection(
    catalog,
    [
      { id: "desk", quantity: 1, limit: 1 },
      { id: "chair", quantity: 1, limit: 3 },
    ],
    "chair",
    2,
  );
  const initial = cartInput(catalog, cart, selected);
  assert.deepEqual(initial, { items: [{ id: "chair", quantity: 2, limit: 3 }] });
  selected.quantity = 1;
  const rt = createCompiledRuntime(cart, initial);
  assert.equal(rt.read("CartBody.item.quantity", ["chair"]), 2);
  assert.equal(rt.send("CartBody.item.quantity", { key: ["chair"], value: 4 }), false);
  assert.equal(rt.send("CartBody.next"), false);
  assert.throws(
    () => cartInput(catalog, cart, { ...selected, quantity: "2" }),
    /Catalog.selected.quantity.*Cart.items.quantity/,
  );
  const request = rt.send("CartBody.retry")[0];
  assert.deepEqual(request.args[0], initial.items);
  rt.reply(request.id, { kind: "success", result: { id: "A", total: 1200 } });
  for (const key of ["consent", "route"]) rt.send("CartBody." + key, { value: true });
  assert.deepEqual(rt.send("CartBody.next"), []);
  assert.equal(rt.read("Review.amount"), 1200);
  assert.deepEqual(rt.snapshot().data.items, initial.items);

  const contract = await adminContract();
  const valid = { actor: "editor", targetRole: "admin", args: { userId: "U2" } };
  const check = (input) => checkUpdate(contract, { ...valid, ...input });
  assert.deepEqual(check({}), []);
  for (const [input, code] of [
    [{ to: "absent" }, "missing-screen"],
    [{ args: {} }, "missing-argument"],
    [{ args: { userId: 2 } }, "wrong-type"],
    [{ actor: "viewer" }, "forbidden"],
    [{ actor: undefined }, "unobserved"],
  ]) {
    const issues = check(input);
    assert.deepEqual(
      issues.map((x) => x.code),
      [code],
    );
    assert.match(issues[0].from, /user-list.*toUserEdit/);
    assert.match(issues[0].to, /^(absent|user-edit)/);
    assert.deepEqual(check({}), []);
  }
  assert.deepEqual(check({ actor: "admin", targetRole: "viewer" }), []);
  contract.api.components.schemas.UserInput.properties.email.maxLength = 50;
  assert.equal(check({})[0].code, "api-limit");
});

test("M38: replay checkout counterexamples and verify recovery without treating a cutoff as success", async (t) => {
  const { paths, inspect, viewerPlan, explore } = await import("../../../experiments/phase7/checkout.mjs");
  const { deliveryChange, edit } = await import("../../../experiments/ir-verification/delivery.mjs");
  const { catalogSelection, cartInput } = await import("../../../experiments/phase7/handoff.mjs");
  const { replayScreen, toViewerIr } = await import("@screen-spec/core/runtime");
  const { violations, controls } = JSON.parse(readFileSync("experiments/m34-evaluation/cases.json", "utf8"));
  const file = fixture(t);
  const source = deliveryChange().source;
  const compile = (s, status = 0) =>
    cli(["compile", file("order.screen", s), "--contracts", contracts], status);
  const build = (s) => JSON.parse(compile(s).stdout);
  const ir = build(source);
  const catalog = JSON.parse(cli(["compile", "experiments/ir-verification/catalog.screen"]).stdout);
  const initial = cartInput(
    catalog,
    ir,
    catalogSelection(
      catalog,
      [
        { id: "desk", quantity: 1, limit: 1 },
        { id: "chair", quantity: 1, limit: 3 },
      ],
      "chair",
      2,
    ),
  );
  const started = performance.now();
  const proof = explore(ir, initial);
  console.log("M38", proof, performance.now() - started, process.memoryUsage().rss);
  assert.equal(proof.status, "verified");
  assert.equal(explore(ir, initial, 1).status, "inconclusive");
  for (const path of Object.keys(paths))
    assert.equal(inspect(ir, ir, initial, path).status, "verified", path);
  for (const [, , a, b] of controls)
    assert.equal(explore(build(edit(source, a, b)), initial).status, "verified");
  function detect(bad, id) {
    const report = inspect(ir, bad, initial, id);
    assert.equal(report.status, "counterexample", id);
    const plan = viewerPlan(report);
    const replay = replayScreen(toViewerIr(bad), plan);
    assert.equal(replay.steps.length, report.trace.length);
    assert.deepEqual(
      replay.steps.map((x) => [x.accepted, x.requests, x.after.state]),
      report.trace.map((x) => [x.accepted, x.requests, x.state]),
    );
    console.log("M38 counterexample", id, report.firstChange, report.trace.length);
    return report;
  }
  for (const [id, , a, b] of violations) {
    const changed = edit(source, a, b);
    if (id === "U2") assert.match(compile(changed, 1).stderr, /policy/);
    else detect(build(changed), id);
  }
  detect(build(edit(source, "!items.empty && ", "")), "empty");
  detect(build(edit(source, "failure -> ready {", "failure -> completed {")), "declined");
  const duplicate = structuredClone(ir);
  const call = duplicate.actions.find((a) => a.name === "submitOrder").call;
  call.pending = "reviewing";
  call.mode = "latest";
  assert.equal(
    detect(duplicate, "U2")
      .trace.flatMap((x) => x.requests)
      .filter((x) => x === "Store.createOrder").length,
    2,
  );
});

test(
  "M40/M45: compare checkout and sensor recovery against browser controls",
  {
    skip:
      !process.env.GITHUB_ACTIONS && !process.env.CHROMIUM && "Set CHROMIUM to run browser checks locally",
  },
  async (t) => {
    const { verifyBrowser } = await import("../../../experiments/phase7/browser.mjs");
    const { deliveryChange } = await import("../../../experiments/ir-verification/delivery.mjs");
    const cart = JSON.parse(
      cli(["compile", fixture(t)("cart.screen", deliveryChange().source), "--contracts", contracts]).stdout,
    );
    const air = JSON.parse(cli(["compile", "experiments/phase7/air.screen"]).stdout);
    const catalog = JSON.parse(cli(["compile", "experiments/ir-verification/catalog.screen"]).stdout);
    const optional = JSON.parse(
      cli(["compile", fixture(t)("optional.screen", deliveryChange().form), "--contracts", contracts]).stdout,
    );
    await verifyBrowser(cart, air, { catalog, optional });
    const { checkForm } = await import("../../../apps/viewer/experiments/checkout/check.mjs");
    await checkForm(cart, optional);
  },
);

// Check the public examples against the candidate compiler output. Keep the
// scenario expectations below independent of both sources.
// A rejected reply must not commit even the first effect. Treat a malformed
// current response as unknown, but never cancel a different in-flight request.
function checkResponseTarget(begin, button, expectedId, record, success) {
  for (const returned of [expectedId, "other", "", null, 42, undefined]) {
    const rt = begin();
    const [request] = rt.send(button);
    assert.equal(request.args[0], expectedId);
    const before = rt.snapshot();
    const data = { ...record, id: returned };
    if (returned === undefined) delete data.id;
    const reply = { kind: "success", result: { data } };
    assert.equal(rt.reply("stale-" + request.id, reply), false);
    assert.deepEqual(rt.snapshot(), before);
    const result = rt.reply(request.id, reply);
    if (returned === expectedId) {
      assert.deepEqual(result, []);
      assert.equal(rt.snapshot().state, success);
    } else {
      assert.equal(result, false);
      assert.deepEqual(rt.snapshot(), before);
      assert.equal(rt.send(button), false);
      assert.deepEqual(rt.reply(request.id, { kind: "unknown" }), []);
      assert.equal(rt.snapshot().state, "uncertain");
      assert.equal(rt.send(button), false);
      assert.equal(rt.reply(request.id, { kind: "success", result: { data: record } }), false);
      assert.deepEqual(rt.snapshot().data, before.data);
    }
  }
}

function checkAdminScreen(ir, screen, namespace) {
  assert.equal(ir.title, screen.name);
  assert.equal(
    ir.initial,
    Object.keys(screen.states).find((id) => screen.states[id].initial),
  );
  for (const id of Object.keys(screen.fields))
    assert.ok(
      ir.views.some((v) => v.id === id),
      screen.id + "." + id,
    );
  for (const [id, event] of Object.entries(screen.events)) {
    const action = ir.actions.find((a) => a.name === id);
    assert.ok(action, screen.id + "." + id);
    assert.deepEqual(action.from, [event.from]);
    for (const path of event.branches ?? [event]) {
      if (!path.action) {
        // Conditional, local-only branches are exercised by the role matrix.
        if (!event.branches) assert.equal(action.start.to ?? event.from, path.to);
        continue;
      }
      const call = action.call ?? ir.actions.find((a) => a.name === action.start.effects[0][1].name).call;
      assert.equal(call.api, namespace + "." + screen.apiBindings[path.action.apiCall].openapi.operationId);
      assert.equal(call.pending, path.to);
      if (path.onSuccess) assert.equal(call.success.to, path.onSuccess.to);
      if (path.onError) assert.equal(call.failure.to, path.onError.to);
      if ((namespace === "Notifications" || namespace === "Users") && call.unknown) {
        const uncertain = path.onError.cases.find((c) => c.when.code === "RESULT_UNKNOWN");
        assert.equal(uncertain.to, call.unknown.to);
        assert.equal(uncertain.expects.message.text, call.unknown.effects.find(([op]) => op === "show")[1]);
      }
    }
  }
}

test("role list and detail preserve the selected ID and reject unrelated responses", async () => {
  const { createCompiledRuntime } = await import("@screen-spec/core/runtime");
  const { parseYaml } = await import("@screen-spec/core");
  const root = "examples/pages/permissions/";
  function compile(name) {
    const file = root + name + ".screen";
    const ir = JSON.parse(cli(["compile", file, "--contracts", root + "contracts.tsv"]).stdout);
    const { screen } = roleDocument(name, ir);
    checkAdminScreen(ir, screen, "Permissions");
    return { ir, screen };
  }
  const list = compile("role-list"),
    detail = compile("role-detail");
  const table = parseYaml(readFileSync("examples/components/ui.yaml", "utf8")).components.ui.DataTable;
  assert.equal(table.fields.rows.eventContext.rowId.type, "string");
  for (const [{ screen, ir }, instance, targets] of [
    [list, "roleTable", ["keyword", "searchButton", "roleTable.rows"]],
    [
      detail,
      "permissionTable",
      [
        "name",
        "description",
        "userCount",
        "permissionCount",
        "permissionTable.rows",
        "showUsersButton",
        "backButton",
      ],
    ],
  ]) {
    const ui = screen.ui[instance];
    assert.equal(ui.component.$ref, "../../components/ui.yaml#/components/ui/DataTable");
    const repeat = ir.views.find((v) => v.kind === "repeat");
    assert.equal(ui.bindings["rows.value"].source, "data." + repeat.bind[0]);
    assert.deepEqual(repeat.keys, [[repeat.id, ui.bindings["rows.rowKey"].value]]);
    const columns = repeat.children
      .filter((v) => v.kind === "label")
      .map((v) => {
        assert.equal(v.value[0], "get");
        assert.equal(v.value[1][0], repeat.id);
        return { key: v.value[1][1], label: v.label };
      });
    assert.deepEqual(columns, ui.bindings["header.value"].value);
    assert.equal(
      ir.views.find((v) => v.id === "sortButton").click.name,
      ui.events[table.fields.header.eventId],
    );
    const [image] = screen.design.images;
    assert.equal(image.url, "wireframes/" + screen.id + ".svg");
    assert.deepEqual(
      image.mappings.map((m) => m.target),
      targets,
    );
    for (const { target, regions } of image.mappings) {
      assert.ok(target === instance + ".rows" || ir.views.some((v) => v.id === target), target);
      assert.ok(regions.length);
      for (const { x, y, width, height } of regions)
        assert.ok(x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1 && y + height <= 1);
    }
  }
  assert.equal(list.screen.ui.roleTable.events[table.fields.rows.eventId], "openRole");
  assert.equal(list.screen.transitions.toRoleDetail.to, detail.screen.id);
  assert.equal(detail.screen.route, "/roles/{roleId}");
  assert.equal(detail.screen.params.path.roleId.required, true);
  const role = { id: "R2", name: "確認者", description: "参照", userCount: 1, permissionCount: 1 };
  const first = { ...role, id: "R1" };
  const rt = createCompiledRuntime(list.ir, { roleRows: [first, role] });
  assert.equal(rt.send("emptyButton"), false);
  assert.deepEqual(rt.send("loadedButton"), []);
  const [limit] = list.screen.fields.keyword.validations;
  assert.deepEqual([limit.rule, limit.value], ["maxLength", 50]);
  const boundary = "確".repeat(48) + "🌸";
  assert.deepEqual(rt.send("keyword", { value: boundary + "認" }), []);
  const before = rt.snapshot();
  assert.equal(rt.send("searchButton"), false);
  assert.equal(rt.send("sortButton"), false);
  assert.deepEqual(rt.snapshot(), before);
  assert.deepEqual(rt.send("keyword", { value: boundary }), []);
  const [search] = rt.send("searchButton");
  assert.deepEqual([search.api, search.args], ["Permissions.listRoles", [boundary]]);
  assert.equal(rt.send("loadedButton"), false);
  assert.equal(rt.send("row.open", { key: ["R2"] }), false);
  assert.equal(rt.reply(search.id, { kind: "success", result: { data: [role, role], total: 2 } }), false);
  assert.deepEqual(rt.reply(search.id, { kind: "success", result: { data: [role, first], total: 2 } }), []);
  rt.send("loadedButton");
  assert.equal(rt.send("row.open", { key: ["R3"] }), false);
  assert.deepEqual(rt.send("row.open", { key: ["R2"] }), []);
  const destination = roleDestination(list.screen, detail.screen, rt.snapshot().data);
  assert.equal(destination.url, "/roles/R2");
  const { roleId } = destination.params;
  assert.equal(roleId, "R2");
  const [sort] = rt.send("sortButton");
  assert.equal(rt.snapshot().data.selectedId, "");
  assert.equal(roleDestination(list.screen, detail.screen, rt.snapshot().data), undefined);
  rt.reply(sort.id, { kind: "failure" });
  const [retry] = rt.send("searchButton");
  rt.reply(retry.id, { kind: "success", result: { data: [], total: 0 } });
  assert.equal(rt.send("loadedButton"), false);
  assert.deepEqual(rt.send("emptyButton"), []);
  assert.equal(rt.snapshot().state, "empty");

  const open = (id) => createCompiledRuntime(detail.ir, { roleId: id, permissionRows: [] });
  assert.equal(open("").send("fetchButton"), false);
  const permission = { id: "P", resource: "users", action: "read", effect: "allow" };
  for (const [id, count, visible] of [
    ["R1", 1, false],
    ["R2", 0, false],
    ["R2", 1, true],
  ]) {
    const page = open(roleId);
    assert.equal(page.send("loadedButton"), false);
    const [request] = page.send("fetchButton");
    assert.deepEqual([request.api, request.args], ["Permissions.getRoleById", ["R2"]]);
    assert.equal(page.send("fetchButton"), false);
    assert.deepEqual(
      page.reply(request.id, {
        kind: "success",
        result: { data: { ...role, id, userCount: count }, permissions: [permission] },
      }),
      [],
    );
    assert.equal(page.reply(request.id, { kind: "failure" }), false);
    if (id !== roleId) {
      assert.equal(page.send("loadedButton"), false);
      assert.equal(page.read("name"), undefined);
      assert.equal(page.send("showUsersButton"), false);
      assert.ok(page.send("fetchButton"));
      continue;
    }
    assert.deepEqual(page.send("loadedButton"), []);
    assert.equal(page.read("name"), role.name);
    assert.equal(page.read("permission.effect", ["P"]), "allow");
    assert.equal(page.read("showUsersButton") !== undefined, visible);
    assert.equal(page.send("showUsersButton") !== false, visible);
    assert.deepEqual(page.send("backButton"), []);
  }
});

test("notification selection, archive and edit stay bound to the requested item", async () => {
  const { createCompiledRuntime } = await import("@screen-spec/core/runtime");
  const root = "examples/pages/notifications/";
  const compile = (name) => {
    const file = root + name + ".screen";
    const ir = JSON.parse(cli(["compile", file, "--contracts", root + "contracts.tsv"]).stdout);
    const { screen } = notificationDocument(name, ir);
    checkAdminScreen(ir, screen, "Notifications");
    return (initial) => createCompiledRuntime(ir, initial);
  };
  const list = compile("list"),
    detail = compile("detail"),
    edit = compile("edit");
  const item = {
    id: "N2",
    title: "通知",
    body: "本文",
    channel: "web",
    status: "draft",
    publishAt: "2026-12-21T00:00:00Z",
  };
  const rows = list({ notificationRows: [item] });
  rows.send("loadedButton");
  rows.send("keyword", { value: "通知" });
  rows.send("status", { value: "draft" });
  rows.send("pageInput", { value: 2 });
  const [request] = rows.send("pageButton");
  assert.deepEqual(request.args, ["通知", "draft", 2]);
  assert.equal(rows.send("searchButton"), false);
  rows.reply(request.id, {
    kind: "success",
    result: { data: [{ ...item, id: "N1" }, item], page: 2, total: 22, pageSize: 20 },
  });
  rows.send("loadedButton");
  assert.equal(rows.read("currentPage"), 2);
  assert.equal(rows.send("row.open", { key: ["missing"] }), false);
  rows.send("row.open", { key: ["N2"] });
  const notificationId = rows.snapshot().data.selectedId;
  assert.equal(notificationId, "N2");
  rows.send("createButton");
  assert.equal(rows.snapshot().data.selectedId, "");
  checkResponseTarget(
    () => {
      const rt = detail({ notificationId });
      const [get] = rt.send("fetchButton");
      rt.reply(get.id, { kind: "success", result: { data: item } });
      rt.send("loadedButton");
      return rt;
    },
    "archiveButton",
    "N2",
    { ...item, status: "archived" },
    "archived",
  );
  checkResponseTarget(
    () => edit({ notificationId, subject: "元の件名", content: "元の本文", destination: "web" }),
    "saveButton",
    "N2",
    item,
    "saved",
  );
  for (const kind of ["archived", "success", "failure", "unknown", "mismatch"]) {
    const page = detail({ notificationId });
    const [get] = page.send("fetchButton");
    assert.deepEqual([get.api, get.args], ["Notifications.getNotificationById", ["N2"]]);
    const data = {
      ...item,
      id: kind === "mismatch" ? "N1" : "N2",
      status: kind === "archived" ? "archived" : "draft",
    };
    page.reply(get.id, { kind: "success", result: { data } });
    if (kind === "mismatch") {
      assert.equal(page.send("loadedButton"), false);
      assert.equal(page.read("title"), undefined);
      assert.equal(page.send("archiveButton"), false);
      continue;
    }
    page.send("loadedButton");
    assert.equal(page.read("title"), "通知");
    if (kind === "archived") {
      assert.equal(page.read("archiveButton"), undefined);
      assert.equal(page.send("archiveButton"), false);
      continue;
    }
    const [archive] = page.send("archiveButton");
    assert.deepEqual(archive.args, ["N2"]);
    assert.equal(page.send("archiveButton"), false);
    page.reply(
      archive.id,
      kind === "success" ? { kind, result: { data: { ...item, status: "archived" } } } : { kind },
    );
    assert.equal(
      page.snapshot().state,
      { success: "archived", failure: "error", unknown: "uncertain" }[kind],
    );
    assert.equal(page.send("archiveButton"), false);
  }
  for (const id of ["", notificationId]) {
    const draft = edit({ notificationId: id });
    for (const [key, value] of [
      ["title", "下書き"],
      ["body", "本文"],
      ["channel", "web"],
    ])
      draft.send(key, { value });
    if (!id) {
      assert.equal(draft.send("saveButton"), false);
      continue;
    }
    const [first] = draft.send("saveButton");
    assert.equal(first.args[4], "now");
    draft.reply(first.id, { kind: "failure" });
    assert.equal(draft.read("title"), "下書き");
    const [retry] = draft.send("saveButton");
    assert.equal(draft.reply(first.id, { kind: "success", result: { data: item } }), false);
    draft.reply(retry.id, { kind: "success", result: { data: item } });
    assert.equal(draft.snapshot().state, "saved");
    assert.equal(draft.snapshot().data.subject, item.title);
  }
  const create = edit({ creating: true });
  create.send("title", { value: "新規" });
  create.send("body", { value: "本文" });
  create.send("channel", { value: "push" });
  assert.equal(create.send("saveButton"), false);
  create.send("deliveryTiming", { value: "scheduled" });
  assert.equal(create.send("createSaveButton"), false);
  create.send("publishAt", { value: "2028-03-01T00:00:00Z" });
  create.send("deliveryTiming", { value: "now" });
  create.send("title", { value: "あ".repeat(101) });
  assert.equal(create.send("createSaveButton"), false);
  create.send("title", { value: "あ".repeat(100) });
  const [post] = create.send("createSaveButton");
  const wire = notificationRequest(post, Date.parse("2028-01-01T00:00:00Z"));
  assert.equal(wire.method, "POST");
  assert.equal(Object.hasOwn(wire.body, "publishAt"), false);
  assert.equal(create.send("createSaveButton"), false);
  create.reply(post.id, { kind: "success", result: { data: item } });
  assert.equal(create.snapshot().data.notificationId, item.id);
  assert.equal(create.snapshot().state, "saved");
  const form = edit({ notificationId });
  assert.equal(form.send("saveButton"), false);
  for (const [key, value] of [
    ["title", "通知"],
    ["body", "本文"],
    ["channel", "web"],
  ])
    form.send(key, { value });
  form.send("previewButton");
  assert.equal(form.send("saveButton"), false);
  form.send("closeButton");
  assert.equal(form.read("publishAt"), undefined);
  form.send("deliveryTiming", { value: "scheduled" });
  form.send("publishAt", { value: item.publishAt });
  const [save] = form.send("saveButton");
  assert.deepEqual(save.args, ["N2", "通知", "本文", "web", "scheduled", item.publishAt]);
  assert.equal(form.send("saveButton"), false);
  form.reply(save.id, { kind: "unknown" });
  assert.equal(form.snapshot().state, "uncertain");
  assert.equal(form.send("saveButton"), false);
});

test("user list passes the selected ID and user edit respects actor and target independently", async () => {
  const { createCompiledRuntime } = await import("@screen-spec/core/runtime");
  const { adminContract, checkUpdate } = await import("../../../experiments/phase7/handoff.mjs");
  const { list, edit, api, fields } = await adminContract();
  const root = "examples/pages/users/";
  function compile(name, screen) {
    const ir = JSON.parse(
      cli(["compile", root + name + ".screen", "--contracts", root + "contracts.tsv"]).stdout,
    );
    checkAdminScreen(ir, screen, "Users");
    return ir;
  }
  const listIr = compile("list", list),
    editIr = compile("edit", edit);
  const user = { id: "U2", name: "A", email: "a@example.test", role: "admin", status: "active" };
  const users = createCompiledRuntime(listIr, { userRows: [user] });
  users.send("loadedButton");
  assert.equal(users.read("row.status", ["U2"]), "active");
  users.send("keyword", { value: "A" });
  users.send("role", { value: "admin" });
  users.send("sizeInput", { value: 50 });
  const [load] = users.send("sizeButton");
  assert.deepEqual(load.args, ["A", "admin", 1, 50]);
  assert.equal(users.send("row.open", { key: ["U2"] }), false);
  users.reply(load.id, {
    kind: "success",
    result: { data: [{ ...user, id: "U1" }, user], total: 2, page: 1, pageSize: 50 },
  });
  users.send("loadedButton");
  users.send("row.open", { key: ["U2"] });
  const userId = users.snapshot().data.selectedId;
  assert.equal(userId, "U2");
  const { accessFor, editSession } = await import("../../../examples/pages/users/access.mjs");
  const open = (actor, targetRole, overrides = {}) =>
    createCompiledRuntime(editIr, {
      userId,
      loadedId: user.id,
      fullName: user.name,
      address: user.email,
      assignedRole: targetRole,
      ...accessFor(actor),
      ...overrides,
    });
  assert.deepEqual(
    edit.accessControl,
    (await import("../../../examples/pages/users/access.mjs")).accessControl,
  );
  checkResponseTarget(
    () => {
      const rt = open("admin", "admin");
      rt.send("editButton");
      return rt;
    },
    "submitButton",
    "U2",
    user,
    "viewing",
  );
  const live = editSession(createCompiledRuntime, editIr, user, "admin");
  live.send("editButton");
  live.send("role", { value: "editor" });
  live.changeActor("editor");
  assert.equal(live.send("submitButton"), false);
  assert.equal(live.snapshot().data.assignedRole, "admin");
  live.send("editButton");
  assert.equal(live.send("role", { value: "viewer" }), false);
  const [stale] = live.send("submitButton");
  live.changeActor("viewer");
  assert.equal(live.reply(stale.id, { kind: "success", result: { data: user } }), false);
  assert.equal(live.send("editButton"), false);
  live.changeActor("admin");
  live.send("editButton");
  live.send("name", { value: "長".repeat(51) });
  assert.equal(live.send("submitButton"), false);
  live.send("name", { value: "長".repeat(50) });
  const [current] = live.send("submitButton");
  assert.notEqual(current.id, stale.id);
  assert.equal(live.reply(stale.id, { kind: "failure" }), false);
  assert.equal(live.snapshot().state, "submitting");
  for (const actor of ["admin", "editor", "viewer", "unknown"]) {
    for (const targetRole of ["admin", "editor", "viewer"]) {
      const rt = open(actor, targetRole);
      const accept = (actor === "admin" || actor === "editor") && targetRole !== "viewer";
      assert.equal(rt.send("editButton") !== false, accept);
      assert.equal(rt.send("name", { value: "B" }) !== false, accept);
      assert.equal(rt.send("role", { value: "editor" }) !== false, accept && actor === "admin");
      assert.equal(rt.send("submitButton") !== false, accept);
    }
  }
  for (const data of [{ userId: "" }, { loadedId: "U1" }, { canEdit: false }]) {
    assert.equal(open("admin", "admin", data).send("editButton"), false);
  }
  const blocked = open("editor", "admin", { canSubmit: false });
  blocked.send("editButton");
  assert.equal(blocked.send("submitButton"), false);
  assert.deepEqual(
    checkUpdate({ list, edit, fields, api }, { actor: "editor", targetRole: "admin", args: { userId } }),
    [],
  );
  const page = open("admin", "admin");
  page.send("editButton");
  assert.deepEqual(page.send("altEmail", { value: "other@example.test" }), []);
  page.send("name", { value: "B" });
  const [first] = page.send("submitButton");
  assert.deepEqual(first.args, ["U2", "B", user.email, "admin"]);
  assert.equal(page.send("submitButton"), false);
  page.reply(first.id, { kind: "failure", code: "VALIDATION_ERROR" });
  assert.equal(page.snapshot().state, "editing");
  const [second] = page.send("submitButton");
  page.reply(second.id, { kind: "failure" });
  assert.equal(page.snapshot().state, "error");
  page.send("retryButton");
  const [third] = page.send("submitButton");
  assert.equal(page.reply(second.id, { kind: "success", result: { data: user } }), false);
  page.reply(third.id, { kind: "success", result: { data: { ...user, name: "B" } } });
  assert.equal(page.snapshot().state, "viewing");
  assert.equal(page.snapshot().messages.at(-1), "更新しました");
});

test("user DSL and generated design preserve both independent fixture cases", async (t) => {
  const { copySpecs } = await import("../../../apps/viewer/scripts/copy-specs.mjs");
  const { publishAdmin } = await import("../../../apps/viewer/scripts/publish-admin.mjs");
  const root = mkdtempSync(join(tmpdir(), "user-generation-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  copySpecs(resolve("examples"), root);
  publishAdmin(join(root, "dsl"), []);
  const base = join(root, "pages/users/edit");
  const args = ["--test-data", join(root, "fixtures/users/edit.fixtures.yaml"), "--format", "csv"];
  const fixtureRows = (file, options = []) =>
    cli(["testgen", file, ...options, ...args])
      .stdout.split("\n")
      .filter((row) => row.startsWith("fixture."));
  const expected = fixtureRows(base + ".view.json");
  assert.deepEqual(
    expected.map((row) => row.split(",")[0]),
    ["fixture.existingEditor.initial", "fixture.adminUser.initial"],
  );
  assert.deepEqual(
    fixtureRows(base + ".screen", ["--contracts", join(root, "pages/users/contracts.tsv")]),
    expected,
  );
});

test("publish admin IR and detailed tabs from the same DSL sources", async () => {
  const { publishAdmin } = await import("../../../apps/viewer/scripts/publish-admin.mjs");
  const { discoverSpecFiles } = await import("../../../apps/viewer/scripts/copy-specs.mjs");
  const { validateSpec, resolveRefs, analyzeProject } = await import("@screen-spec/core");
  const { resolveDocument, nodeFileLoader } = await import("@screen-spec/core/node");
  const { pathToFileURL } = await import("node:url");
  const { mkdirSync, existsSync } = await import("node:fs");
  const dir = mkdtempSync(join(tmpdir(), "roles-"));
  try {
    const out = join(dir, "dsl");
    mkdirSync(out);
    writeFileSync(join(dir, "manifest.json"), "[]");
    const items = [];
    publishAdmin(out, items);
    const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
    assert.deepEqual(
      items.map((i) => i.id),
      [
        "role-list",
        "role-detail",
        "audit-log",
        "notification-list",
        "notification-detail",
        "notification-edit",
        "user-list",
        "user-edit",
      ],
    );
    assert.equal(manifest.length, 8);
    assert.deepEqual(discoverSpecFiles(resolve("examples")).screens, []);
    const docs = await Promise.all(
      discoverSpecFiles(resolve("examples")).screens.map((file) =>
        resolveDocument(resolve("examples", file)),
      ),
    );
    for (const item of items) {
      const file =
        item.kind === "user"
          ? "pages/users/" + item.id.slice(5)
          : item.kind === "notification"
            ? "pages/notifications/" + item.id.slice(13)
            : item.id === "audit-log"
              ? "pages/audit/log"
              : "pages/permissions/" + item.id;
      assert.ok(!existsSync("examples/" + file + ".screen.yaml"));
      assert.ok(manifest.includes(file + ".view.json"));
      const raw = readFileSync(join(dir, file + ".view.json"), "utf8");
      const uri = pathToFileURL(resolve("examples", file + ".view.json")).href;
      const result = await validateSpec(raw, uri, nodeFileLoader);
      assert.equal(result.valid, true, JSON.stringify(result.issues));
      assert.deepEqual(result.warnings, [], item.id + " " + JSON.stringify(result.warnings));
      docs.push(await resolveRefs(JSON.parse(raw), uri, nodeFileLoader));
      assert.deepEqual(result.issues, []);
      const { screen } = JSON.parse(raw);
      assert.equal(screen.id, item.id);
      if (item.id === "role-list")
        assert.equal(screen.fields.keyword.validations[0].message, "Role名は50文字以内で入力してください");
      else if (item.id === "role-detail") {
        assert.equal(screen.fields.showUsersButton.visibleWhen, "fields.userCount > 0");
        assert.equal(screen.fields.showUsersButton.enabledWhen, "fields.userCount > 0");
      }
      assert.deepEqual(
        item.transitions,
        Object.entries(screen.transitions).map(([key, t]) => ({ key, ...t })),
      );
      const example = JSON.parse(readFileSync(join(out, item.id + ".json"), "utf8"));
      assert.equal(example.source, readFileSync("examples/" + file + ".screen", "utf8"));
      assert.equal(example.ir.title, screen.name);
    }
    const documents = docs.map(({ screen }) => ({ id: screen.id, screen }));
    assert.equal(documents.length, 8);
    assert.deepEqual(analyzeProject(documents), []);
    const usersAndAudit = documents.filter(({ id }) => ["user-edit", "user-list", "audit-log"].includes(id));
    assert.equal(usersAndAudit.length, 3);
    assert.deepEqual(analyzeProject(usersAndAudit), []);
    const notices = documents.filter(({ id }) => id.startsWith("notification-"));
    assert.equal(notices.length, 3);
    assert.deepEqual(analyzeProject(notices), []);
    const byId = Object.fromEntries(notices.map(({ id, screen }) => [id, screen]));
    assert.equal(
      byId["notification-list"].fields.keyword.validations[0].message,
      "検索キーワードは100文字以内で入力してください",
    );
    assert.equal(byId["notification-detail"].fields.archiveButton.visibleWhen, 'fields.status != "archived"');
    const edit = byId["notification-edit"];
    assert.equal(edit.fields.publishAt.visibleWhen, 'fields.deliveryTiming == "scheduled"');
    assert.ok(edit.fields.saveButton.enabledWhen.includes('fields.title != ""'));
    for (const [id, rule, message] of [
      ["title", "maxLength", "タイトルは100文字以内で入力してください"],
      ["body", "maxLength", "本文は5000文字以内で入力してください"],
      ["channel", "required", "配信先を選択してください"],
      ["publishAt", "minDate", "公開日時は現在より後の日時を指定してください"],
    ])
      assert.equal(edit.fields[id].validations.find((v) => v.rule === rule).message, message);
    for (const id of ["save", "create"])
      assert.deepEqual(
        edit.events[id].branches.map((b) => b.onSuccess.expects.message.text),
        ["公開予約しました", "公開しました"],
      );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("weekly editable alone changes permission without changing shown, effective or applied", async (t) => {
  const { createCompiledRuntime, toViewerIr } = await import("@screen-spec/core/runtime");
  const source = readFileSync(weeklyScreen, "utf8");
  const guarded = fixture(t)(
    "guarded.screen",
    source.replace("editable inPeriod", "editable inPeriod && standard > 0"),
  );
  const before = composed(weeklyScreen),
    after = composed(guarded);
  assert.deepEqual(after.arrays[0].fields, before.arrays[0].fields);
  const rows = [];
  for (const inPeriod of [false, true])
    for (let standard = 0; standard <= 100; standard++)
      for (let override = -1; override <= 100; override++) {
        rows.push({
          member: String(rows.length),
          week: "w",
          standard,
          inPeriod,
          ...(override < 0 ? {} : { override }),
        });
      }
  const make = (ir) => createCompiledRuntime(toViewerIr(ir).program, { assignments: rows });
  const a = make(before),
    b = make(after);
  for (const row of rows) {
    const key = [row.member, row.week];
    assert.equal(a.available("weeklyRate", key), row.inPeriod);
    const allowed = row.inPeriod && row.standard > 0;
    assert.equal(b.available("weeklyRate", key), allowed);
    if (!allowed) assert.equal(b.send("weeklyRate", { key, value: "" }), false);
    for (const rt of [a, b]) {
      assert.equal(rt.read("weeklyRate", key), row.inPeriod ? row.override : 0);
      assert.equal(
        rt.get("assignments", key, "effective"),
        row.inPeriod ? (row.override ?? row.standard) : 0,
      );
      assert.equal(rt.applied("assignments", key), row.override);
    }
  }
  const key = [rows.at(-1).member, "w"];
  assert.equal(b.send("weeklyRate", { key, value: 30 }), true);
  const pending = b.requestPreview("assignments");
  b.setField("assignments", key, "standard", 0);
  assert.equal(b.resolvePreview(pending, true), false);
  assert.equal(b.available("applyButton"), false);
  assert.equal(b.send("weeklyRate", { key, value: 0 }), false);
  assert.equal(b.read("weeklyRate", key), 30);
  assert.equal(b.applied("assignments", key), 100);
});

test("M37: compare actor and target through selected rows and direct routes", async (t) => {
  const { identityCases } = await import("../../../experiments/phase7/identity.mjs");
  const { adminContract } = await import("../../../experiments/phase7/handoff.mjs");
  const root = "examples/pages/users/";
  const compile = (path) => JSON.parse(cli(["compile", path, "--contracts", root + "contracts.tsv"]).stdout);
  const source = readFileSync(root + "edit.screen", "utf8");
  const candidate = source.replace(' && assignedRole != "viewer"', "");
  assert.notEqual(source, candidate);
  identityCases(
    await adminContract(),
    compile(root + "list.screen"),
    compile(root + "edit.screen"),
    compile(fixture(t)("candidate.screen", candidate)),
  );
});

test(
  "M37: check browser history and write recovery",
  {
    skip:
      !process.env.GITHUB_ACTIONS && !process.env.CHROMIUM && "Set CHROMIUM to run browser checks locally",
  },
  async () => {
    await import("../../../experiments/phase7/identity-browser.mjs");
  },
);

test(
  "M36.1: compare browser input and programmatic values",
  {
    skip:
      !process.env.GITHUB_ACTIONS && !process.env.CHROMIUM && "Set CHROMIUM to run browser checks locally",
  },
  async () => {
    await import("../../../experiments/m36-fields/limits-browser.mjs");
  },
);

test("M36.1: sample the 300-screen editor on the same runner", async () => {
  await import("../../../experiments/m36-fields/measure.mjs");
});
