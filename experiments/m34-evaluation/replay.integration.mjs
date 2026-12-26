import assert from "node:assert/strict";
import { test } from "node:test";
import { compare, evaluate } from "./replay.mjs";

test("detect the first difference even if later states converge", () => {
  const baseline = [
    ["edit", { flag: false, allowed: false }],
    ["reply", { flag: false, allowed: true }],
    ["reset", { flag: false, allowed: false }],
  ];
  const after = [
    ["edit", { flag: true, allowed: false }],
    ["reply", { flag: true, allowed: false }],
    baseline[2],
  ];
  const r = compare(baseline, baseline, after);
  assert.equal(r.first, "edit");
  assert.equal(r.firstAvailability, "reply");
  assert.deepEqual(
    r.rows.map((x) => x.diff),
    [["flag"], ["flag", "allowed"], []],
  );
  assert.throws(() => compare(baseline, after, after));
  assert.throws(() => compare(baseline, baseline, after.slice(1)));
  assert.throws(() => compare(baseline, baseline, [...after].reverse()));
});

test("replay real CSV and Cart sources with independent controls", () => {
  const { csv, cart } = evaluate();
  assert.equal(csv.late.first, "refresh B");
  assert.equal(csv.late.firstAvailability, "B success");
  assert.equal(csv.late.rows[2].after.accepted, null);
  assert.equal(csv.late.rows[3].before.candidate, "fresh");
  assert.equal(csv.late.rows[3].after.error, "obsolete");
  assert.equal(csv.failure.first, null);
  assert.equal(csv.latest.rows.at(-1).before.error, "current");
  assert.equal(csv.pending.rows[2].after.state, "failed");
  assert.equal(csv.latest.rows.at(-1).after.accepted, null);
  assert.equal(cart.fixed.firstAvailability, "quote B");
  assert.deepEqual(cart.keep.rows[4].diff, ["agreed"]);
  assert.deepEqual(cart.keep.rows[5].diff, ["agreed", "allowed"]);
  assert.equal(csv.latest.rows.at(-1).before.accepted, true);
  assert.equal(csv.zero.firstAvailability, "B empty");
  assert.deepEqual(csv.zero.rows.at(-1).diff, ["allowed"]);
  assert.equal(csv.pending.rows[2].before.accepted, false);
  assert.equal(csv.pending.rows.at(-1).before.state, "applied");
  assert.equal(csv.cancel.first, null);
  assert.equal(csv.label.first, null);
  assert.equal(cart.keep.first, "quantity 3");
  assert.equal(cart.keep.firstAvailability, "quote B");
  assert.equal(cart.keep.rows.at(-1).after.state, "reviewing");
  assert.equal(cart.fixed.first, "request A");
  assert.equal(cart.label.first, null);
});
