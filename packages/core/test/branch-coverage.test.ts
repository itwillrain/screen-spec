import assert from "node:assert/strict";
import { it } from "vitest";
import { calculateBranchCoverage } from "../src/branch-coverage.js";
import type { EvaluationScreen } from "../src/evaluate.js";

const screen: EvaluationScreen & { id: string } = {
  id: "user-edit",
  states: { viewing: {}, editing: {} },
  fields: { role: { type: "select" } },
  events: {
    edit: {
      from: "viewing",
      branches: [
        { id: "editable", when: 'fields.role != "viewer"', to: "editing" },
        { id: "readOnly", otherwise: true, to: "viewing" },
      ],
    },
  },
  accessControl: { roles: { admin: { screen: { view: true }, events: { edit: { execute: true } } } } },
};
const config = {
  domain: { state: "viewing", actor: "admin", fields: { role: ["admin", "editor", "viewer"] } },
  fixtureFields: { role: ["user", "role"] },
};
const fixture = (id: string, role: unknown) => ({
  id,
  given: { user: { role } },
  expected: { fields: { role: "viewer" } },
});
const data = (...fixtures: unknown[]) => [{ screen: "user-edit", fixtures }];
const a = fixture("adminUser", "admin");
const e = fixture("existingEditor", "editor");
const v = fixture("viewerUser", "viewer");

it("admin/editor は 1/2、viewer 追加で 2/2、期待値は評価入力に使わない", () => {
  const partial = calculateBranchCoverage(screen, "edit", config, data(a, e));
  assert.equal(partial.coveredBranches, 1);
  assert.equal(partial.selectableBranches, 2);
  assert.equal(partial.ratio, 0.5);
  assert.equal(partial.domainComplete, true);
  assert.deepEqual(partial.branches[0].fixtureIds, ["adminUser", "existingEditor"]);
  assert.deepEqual(partial.branches[1].missingExample?.fields, { role: "viewer" });
  assert.equal(calculateBranchCoverage(screen, "edit", config, data(a, e, v)).ratio, 1);
});

it("重複Fixture・別IDの同じ入力を分子に重複計上しない", () => {
  const result = calculateBranchCoverage(screen, "edit", config, data(a, a, e, fixture("copy", "editor")));
  assert.equal(result.ratio, 0.5);
  assert.equal(result.counts.selected, 4);
  assert.deepEqual(result.branches[0].fixtureIds, ["adminUser", "existingEditor", "copy"]);
});

it("No Match・隠蔽・定義域外を別々に扱う", () => {
  const altered = {
    ...screen,
    events: {
      edit: {
        from: "viewing",
        branches: [
          { id: "editable", when: 'fields.role != "viewer"', to: "editing" },
          { id: "shadowed", when: 'fields.role == "admin"', to: "viewing" },
        ],
      },
    },
  };
  const result = calculateBranchCoverage(altered, "edit", config, data(a, v, fixture("outside", "guest")));
  assert.equal(result.selectableBranches, 1);
  assert.equal(result.ratio, 1);
  assert.equal(result.counts.noMatch, 1);
  assert.equal(result.counts.outOfDomain, 1);
  assert.equal(result.branches[1].status, "shadowed");
});

it("入力不足・非スカラーを期待値で補わず判定不能にする", () => {
  const result = calculateBranchCoverage(
    screen,
    "edit",
    config,
    data({ id: "missing", expected: { fields: { role: "viewer" } } }, fixture("invalid", { id: "admin" })),
  );
  assert.equal(result.counts.inconclusive, 2);
  assert.equal(result.coveredBranches, 0);
  assert.equal(result.fixtures[0].result.kind, "inconclusive");
  assert.equal(result.fixtures[1].result.kind, "inconclusive");
});

it("分母ゼロなら網羅率を算出しない", () => {
  const result = calculateBranchCoverage(
    screen,
    "edit",
    { ...config, domain: { ...config.domain, state: "editing" } },
    data(a),
  );
  assert.equal(result.selectableBranches, 0);
  assert.equal(result.ratio, null);
  assert.equal(result.counts.denied, 1);
});

it("探索上限の外で選ばれたBranchを分母・分子に加えず、観測結果は保持する", () => {
  const result = calculateBranchCoverage(
    screen,
    "edit",
    { ...config, domain: { ...config.domain, maxInputs: 1 } },
    data(a, v),
  );
  assert.equal(result.domainComplete, false);
  assert.equal(result.selectableBranches, 1);
  assert.equal(result.coveredBranches, 1);
  assert.equal(result.counts.outsideDiagnosed, 1);
  assert.equal(result.fixtures[1].result.kind, "selected");
  assert.equal(result.branches[1].status, "inconclusive");
});

it("選択条件に必要な入力が定義域にない場合は判定不能", () => {
  const result = calculateBranchCoverage(
    screen,
    "edit",
    { domain: { state: "viewing", actor: "admin", fields: {} }, fixtureFields: {} },
    data(a),
  );
  assert.equal(result.domainComplete, false);
  assert.equal(result.selectableBranches, 0);
  assert.equal(result.ratio, null);
  assert.equal(result.counts.inconclusive, 1);
});

it("不正な設定・別Screen・不明な状態を拒否する", () => {
  assert.throws(() => calculateBranchCoverage(screen, "edit", { ...config, fixtureFields: {} }, data(a)));
  assert.throws(() => calculateBranchCoverage(screen, "edit", config, [{ screen: "other", fixtures: [a] }]));
  assert.throws(() =>
    calculateBranchCoverage(
      screen,
      "edit",
      { ...config, domain: { ...config.domain, state: "typo" } },
      data(a),
    ),
  );
});

it("明示的なnull・false・0は欠損にしない", () => {
  const altered = {
    ...screen,
    events: { edit: { from: "viewing", branches: [{ id: "fallback", otherwise: true, to: "viewing" }] } },
  };
  const report = calculateBranchCoverage(
    altered,
    "edit",
    { ...config, domain: { ...config.domain, fields: { role: [null, false, 0] } } },
    data(fixture("nullValue", null), fixture("falseValue", false), fixture("zeroValue", 0)),
  );
  assert.equal(report.counts.selected, 3);
  assert.equal(report.counts.inconclusive, 0);
  assert.equal(report.ratio, 1);
});

it("givenの継承プロパティを入力値として扱わない", () => {
  const report = calculateBranchCoverage(
    screen,
    "edit",
    config,
    data({ id: "inherited", given: Object.create({ user: { role: "admin" } }) }),
  );
  assert.equal(report.counts.inconclusive, 1);
  assert.equal(report.coveredBranches, 0);
});
