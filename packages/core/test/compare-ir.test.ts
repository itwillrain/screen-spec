import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { compareIr } from "../src/verify-ir.js";
import type { ScreenIr } from "../src/ir-runtime.js";
import type { FlowIr } from "../src/flow-runtime.js";
const fixture = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL("../../../crates/screen-model/tests/" + name + ".generated.json", import.meta.url),
      "utf8",
    ),
  );
const room: ScreenIr = fixture("room");
const csv: FlowIr = fixture("exchange");
const steps = [[{ send: "refresh" }, { send: "power" }], [{ send: "refresh" }]];

test("shortest difference includes changed request payload, without instance ids", () => {
  const changed = structuredClone(room);
  changed.actions.find((a) => a.name === "powerOn")!.call!.args = [false];
  const result = compareIr(room, changed, { steps });
  expect(result).toMatchObject({
    status: "changed",
    evaluated: 2,
    changes: ["arguments"],
    path: [{ send: "power" }],
    before: { arguments: [[true]] },
    after: { arguments: [[false]] },
  });
});
test("labels do not affect execution, but a different pending state does", () => {
  const changed = structuredClone(room);
  changed.views[0].label = "別名";
  expect(compareIr(room, changed, { steps })).toEqual({ status: "unchanged", evaluated: 4 });
  changed.actions.find((a) => a.name === "powerOn")!.call!.pending = "checking";
  expect(compareIr(room, changed, { steps })).toMatchObject({
    status: "changed",
    changes: ["state"],
    before: { state: "sending" },
    after: { state: "checking" },
  });
});
test("CSV: only zero candidates distinguish the two versions", () => {
  const changed = structuredClone(csv);
  changed.rules.find((r) => r.name === "apply")!.positive = null;
  const plan = {
    steps: [
      [{ input: "read", payload: { csv: "x" } }],
      [1, 0].map((count) => ({ outcome: "success", request: 0, payload: { candidate: "c", count } })),
      [{ input: "apply", payload: { replace: false } }],
    ],
  };
  expect(compareIr(csv, changed, plan)).toMatchObject({
    status: "changed",
    evaluated: 5,
    before: { accepted: false },
    after: { accepted: true, requests: ["updatePlan"] },
  });
  expect(compareIr(csv, changed, { ...plan, limit: 4 })).toMatchObject({
    status: "inconclusive",
    evaluated: 4,
  });
});
test("weekly: inherit and explicit zero differ even before applying a draft", () => {
  const weekly = fixture("weekly");
  const changed = structuredClone(weekly);
  changed.rules[2][3] = "standard";
  const initial = [{ member: "A", week: "W", standard: 80, inPeriod: true }];
  const edit = ["A", "W"] as const;
  expect(
    compareIr(weekly, changed, {
      initial,
      steps: [
        [
          { edit, value: "" },
          { edit, value: 0 },
        ],
      ],
    }),
  ).toMatchObject({
    status: "changed",
    evaluated: 2,
    changes: ["derived"],
    before: { derived: { effective: 0 } },
    after: { derived: { effective: 80 } },
  });
});
test("missing targets, different formats and untested paths are inconclusive", () => {
  const changed = structuredClone(room);
  changed.views = changed.views.filter((v) => v.id !== "power");
  expect(compareIr(room, changed, { steps })).toMatchObject({ status: "inconclusive", side: "after" });
  expect(compareIr(room, csv, { steps })).toMatchObject({ status: "inconclusive" });
  expect(compareIr(room, room, { steps: [] })).toMatchObject({ status: "inconclusive" });
});
test("CSV distinguishes received zero from an unobserved default", () => {
  const changed = structuredClone(csv);
  const write = changed.rules.find((r) => r.name === "success")!.writes.find((w) => w[0] === "count")!;
  Object.assign(write, ["count", "set", 0]);
  const plan = {
    steps: [
      [{ input: "read", payload: { csv: "a" } }],
      [{ outcome: "success", request: 0, payload: { candidate: "A", count: 0 } }],
    ],
  };
  expect(compareIr(csv, changed, plan)).toMatchObject({
    status: "changed",
    changes: ["received"],
    before: { received: { count: 0 } },
    after: { received: { count: undefined } },
  });
});
test("object member order has no effect; unresolved replies are not equality", () => {
  const changed = structuredClone(csv);
  changed.fields.reverse();
  expect(compareIr(csv, changed, { steps: [[{ input: "read", payload: { csv: "x" } }]] }).status).toBe(
    "unchanged",
  );
  expect(compareIr(room, room, { steps: [[{ reply: { kind: "unknown" }, request: 0 }]] })).toMatchObject({
    status: "inconclusive",
    side: "before",
    reason: "missing request",
  });
});
