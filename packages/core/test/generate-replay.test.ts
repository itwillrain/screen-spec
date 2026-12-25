import { expect, it } from "vitest";
import { calculateBranchCoverage } from "../src/branch-coverage.js";
import { branchCandidates, counterexampleCandidate, generateReplayTests } from "../src/generate-replay.js";

const screen = {
  id: "users",
  fields: { role: { type: "select" } },
  events: {
    edit: {
      from: "list",
      branches: [
        { id: "allow", when: 'fields.role == "admin"', to: "edit" },
        { id: "deny", otherwise: true, to: "list" },
      ],
    },
  },
};
const coverage = calculateBranchCoverage(
  screen,
  "edit",
  {
    domain: { state: "list", fields: { role: ["admin", "viewer"] } },
    fixtureFields: { role: ["role"] },
  },
  [{ screen: "users", fixtures: [{ id: "a", given: { role: "admin" } }] }],
);
const initial = { state: "idle", fields: {} };
it("M10の未確認入力だけを候補にし、実測から期待値を作らない", () => {
  const candidates = branchCandidates(coverage);
  expect(candidates).toEqual([
    { id: "edit/deny", initial: { state: "list", fields: { role: "viewer" } }, actions: ["edit"] },
  ]);
  const result = generateReplayTests(candidates);
  expect(result.pending).toEqual(["edit/deny"]);
  for (const body of [result.vitest, result.playwright]) {
    expect(body).toContain("test.skip");
    expect(body).not.toContain("viewer");
  }
});
it("M25の添字列どおりに再生し、範囲外・重複添字・空列を拒否する", () => {
  const steps = ["read", "refresh", "late", "success"];
  expect(counterexampleCandidate("csv", initial, steps, [0, 1, 3, 2]).actions).toEqual([
    "read",
    "refresh",
    "success",
    "late",
  ]);
  for (const trace of [[-1], [0, 0], [0.5], [4], []])
    expect(() => counterexampleCandidate("csv", initial, steps, trace)).toThrow();
});
it("部分的な期待値やID重複、非有限値を成功扱いしない", () => {
  const input = { id: "csv", initial, actions: ["A", "B"] };
  expect(() => generateReplayTests([{ ...input, expected: ["reading"] }])).toThrow();
  expect(() => generateReplayTests([input, input])).toThrow();
  expect(() =>
    generateReplayTests([{ ...input, initial: { state: "x", fields: { n: NaN } }, expected: ["a", "b"] }]),
  ).toThrow();
});
it("仕様由来の文字列をコードから分離して同じ入力で再生成できる", () => {
  const example = { id: 'a\n"; throw Error()', initial, actions: ["`" + "$" + "{boom}"], expected: ["done"] };
  const a = generateReplayTests([example]);
  expect(a).toEqual(generateReplayTests([example]));
  expect(a.pending).toEqual([]);
  expect(a.playwright).toContain("getByTestId");
  expect(a.vitest).toContain("dispatch");
});
