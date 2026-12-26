import { analyzeScreen } from "../src/analyze.js";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { resolveDocument } from "../src/node.js";
import { parseCondition } from "../src/expr.js";
import { evaluateCondition, prepareOperation, type EvaluationScreen } from "../src/evaluate.js";
import { editCases, weeklyCases } from "./evaluation-cases.js";

async function example(path: string): Promise<EvaluationScreen> {
  const file = fileURLToPath(new URL(`../../../examples/${path}`, import.meta.url));
  return ((await resolveDocument(file)) as { screen: EvaluationScreen }).screen;
}

// Isolate the evaluator's shared-target behavior. The CLI suite exercises the compiled cells.
const sharedCells: EvaluationScreen = {
  fields: { a14: { type: "number", eventId: "changeWeek" }, b14: { type: "number", eventId: "changeWeek" } },
  events: { changeWeek: { from: "ready", to: "edited" } },
};

describe("条件評価", () => {
  it.each([
    ['fields.value == ""', "", true],
    ["fields.value == 0", 0, true],
    ["fields.value == false", false, true],
    ["fields.value == null", null, true],
    ["fields.value != null", null, false],
    ['fields.value != "viewer"', "editor", true],
  ] as const)("%s は明示値 %s を評価する", (condition, value, expected) => {
    expect(evaluateCondition(parseCondition(condition), { value })).toEqual({
      kind: "known",
      value: expected,
    });
  });

  it.each([
    ['fields.role != "viewer"', {}, "missing-input"],
    ['fields.role != "viewer"', { role: null }, "type-mismatch"],
    ["fields.value == 0", { value: "0" }, "type-mismatch"],
    ["fields.value > 0", { value: "1" }, "type-mismatch"],
    ["event.value == true", {}, "unsupported-expression"],
    ["fields.value == 0.0.0", { value: 0 }, "invalid-expression"],
    ["fields.constructor == null", {}, "missing-input"],
    ["fields.value = true", { value: true }, "invalid-expression"],
  ] as const)("%s の判定不能には理由がある", (condition, fields, reason) => {
    expect(evaluateCondition(parseCondition(condition), fields)).toMatchObject({
      kind: "inconclusive",
      reason,
    });
  });
});

describe("Operation Availability と Branch 選択", () => {
  it("実画面の判定表を独立した期待値と比較する", async () => {
    const edit = prepareOperation(await example("pages/users/edit.view.json"), "edit");
    for (const { input, expected } of editCases) {
      const result = edit.evaluate({ ...input, state: "viewing" });
      if ("branch" in expected) {
        expect(result).toEqual({ kind: "selected", ...expected });
      } else {
        expect(result.kind).toBe(expected.reason);
      }
    }
    expect(edit.evaluate({ state: "editing", actor: "admin", fields: { role: "admin" } })).toMatchObject({
      kind: "denied",
      reason: "state",
    });
    expect(edit.evaluate({ state: "viewing", fields: { role: "admin" } })).toMatchObject({
      kind: "inconclusive",
      reason: "missing-input",
    });
  });

  it("Yabane の期間と試算の判定は独立。期待値を観測値に使わない", () => {
    const edit = prepareOperation(sharedCells, "changeWeek", "a14");
    // Isolate the external gate. The real preview lifecycle is exercised in the compiled CLI suite.
    const apply = prepareOperation(
      { events: { applyPlan: { from: "editing", to: "applied" } } },
      "applyPlan",
    );
    for (const { input, expected } of weeklyCases) {
      const result = edit.evaluate({
        state: "ready",
        fields: {},
        externalAvailability: "inPeriod" in input ? input.inPeriod : "unknown",
      });
      const applyResult = apply.evaluate({
        state: "editing",
        fields: {},
        externalAvailability: input.previewReady,
      });
      expect(result.kind).toBe(expected.edit === "allowed" ? "selected" : expected.edit);
      expect(applyResult.kind).toBe(expected.apply === "allowed" ? "selected" : expected.apply);
    }
  });

  const choice = (branches: NonNullable<EvaluationScreen["events"]>[string]["branches"]) =>
    prepareOperation(
      {
        fields: { value: { type: "text" } },
        events: { go: { from: "ready", branches } },
      },
      "go",
    );

  it("両方が真でも記述順の最初を選ぶ", () => {
    const operation = choice([
      { id: "first", when: 'fields.value != "viewer"', to: "firstState" },
      { id: "second", when: 'fields.value == "admin"', to: "secondState" },
    ]);
    expect(operation.evaluate({ state: "ready", fields: { value: "admin" } })).toEqual({
      kind: "selected",
      branch: "first",
      to: "firstState",
    });
    expect(operation.evaluate({ state: "ready", fields: { value: "viewer" } })).toEqual({ kind: "no-match" });
  });

  it("先行する判定不能を後続やFallbackで隠さない", () => {
    const operation = choice([
      { id: "first", when: 'fields.value == "admin"', to: "firstState" },
      { id: "second", when: "true == true", to: "secondState" },
      { id: "fallback", otherwise: true, to: "ready" },
    ]);
    expect(operation.evaluate({ state: "ready", fields: {} })).toMatchObject({
      kind: "inconclusive",
      reason: "missing-input",
      at: "first",
    });
  });

  it("操作対象の表示・活性と権限の個別指定を考慮する", () => {
    const operation = prepareOperation(
      {
        fields: {
          button: {
            type: "button",
            visibleWhen: "fields.visible == true",
            enabledWhen: "fields.enabled == true",
          },
        },
        events: { go: { from: "ready", target: "button", to: "done" } },
        accessControl: {
          roles: {
            admin: {
              screen: { view: true },
              events: { "*": { execute: true } },
              fields: { "*": { view: true } },
            },
            viewer: {
              screen: { view: true },
              events: { "*": { execute: true }, go: { execute: false } },
              fields: { "*": { view: true } },
            },
          },
        },
      },
      "go",
    );
    const snapshot = { state: "ready", actor: "admin", fields: { visible: true, enabled: true } };
    expect(operation.evaluate(snapshot)).toEqual({ kind: "selected", to: "done" });
    expect(operation.evaluate({ ...snapshot, actor: "viewer", fields: {} })).toMatchObject({
      kind: "denied",
      reason: "permission",
    });
    expect(operation.evaluate({ ...snapshot, fields: { visible: false } })).toMatchObject({
      kind: "denied",
      reason: "visibility",
    });
    expect(operation.evaluate({ ...snapshot, fields: { visible: true, enabled: false } })).toMatchObject({
      kind: "denied",
      reason: "enabled",
    });
    expect(operation.evaluate({ ...snapshot, fields: { visible: true } })).toMatchObject({
      kind: "inconclusive",
      reason: "missing-input",
    });
  });
});

describe("評価対象の境界", () => {
  it("対象を指定した操作は他の項目を列挙せず、指定の整合性と活性条件を検査する", () => {
    let scans = 0;
    const fields = new Proxy(
      {
        save: { type: "button", eventId: "shared", enabledWhen: "fields.valid == true" },
        other: { type: "button", eventId: "shared" },
        unrelated: { type: "button" },
      },
      {
        ownKeys(target) {
          scans++;
          return Reflect.ownKeys(target);
        },
      },
    );
    const screen = {
      fields,
      events: {
        direct: { from: "editing", to: "done", target: "save" },
        shared: { from: "editing", to: "done" },
      },
    };
    const input = { state: "editing", fields: { valid: false } };
    for (const op of [prepareOperation(screen, "direct"), prepareOperation(screen, "shared", "save")]) {
      expect(op.evaluate(input)).toEqual({ kind: "denied", reason: "enabled" });
    }
    expect(prepareOperation(screen, "direct", "other").evaluate(input).kind).toBe("inconclusive");
    expect(prepareOperation(screen, "shared", "unrelated").evaluate(input).kind).toBe("inconclusive");
    expect(scans).toBe(0);
  });

  it("共通 Event の操作対象が曖昧な場合は判定不能", () => {
    const screen = sharedCells;
    expect(prepareOperation(screen, "changeWeek").evaluate({ state: "ready", fields: {} })).toMatchObject({
      kind: "inconclusive",
      reason: "unsupported-operation",
    });
    expect(
      prepareOperation(screen, "changeWeek", "b14").evaluate({
        state: "ready",
        fields: {},
        externalAvailability: false,
      }),
    ).toMatchObject({ kind: "denied", reason: "external-availability" });
  });

  it("操作可否が不明なら分岐を評価しない", async () => {
    const screen = await example("pages/users/edit.view.json");
    const edit = prepareOperation(screen, "edit");
    expect(
      edit.evaluate({
        actor: "admin",
        state: "viewing",
        fields: { role: "admin" },
        externalAvailability: "unknown",
      }),
    ).toMatchObject({ kind: "inconclusive", reason: "external-availability" });
    expect(edit.evaluate({ actor: "viewer", state: "viewing", fields: {} })).toMatchObject({
      kind: "denied",
      reason: "permission",
    });
  });

  it("既定値や Binding の解決結果を入力し、評価器は未解決値を補完しない", async () => {
    const edit = prepareOperation(await example("pages/users/edit.view.json"), "edit");
    expect(edit.evaluate({ actor: "admin", state: "viewing", fields: { role: "viewer" } })).toEqual({
      kind: "selected",
      branch: "readOnly",
      to: "viewing",
    });
    expect(edit.evaluate({ actor: "admin", state: "viewing", fields: {} })).toMatchObject({
      kind: "inconclusive",
      reason: "missing-input",
      reference: "fields.role",
    });
  });

  it("数値の境界と論理積・論理和の優先順位を保持する", () => {
    const expr = parseCondition("fields.n > 0 && fields.n <= 2 || fields.n >= 5 && fields.n < 7");
    for (const n of [0, 1, 2, 3, 4, 5, 6, 7])
      expect(evaluateCondition(expr, { n })).toEqual({ kind: "known", value: [1, 2, 5, 6].includes(n) });
    expect(
      evaluateCondition(parseCondition("fields.a == true || fields.b == false"), { a: true }),
    ).toMatchObject({ kind: "inconclusive", reason: "missing-input" });
  });
  it("先頭が偽でも後続の欠損・型違い・未対応式を拒否の証明にしない", () => {
    const expr = parseCondition("fields.a == true && fields.b == false");
    expect(evaluateCondition(expr, { a: false })).toMatchObject({
      kind: "inconclusive",
      reason: "missing-input",
    });
    expect(evaluateCondition(expr, { a: false, b: "false" })).toMatchObject({
      kind: "inconclusive",
      reason: "type-mismatch",
    });
    expect(evaluateCondition(expr, { a: true, b: false })).toEqual({ kind: "known", value: true });
    const enabledWhen = "fields.a == true && event.b > 0";
    expect(evaluateCondition(parseCondition(enabledWhen), { a: false, b: 1 })).toMatchObject({
      kind: "inconclusive",
      reason: "unsupported-expression",
    });
    expect(analyzeScreen({ fields: { complete: { type: "button", enabledWhen } } })).toContainEqual(
      expect.objectContaining({ code: "unsupported-expression", where: "complete" }),
    );
  });
});
