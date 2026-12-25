import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { verifyIr } from "../src/verify-ir.js";
const fixture = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL("../../../crates/screen-model/tests/" + name + ".generated.json", import.meta.url),
      "utf8",
    ),
  );
const room = fixture("room"),
  csv = fixture("exchange"),
  weekly = fixture("weekly");
const steps = [[{ send: "power" }, { send: "refresh" }]];
test("screen: all two-click traces and shortest counterexample", () => {
  const plan = [...steps, ...steps];
  const safe = verifyIr(room, {
    steps: plan,
    check: (t) => (t[0].requests.includes("Lab.setPower") && t.length === 2 ? !t[1].accepted : undefined),
  });
  expect(safe).toMatchObject({ status: "verified", evaluated: 6, checked: 2 });
  const broken = verifyIr(room, { steps: plan, check: (t) => t.at(-1)?.accepted === false });
  expect(broken).toMatchObject({
    status: "counterexample",
    trace: [{ step: { send: "power" }, state: "sending" }],
  });
});
test("CSV: cancelled request cannot restore a candidate after another read", () => {
  const read = { input: "read", payload: { csv: "x" } };
  const result = verifyIr(csv, {
    steps: [
      [read],
      [{ cancel: "cancelRead", request: 0 }],
      [read],
      [{ outcome: "success", request: 0, payload: { candidate: "old", count: 1 } }],
    ],
    check: (t) => (t.length === 4 ? !t[3].accepted && t[3].state === "reading" : undefined),
  });
  expect(result.status).toBe("verified");
});
test("weekly: reject edits outside the period", () => {
  const key = ["A", "W"] as const;
  const result = verifyIr(weekly, {
    initial: [{ member: "A", week: "W", standard: 80, inPeriod: false }],
    steps: [[0, 50, 100].map((value) => ({ edit: key, value }))],
    check: (t) => !t[0].accepted,
  });
  expect(result).toMatchObject({ status: "verified", checked: 3 });
});
test("unknown targets, missing requests, empty checks and limits cannot pass", () => {
  expect(verifyIr(room, { steps, limit: 1, check: () => true }).status).toBe("inconclusive");
  expect(verifyIr(room, { steps, check: () => undefined }).status).toBe("inconclusive");
  for (const step of [{ send: "typo" }, { reply: { kind: "unknown" as const }, request: 0 }])
    expect(verifyIr(room, { steps: [[step]], check: () => true }).status).toBe("inconclusive");
});

test("screen: stale and current replies are distinguished even when snapshots match", () => {
  const refresh = { send: "refresh" };
  const reply = { kind: "success" as const, result: { temperature: 0, powered: false } };
  const report = verifyIr(room, {
    steps: [
      [refresh],
      [refresh],
      [
        { reply, request: 0 },
        { reply, request: 1 },
      ],
    ],
    check: (t) => {
      if (t.length !== 3) return undefined;
      const last = t[2];
      return "reply" in last.step && last.accepted === (last.step.request === 1);
    },
  });
  expect(report).toMatchObject({ status: "verified", checked: 2 });
});
test("CSV: explicit zero and one produce opposite apply decisions", () => {
  const report = verifyIr(csv, {
    steps: [
      [{ input: "read", payload: { csv: "x" } }],
      [0, 1].map((count) => ({ outcome: "success", request: 0, payload: { candidate: "x", count } })),
      [{ input: "apply", payload: { replace: false } }],
    ],
    check: (t) => (t.length === 3 ? t[2].accepted === (t[1].data?.count === 1) : undefined),
  });
  expect(report).toMatchObject({ status: "verified", checked: 2 });
});
test("weekly: only a successful apply commits an explicit zero", () => {
  const key = ["A", "W"] as const;
  const report = verifyIr(weekly, {
    initial: [{ member: "A", week: "W", standard: 80, inPeriod: true }],
    steps: [[{ edit: key, value: 0 }], [true, false].map((apply) => ({ apply, key }))],
    check: (t) =>
      t.length === 2 && "apply" in t[1].step
        ? t[1].data?.applied === (t[1].step.apply ? 0 : undefined)
        : undefined,
  });
  expect(report).toMatchObject({ status: "verified", checked: 2 });
});
