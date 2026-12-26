import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { prepare } from "./review.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { scenarios } from "./scenarios.mjs";
import { sourceFor } from "./trace-fixture.mjs";
const s = scenarios(sourceFor("cart"));
test("independent cart sessions cover every question", () => {
  assert.deepEqual(Object.keys(s), ["S1", "S2", "Q1", "Q2", "R1", "R2", "R3", "P1", "P2", "U1", "U2"]);
  assert.equal(s.S1[0].quantity, 2);
  assert.equal(s.S1[0].next, false);
  assert.equal(s.S2.at(-1).accepted, false);
  assert.equal(s.S2.at(-1).quantity, 2);
  assert.equal(s.Q1.at(-1).total, 1800);
  assert.equal(s.Q1.at(-1).accepted, false);
  assert.equal(s.Q1.at(-1).message, "");
  assert.match(s.Q2[1].message, /金額を再計算/);
  assert.equal(s.Q2[1].total, undefined);
  assert.equal(s.Q2[3].next, false);
});
test("review guards and recovery remain observable", () => {
  assert.equal(s.R1[2].next, false);
  assert.equal(s.R1[3].next, true);
  assert.equal(s.R2.at(-2).next, true);
  assert.equal(s.R3[5].route, true);
  assert.equal(s.R3[5].agreed, false);
  assert.equal(s.R3[6].next, true);
  for (const id of ["P1", "P2"]) {
    const steps = s[id];
    assert.equal(steps.at(-5).next, false);
    assert.equal(steps.at(-4).next, true);
    assert.equal(steps.at(-1).orders, 2);
    assert.equal(steps.at(-1).state, "completed");
  }
  assert.equal(s.P1.at(-5).total, 1500);
  assert.equal(s.P2.at(-5).total, 1200);
  assert.match(s.U1.at(-1).message, /再注文せず履歴/);
  assert.equal(s.U1.at(-1).accepted, false);
  assert.equal(s.U2.at(-2).accepted, false);
  assert.equal(s.U2.at(-1).orders, 1);
  assert.match(s.U2.at(-1).message, /注文が完了/);
});

test("print both sets without scripts or answer keys and with matching prompts", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "forms-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync(process.execPath, [
    ...process.execArgv,
    "experiments/m34-evaluation/handout.mjs",
    dir,
    "a".repeat(40),
  ]);
  const read = (name) => readFileSync(join(dir, name), "utf8");
  const scope = JSON.parse(read("handout-scope.json"));
  const design = read("FORMS-design.html");
  const records = read("FORMS-records.html");
  for (const html of [design, records]) {
    assert.doesNotMatch(html, /<script|keep\.screen|採点表|正答率/i);
    for (const row of prepare(scope)
      .questions.split("\n")
      .filter((line) => /^\|[A-Z]\d\|/.test(line))) {
      assert.ok(html.includes(row.split("|")[2]));
    }
  }
  assert.equal(records.match(/<main /g).length, 11);
  assert.equal(records.match(/<tbody>/g).length, 11);
  assert.match(records, /再注文せず履歴/);
  assert.match(records, /金額を再計算してください/);
});
