import { describe, expect, it } from "vitest";
import { diagnoseBranches } from "../src/branch-diagnostics.js";
import type { EvaluationScreen } from "../src/evaluate.js";

const first = { id: "editable", when: 'fields.role != "viewer"', to: "editing" };
const second = { id: "admin", when: 'fields.role == "admin"', to: "adminEditing" };
const screen = (
  branches: NonNullable<NonNullable<EvaluationScreen["events"]>[string]["branches"]> = [first, second],
): EvaluationScreen => ({
  fields: { role: { type: "select" } },
  events: { edit: { from: "viewing", branches } },
});
const domain = { state: "viewing", fields: { role: ["admin", "editor", "viewer"] } };

describe("有限の Input Domain の分岐診断", () => {
  it("条件が真になる入力と選ばれる入力を区別し、隠蔽とNo Matchの根拠を返す", () => {
    const report = diagnoseBranches(screen(), "edit", domain);
    expect(report).toMatchObject({
      totalInputs: "3",
      evaluatedInputs: 3,
      exhaustive: true,
      counts: { selected: 2, denied: 0, noMatch: 1, inconclusive: 0 },
      noMatchExample: { fields: { role: "viewer" } },
      branches: [
        { id: "editable", status: "selectable", conditionTrueCount: 2, selectedCount: 2 },
        {
          id: "admin",
          status: "shadowed",
          conditionTrueCount: 1,
          selectedCount: 0,
          shadowedCount: 1,
          shadowedExample: { by: "editable", input: { fields: { role: "admin" } } },
        },
      ],
    });
  });

  it("順序を交換すると両方に到達する", () => {
    expect(diagnoseBranches(screen([second, first]), "edit", domain).branches).toMatchObject([
      { id: "admin", status: "selectable", selectedCount: 1 },
      { id: "editable", status: "selectable", selectedCount: 1, shadowedCount: 1 },
    ]);
  });

  it("上限で全入力を調べていない場合、到達不能や隠蔽を断定しない", () => {
    const report = diagnoseBranches(screen(), "edit", { ...domain, maxInputs: 1 });
    expect(report).toMatchObject({
      exhaustive: false,
      evaluatedInputs: 1,
      totalInputs: "3",
      branches: [
        { id: "editable", status: "selectable" },
        { id: "admin", status: "inconclusive", shadowedCount: 1 },
      ],
    });
    expect(diagnoseBranches(screen(), "edit", { ...domain, maxInputs: 3 }).exhaustive).toBe(true);
  });

  it("未指定を暗黙の値にせず、No Matchや到達不能と区別する", () => {
    expect(diagnoseBranches(screen(), "edit", { state: "viewing", fields: {} })).toMatchObject({
      exhaustive: true,
      counts: { noMatch: 0, inconclusive: 1 },
      inconclusiveExample: { result: { reason: "missing-input" } },
      branches: [{ status: "inconclusive" }, { status: "inconclusive" }],
    });
  });

  it("先行条件が判定不能でも、操作可能なら後続条件の真偽は独立して観測する", () => {
    const report = diagnoseBranches(screen([first, { ...second, when: "fields.flag == true" }]), "edit", {
      state: "viewing",
      fields: { flag: [true] },
    });
    expect(report).toMatchObject({
      counts: { selected: 0, inconclusive: 1 },
      branches: [
        { status: "inconclusive", unknownConditionCount: 1 },
        { status: "inconclusive", conditionTrueCount: 1, shadowedCount: 0 },
      ],
    });
  });

  it("操作不可はNo Matchと区別し、到達可能性の断定に使わない", () => {
    expect(diagnoseBranches(screen(), "edit", { ...domain, state: "editing" })).toMatchObject({
      counts: { denied: 3, noMatch: 0 },
      branches: [{ status: "inconclusive" }, { status: "inconclusive" }],
    });
  });

  it("数値比較が成立しても先に選ばれる分岐があれば隠蔽を検出する", () => {
    const report = diagnoseBranches(screen([first, { ...second, when: "fields.amount > 0" }]), "edit", {
      state: "viewing",
      fields: { role: ["admin"], amount: [1] },
    });
    expect(report.branches[1]).toMatchObject({ status: "shadowed", unknownConditionCount: 0 });
  });

  it("後続の式が未対応なら、その分岐の隠蔽は断定しない", () => {
    const report = diagnoseBranches(screen([first, { ...second, when: "event.amount > 0" }]), "edit", {
      state: "viewing",
      fields: { role: ["admin"], amount: [1] },
    });
    expect(report).toMatchObject({
      counts: { selected: 1, inconclusive: 0 },
      branches: [
        { status: "selectable" },
        {
          status: "inconclusive",
          unknownConditionCount: 1,
          unknownConditionExample: {
            input: { fields: { role: "admin", amount: 1 } },
            result: { kind: "inconclusive", reason: "unsupported-expression" },
          },
        },
      ],
    });
  });

  it("全件で条件が偽の場合だけ到達不能を断定する", () => {
    expect(
      diagnoseBranches(screen([second]), "edit", { state: "viewing", fields: { role: ["viewer"] } }).branches,
    ).toMatchObject([{ status: "unreachable", conditionTrueCount: 0 }]);
  });

  it("Fallback Branch は通常の条件成立数に混ぜない", () => {
    const report = diagnoseBranches(
      screen([first, { id: "fallback", to: "viewing", otherwise: true }]),
      "edit",
      domain,
    );
    expect(report.branches[1]).toMatchObject({
      id: "fallback",
      conditionTrueCount: null,
      selectedCount: 1,
      status: "selectable",
    });
  });

  it("複数の有限定義域の直積を重複なしで調べる", () => {
    expect(
      diagnoseBranches(screen(), "edit", {
        ...domain,
        fields: { role: ["admin", "viewer"], flag: [false, true], count: [0, null] },
      }),
    ).toMatchObject({
      totalInputs: "8",
      evaluatedInputs: 8,
      counts: { selected: 4, noMatch: 4 },
    });
  });

  it.each([
    { state: "viewing", fields: { role: [] } },
    { state: "viewing", fields: { role: ["admin", "admin"] } },
    { state: "viewing", fields: { role: [undefined] } },
    { state: "viewing", fields: { role: [{ value: "admin" }] } },
    { state: "viewing", fields: { role: [Infinity] } },
    { ...domain, maxInputs: 0 },
    { ...domain, maxInputs: 100001 },
    { ...domain, maxInputs: 1.5 },
    { ...domain, typo: true },
  ])("不正なInput Domainは拒否する: %j", (invalid) => {
    expect(() => diagnoseBranches(screen(), "edit", invalid)).toThrow();
  });

  it("定義域の直積が巨大でも上限までだけ列挙する", () => {
    const fields = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`field${i}`, [0, 1]]));
    expect(diagnoseBranches(screen(), "edit", { state: "viewing", fields, maxInputs: 2 })).toMatchObject({
      totalInputs: "1099511627776",
      evaluatedInputs: 2,
      exhaustive: false,
    });
  });
});
