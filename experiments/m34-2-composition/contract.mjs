// Design probes only. No new grammar, viewer adapter, or production API.
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createCompiledRuntime } from "../../packages/core/dist/runtime.js";

function compile(file) {
  return JSON.parse(execFileSync(process.argv[2], [file, "--ir"], { encoding: "utf8" }));
}
function example(name) {
  return new URL("../../examples/yabane/" + name + ".screen", import.meta.url);
}
function fragment(text) {
  const dir = mkdtempSync(join(tmpdir(), "composition-"));
  try {
    const path = join(dir, "part.screen");
    writeFileSync(path, text);
    return compile(path);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const weekly = compile(fileURLToPath(example("weekly")));
const exchange = compile(fileURLToPath(example("exchange")));
const key = ["a", "w1"];
const rows = [
  { member: "b", week: "w1", standard: 70, inPeriod: true },
  { member: "a", week: "w1", standard: 80, inPeriod: false, override: 50 },
];

test("A displayed percentage cannot serve as the draft or its edit permission", () => {
  const cells = createCompiledRuntime(weekly, rows);
  const read = () => [
    cells.get(key, "display"),
    cells.get(key, "override"),
    cells.get(key, "effective"),
    cells.editable(key),
  ];
  assert.deepEqual(read(), [0, 50, 0, false]);
  assert.equal(cells.edit(key, 0), false);
  cells.setField(key, "inPeriod", true);
  assert.deepEqual(read(), [50, 50, 50, true]);
  cells.edit(key, 0);
  assert.deepEqual(read(), [0, 0, 0, true]);
  cells.edit(key, "");
  assert.deepEqual(read(), [undefined, undefined, 80, true]);
  assert.equal(cells.get(["b", "w1"], "effective"), 70);
});

// Deliberately run disconnected engines to expose what a screen transaction must prevent.
test("A successful guard alone moves the screen even if application fails", () => {
  const screen = fragment(`screen Weekly "週別アサイン" {
    data { previewReady bool }
    state { initial editing, applied }
    button applyButton "計画に反映" -> applyPlan
    action applyPlan: editing -> applied require previewReady
  }`);
  const blocked = createCompiledRuntime(screen, { previewReady: false });
  assert.equal(blocked.send("applyButton"), false);
  const ui = createCompiledRuntime(screen, { previewReady: true });
  const cells = createCompiledRuntime(weekly, rows);
  cells.setField(key, "inPeriod", true);
  cells.edit(key, 0);
  assert.deepEqual(ui.send("applyButton"), []);
  cells.apply(false);
  assert.deepEqual([ui.snapshot().state, cells.applied(key)], ["applied", 50]);
});

test("An unversioned success commits edits made after the preview", () => {
  const cells = createCompiledRuntime(weekly, rows);
  cells.setField(key, "inPeriod", true);
  cells.edit(key, 0);
  const previewed = cells.get(key, "override");
  cells.edit(key, 25);
  cells.apply(true);
  assert.deepEqual([previewed, cells.applied(key)], [0, 25]);
});

test("A count stored as zero does not prove that zero was received", () => {
  const rt = createCompiledRuntime(exchange);
  const read = () => rt.input("read", { csv: "sample" }).id;
  const inspect = () => [
    rt.snapshot().data.count,
    rt.received("count"),
    rt.available("apply", { replace: false }),
  ];
  assert.deepEqual(inspect(), [0, undefined, false]);
  rt.reply(read(), "success", { count: 0, candidate: "empty" });
  assert.deepEqual(inspect(), [0, 0, false]);
  rt.reply(read(), "success", { count: 2, candidate: "fresh" });
  assert.deepEqual(inspect(), [2, 2, true]);
  const next = read();
  assert.deepEqual(inspect(), [0, undefined, false]);
  rt.reply(next, "failure", { error: "invalid" });
  assert.deepEqual(inspect(), [0, undefined, false]);
  assert.equal(rt.snapshot().data.candidate, null);
});

test("Visibility cannot be inferred from availability or the presence of a count", () => {
  const rt = createCompiledRuntime(exchange);
  const id = rt.input("read", { csv: "sample" }).id;
  rt.reply(id, "success", { count: 2, candidate: "fresh" });
  assert.equal(rt.available("apply", {}), false);
  assert.equal(rt.available("apply", { replace: false }), true);
  assert.deepEqual(rt.input("apply", { replace: true }).args, { candidate: "fresh", replace: true });
  assert.equal(rt.received("count"), 2);
  assert.equal(rt.available("apply", { replace: true }), false);
});

test("A removed guard changes behavior even if the layout stays the same", () => {
  const source = readFileSync(example("exchange"), "utf8");
  const changed = fragment(source.replace("  when count > 0", ""));
  function acceptsEmpty(ir) {
    const rt = createCompiledRuntime(ir);
    const read = rt.input("read", { csv: "sample" });
    rt.reply(read.id, "success", { count: 0, candidate: "empty" });
    return rt.available("apply", { replace: false });
  }
  assert.deepEqual([acceptsEmpty(exchange), acceptsEmpty(changed)], [false, true]);
});

// A local result notification, never an external write. Tokens are scoped to this screen.
function proposedWeekly() {
  const cells = createCompiledRuntime(weekly, rows);
  let state = "editing",
    revision = 0,
    preview,
    pending;
  function invalidate() {
    revision++;
    preview = pending = undefined;
  }
  return {
    inspect: () => [state, cells.applied(key), cells.get(key, "override")],
    edit(value) {
      if (state !== "editing" || !cells.edit(key, value)) return false;
      invalidate();
      return true;
    },
    period(value) {
      if (state !== "editing") return false;
      cells.setField(key, "inPeriod", value);
      invalidate();
      return true;
    },
    startPreview() {
      if (state !== "editing" || pending) return;
      preview = { token: Object.freeze({ revision }), ready: false };
      return preview.token;
    },
    resolvePreview(token, ready) {
      if (!preview || token !== preview.token || preview.ready || token.revision !== revision) return false;
      if (ready === true) preview.ready = true;
      else preview = undefined;
      return true;
    },
    request() {
      if (state !== "editing" || !preview?.ready || pending) return;
      pending = Object.freeze({ revision });
      return pending;
    },
    finish(token, success) {
      if (!pending || token !== pending || token.revision !== revision || typeof success !== "boolean")
        return false;
      pending = undefined;
      if (success) {
        cells.apply(true);
        state = "applied";
      }
      return true;
    },
  };
}
test("Proposed local commit rejects stale, duplicate and foreign results", () => {
  const a = proposedWeekly(),
    b = proposedWeekly();
  assert.equal(a.request(), undefined);
  const old = a.startPreview();
  a.period(true);
  assert.equal(a.resolvePreview(old, true), false);
  a.edit(0);
  const superseded = a.startPreview();
  const current = a.startPreview();
  assert.equal(a.resolvePreview(superseded, true), false);
  assert.equal(a.request(), undefined);
  assert.equal(a.resolvePreview(current, true), true);
  const first = a.request();
  assert.ok(first);
  assert.equal(a.request(), undefined);
  assert.equal(a.finish(first, false), true);
  assert.deepEqual(a.inspect(), ["editing", 50, 0]);
  const retry = a.request();
  assert.ok(retry);
  assert.equal(a.finish(first, true), false);
  a.edit(25);
  assert.equal(a.finish(retry, true), false);
  assert.deepEqual(a.inspect(), ["editing", 50, 25]);
  assert.equal(a.request(), undefined);
  a.resolvePreview(a.startPreview(), true);
  const last = a.request();
  b.period(true);
  b.edit(0);
  b.edit(25);
  b.resolvePreview(b.startPreview(), true);
  const other = b.request();
  assert.equal(last.revision, other.revision);
  assert.equal(a.finish(other, true), false);
  assert.equal(a.finish(last, true), true);
  assert.equal(a.finish(last, true), false);
  assert.deepEqual(a.inspect(), ["applied", 25, 25]);
  assert.equal(a.edit(70), false);
});
