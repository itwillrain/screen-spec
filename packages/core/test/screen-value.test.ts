import assert from "node:assert/strict";
import { test } from "vitest";
import { parseCondition } from "../src/expr.js";
import { evaluateCondition } from "../src/evaluate.js";
import { checkValue, type ScreenValue } from "../src/screen-value.js";

const week = "2026-12-14";
const draft = { role: "draft", type: "number", optional: true } as const;
const effective = { role: "effective", type: "number" } as const;

test("週指定の未指定と明示0を区別し、実効値だけをM7へ渡す", () => {
  const condition = parseCondition("fields.rate == 0");
  for (const [weeks, zero] of [
    [{}, false],
    [{ [week]: 0 }, true],
  ] as const) {
    const result = checkValue({ role: "draft", fields: weeks }, week, draft);
    assert.ok(result.ok);
    const rate = result.value.present ? result.value.value : 80;
    const field = checkValue({ role: "effective", fields: { rate } }, "rate", effective);
    assert.ok(field.ok && field.value.present);
    assert.deepEqual(evaluateCondition(condition, { rate: field.value.value }), {
      kind: "known",
      value: zero,
    });
  }
});

test("空欄は指定を消し、文字列0は数値0を反映する。元の計画は保持する", () => {
  const plan = Object.freeze({ [week]: 50, other: 30 });
  for (const raw of ["", "0"]) {
    const input = checkValue({ role: "input", fields: { rate: raw } }, "rate", {
      role: "input",
      type: "string",
    });
    assert.ok(input.ok && input.value.present);
    const weeks: Record<string, number> = { ...plan };
    if (input.value.value === "") delete weeks[week];
    else weeks[week] = Number(input.value.value);
    const edit = checkValue({ role: "draft", fields: weeks }, week, draft);
    assert.ok(edit.ok);
    const applied = apply(edit.value);
    assert.deepEqual(applied, raw === "" ? { other: 30 } : { other: 30, [week]: 0 });
    assert.equal(plan[week], 50);
  }
  function apply(value: ScreenValue<"draft", number>) {
    const fields: Record<string, number> = { ...plan };
    if (value.present) fields[week] = value.value;
    else delete fields[week];
    const result = checkValue({ role: "applied", fields }, week, { ...draft, role: "applied" });
    assert.ok(result.ok);
    return fields;
  }
});

test("同じ数値でも入力・下書き・反映値は実効値の代わりに渡せない", () => {
  for (const role of ["input", "draft", "applied"] as const) {
    assert.deepEqual(checkValue({ role, fields: { rate: 0 } }, "rate", effective), {
      ok: false,
      at: [role, "rate"],
      reason: "role-mismatch",
      expected: "effective",
    });
  }
});

test("必須値の欠落・明示null・型違いを位置付きで返す", () => {
  for (const [fields, reason] of [
    [{}, "missing"],
    [Object.create({ rate: 0 }), "missing"],
    [{ rate: null }, "null-not-allowed"],
    [{ rate: "" }, "type-mismatch"],
    [{ rate: false }, "type-mismatch"],
    [{ rate: undefined }, "type-mismatch"],
    [{ rate: Infinity }, "type-mismatch"],
    [{ rate: NaN }, "type-mismatch"],
  ] as const) {
    assert.deepEqual(checkValue({ role: "effective", fields }, "rate", effective), {
      ok: false,
      at: ["effective", "rate"],
      reason,
      expected: "number",
    });
  }
});

test("省略可能とnull許可は独立。falseも保持する", () => {
  const source = { role: "draft", fields: { [week]: null, replace: false } } as const;
  assert.deepEqual(checkValue(source, week, draft), {
    ok: false,
    at: ["draft", week],
    reason: "null-not-allowed",
    expected: "number",
  });
  assert.deepEqual(checkValue(source, week, { ...draft, nullable: true }), {
    ok: true,
    value: { role: "draft", present: true, value: null },
  });
  assert.deepEqual(checkValue(source, "replace", { role: "draft", type: "boolean" }), {
    ok: true,
    value: { role: "draft", present: true, value: false },
  });
});
