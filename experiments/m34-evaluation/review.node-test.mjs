import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { prepare, report } from "./review.mjs";

const current = JSON.parse(readFileSync(new URL("./review-scope.json", import.meta.url), "utf8"));
function example() {
  const scope = structuredClone(current);
  scope.included = { R1: "Cart / 条件", U1: "Cart / 確認中" };
  delete scope.excluded.R1;
  delete scope.excluded.U1;
  return scope;
}
const pair = {
  design: { person: "A", seconds: 100, grades: { R1: "correct", U1: "unknown" }, resend: false },
  viewer: { person: "B", seconds: 70, grades: { R1: "unknown", U1: "misread" }, resend: true },
};
test("no common evidence means no handout or percentage", () => {
  const r = report(current, []);
  assert.equal(r.excluded.length, 11);
  assert.equal(r.reductionPercent, null);
  assert.throws(() => prepare(current));
  assert.throws(() => report(current, [pair]));
});
test("only common prompts are distributed, never evaluator notes or answers", () => {
  const { questions, blank } = prepare(example());
  assert.deepEqual(questions.match(/^[|][A-Z]\d/gm), ["|R1", "|U1"]);
  assert.ok(!questions.includes("Cart /"));
  assert.ok(!questions.includes("再送不可"));
  assert.deepEqual(Object.keys(blank.design.grades), ["R1", "U1"]);
  assert.equal(blank.viewer.seconds, null);
});
test("scope must partition all fixed IDs with nonempty reasons and references", () => {
  for (const patch of [{ S1: "x" }, { X1: "x" }, { R1: " " }]) {
    const s = example();
    Object.assign(s.included, patch);
    assert.throws(() => prepare(s));
  }
  const s = example();
  delete s.excluded.S2;
  assert.throws(() => prepare(s));
});
test("compare matched groups, count harmful advice inside misreads", () => {
  const b = structuredClone(pair);
  b.design.person = "C";
  b.viewer.person = "D";
  b.design.seconds = 200;
  b.viewer.seconds = 140;
  const r = report(example(), [pair, b]);
  assert.equal(r.design.median, 150);
  assert.equal(r.viewer.max, 140);
  assert.equal(r.reductionPercent, 30);
  assert.equal(r.viewer.people, 2);
  assert.deepEqual(r.viewer.totals, { correct: 0, misread: 2, unknown: 2 });
  assert.equal(r.viewer.resend, 2);
  assert.equal(r.viewer.byId.U1.misread, 2);
});
test("missing or zero baseline cannot produce savings", () => {
  for (const seconds of [null, 0]) {
    const b = structuredClone(pair);
    b.design.seconds = seconds;
    assert.equal(report(example(), [b]).reductionPercent, null);
  }
});
test("reject reused participants, omitted and surplus grades and inconsistent resend", () => {
  for (const patch of [
    { person: "A" },
    { seconds: -1 },
    { grades: { U1: "misread" } },
    { grades: { ...pair.viewer.grades, R3: "unknown" } },
    { grades: { R1: "unknown", U1: "correct" } },
    { resend: null },
  ]) {
    assert.throws(() => report(example(), [{ ...pair, viewer: { ...pair.viewer, ...patch } }]));
  }
  assert.throws(() => report(example(), [pair, pair]));
});
test("CLI keeps the scope with the scores and rejects a changed reference", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "forms-review-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "scope.json");
  const run = (mode, input = "") =>
    spawnSync(process.execPath, [fileURLToPath(new URL("./review.mjs", import.meta.url)), mode, path], {
      encoding: "utf8",
      input,
    });
  const scope = example();
  writeFileSync(path, JSON.stringify(scope));
  const template = JSON.parse(run("template").stdout);
  assert.deepEqual(template.scope, scope);
  const input = JSON.stringify({ ...template, pairs: [pair] });
  assert.equal(JSON.parse(run("report", input).stdout).reductionPercent, 30);
  scope.included.R1 = "different";
  writeFileSync(path, JSON.stringify(scope));
  assert.notEqual(run("report", input).status, 0);
});
test("no U1 does not imply zero resend advice", () => {
  const scope = example();
  delete scope.included.U1;
  scope.excluded.U1 = "not visible";
  assert.equal(report(scope, []).viewer.resend, null);
  assert.ok(!Object.hasOwn(prepare(scope).blank.design, "resend"));
});
