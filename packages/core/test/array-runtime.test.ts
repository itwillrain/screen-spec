import { createCompositionRuntime } from "../src/composition-runtime.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { bindArray } from "../src/array-runtime.js";
import { parseYaml } from "../src/parse.js";

const ir = JSON.parse(
  readFileSync(new URL("../../../crates/screen-model/tests/weekly.generated.json", import.meta.url), "utf8"),
);
const weeks = ["2026-12-14", "2026-12-21"];
type Member = { id: string; rate: number; weeks: Record<string, number>; from?: string; through?: string };
function fixtures<T>(name: string) {
  const file = new URL(`../../../examples/yabane/${name}.fixtures.yaml`, import.meta.url);
  return (parseYaml(readFileSync(file, "utf8")) as { testData: { fixtures: T[] } }).testData.fixtures;
}
function record(m: Member, week: string) {
  const inPeriod = (!m.from || m.from <= week) && (!m.through || week <= m.through);
  return {
    member: m.id,
    week,
    standard: m.rate,
    inPeriod,
    ...(week in m.weeks ? { override: m.weeks[week] } : {}),
  };
}
const initial = fixtures<{
  id: string;
  given: { member: Omit<Member, "id"> };
  expected: { fields: { weeklyRate: number | string } };
}>("weekly");
test("Rustの生成物で週別5例の表示・実効値・期間外の保持を照合する", () => {
  expect(initial.map((f) => f.id)).toEqual([
    "inherited",
    "explicitZero",
    "overridden",
    "beforeStart",
    "afterEnd",
  ]);
  const table = bindArray(
    ir,
    initial.map((f) => record({ ...f.given.member, id: f.id }, weeks[0])),
  );
  const expected = [
    [80, true, undefined],
    [0, true, 0],
    [50, true, 50],
    [0, false, 50],
    [0, false, undefined],
  ];
  initial.forEach((f, i) => {
    const key = [f.id, weeks[0]] as const;
    expect(table.get(key, "display") ?? "").toBe(f.expected.fields.weeklyRate);
    expect([table.get(key, "effective"), table.editable(key), table.applied(key)]).toEqual(expected[i]);
  });
});
const matrix = fixtures<{
  id: string;
  given: { members: Member[] };
  expected: { fields: Record<string, number | string> };
}>("matrix");
for (const order of [weeks, [...weeks].reverse()]) {
  test.each(matrix)("並べ替え後も対象セルだけを変更する $id " + order[0], ({ given, expected }) => {
    const table = bindArray(
      ir,
      given.members.flatMap((m) => order.map((week) => record(m, week))),
    );
    const a14 = ["a", weeks[0]] as const,
      a21 = ["a", weeks[1]] as const;
    const b14 = ["b", weeks[0]] as const,
      b21 = ["b", weeks[1]] as const;
    for (const [field, key] of Object.entries({ a14, a21, b14, b21 })) {
      expect(table.get(key, "display") ?? "").toBe(expected.fields[field]);
    }
    expect(table.edit(b14, 0)).toBe(false);
    expect(table.edit(b21, 65)).toBe(true);
    expect([a14, a21, b14, b21].map((key) => table.get(key, "override"))).toEqual([0, undefined, 50, 65]);
    expect(table.applied(b21)).toBe(30);
    table.edit(a21, 50);
    expect(table.get(a21, "effective")).toBe(50);
    table.edit(a21, "");
    expect(table.get(a21, "effective")).toBe(80);
    table.edit(a21, 0);
    expect(table.get(a21, "effective")).toBe(0);
    table.apply(false);
    expect(table.applied(a21)).toBeUndefined();
    table.apply(true);
    expect(table.applied(a21)).toBe(0);
    expect(table.applied(b14)).toBe(50);
    expect(table.applied(b21)).toBe(65);
  });
}
const row = { member: "a", week: "w", standard: 80, inPeriod: true };
test("入力と生成物の破損を黙って補完しない", () => {
  for (const rows of [
    [row, row],
    [{ ...row, member: "" }],
    [{ ...row, override: null }],
    [{ ...row, standard: 101 }],
    [{ ...row, extra: true }],
  ]) {
    expect(() => bindArray(ir, rows)).toThrow();
  }
  for (const bad of [
    { format: "future" },
    { rules: [["x", "unsupported", "0"]] },
    { rules: [["x", "alias", "absent"]] },
    { editable: "standard" },
    { fields: [] },
  ]) {
    expect(() => bindArray({ ...ir, ...bad }, [row])).toThrow();
  }
  const t = bindArray(ir, [row]);
  expect(() => t.edit(["missing", "w"], 50)).toThrow();
  expect(() => t.edit(["a", "w"], NaN)).toThrow();
  expect(t.get(["a", "w"], "effective")).toBe(80);
});
test("派生値を編集条件に使い、区切り記号を含む複合キーも区別する", () => {
  const t = bindArray(
    { ...ir, rules: [...ir.rules, ["allowed", "alias", "inPeriod"]], editable: "allowed" },
    [
      { ...row, member: "a:b", week: "c" },
      { ...row, member: "a", week: "b:c", inPeriod: false },
    ],
  );
  expect(t.edit(["a:b", "c"], 50)).toBe(true);
  expect(t.edit(["a", "b:c"], 60)).toBe(false);
});

test("期間を戻すと保持した下書きが再表示され、反映済みの値は変わらない", () => {
  const key = ["a", "w"] as const;
  const table = bindArray(ir, [{ ...row, override: 30 }]);
  table.edit(key, 50);
  table.setField(key, "inPeriod", false);
  expect(table.get(key, "display")).toBe(0);
  expect(table.get(key, "effective")).toBe(0);
  expect(table.edit(key, "")).toBe(false);
  expect(() => table.setField(key, "override", 0)).toThrow();
  expect(() => table.setField(key, "inPeriod", 1)).toThrow();
  expect(() => table.setField(key, "display", 1)).toThrow();
  table.setField(key, "inPeriod", true);
  expect(table.get(key, "display")).toBe(50);
  expect(table.get(key, "effective")).toBe(50);
  expect(table.applied(key)).toBe(30);
});

test("週別の標準値101通り・週指定102通りを期間内外で照合する", () => {
  const key = ["a", "w"] as const;
  const table = bindArray(ir, [row]);
  for (let standard = 0; standard <= 100; standard++) {
    table.setField(key, "standard", standard);
    for (let rate = -1; rate <= 100; rate++) {
      const draft = rate === -1 ? undefined : rate;
      assert.equal(table.edit(key, draft ?? ""), true);
      table.setField(key, "inPeriod", false);
      assert.equal(table.get(key, "display"), 0);
      assert.equal(table.get(key, "effective"), 0);
      assert.equal(table.editable(key), false);
      table.setField(key, "inPeriod", true);
      assert.equal(table.get(key, "display"), draft);
      assert.equal(table.get(key, "effective"), draft ?? standard);
      assert.equal(table.applied(key), undefined);
    }
  }
});

test("編集可否は表示値と分離し、更新後の同じ行で再判定する", () => {
  const key = ["a", "w1"] as const;
  const table = bindArray(
    {
      ...ir,
      editable: [
        ["flag", "inPeriod"],
        ["gt", "standard", 0],
      ],
    },
    [{ member: "a", week: "w1", standard: 0, inPeriod: true, override: 30 }],
  );
  expect(table.editable(key)).toBe(false);
  expect(table.edit(key, "")).toBe(false);
  for (const name of ["display", "effective", "override"]) expect(table.get(key, name)).toBe(30);
  expect(table.applied(key)).toBe(30);
  table.setField(key, "standard", 1);
  expect(table.editable(key)).toBe(true);
  expect(table.edit(key, 0)).toBe(true);
  table.setField(key, "inPeriod", false);
  expect(table.edit(key, 50)).toBe(false);
  expect(table.get(key, "override")).toBe(0);
});

test("不正な編集条件を行の有無によらず拒否する", () => {
  for (const editable of [
    [],
    [["flag", "standard"]],
    [["gt", "override", 0]],
    [["gt", "standard", 101]],
    [["gt", "standard", 0.1]],
    [["flag", "inPeriod"], ["bad"]],
    [["flag", "unknown"]],
    [["gt", "0", 0]],
  ]) {
    expect(() => bindArray({ ...ir, editable }, [])).toThrow();
  }
});

test("表示範囲と独立した差分は0・解除・取消を区別し、置換失敗では変わらない", () => {
  const a = record({ id: "a", rate: 80, weeks: {} }, weeks[0]),
    b = { ...a, member: "b", override: 50 };
  const table = bindArray(ir, [a, b]);
  const x = ["a", weeks[0]] as const,
    y = ["b", weeks[0]] as const;
  table.edit(x, 0);
  table.edit(y, "");
  const expected = [
    { key: x, before: null, after: 0 },
    { key: y, before: 50, after: null },
  ];
  table.setWindow([]);
  const copy = table.changes();
  expect(copy).toEqual(expected);
  Object.assign(copy[0], { after: 99 });
  Object.assign(copy[1].key, { 0: "bad" });
  expect(table.changes()).toEqual(expected);
  expect(table.changeAt(x)).toBe(0);
  expect(table.changeAt(y)).toBeNull();
  table.setWindow([b, { ...a, inPeriod: false }]);
  expect(table.edit(x, 25)).toBe(false);
  expect(table.get(y, "effective")).toBe(80);
  for (const bad of [b, { ...a, standard: 101 }, { ...a, override: 1 }]) {
    expect(() => table.setWindow([b, bad], ["b"])).toThrow();
    expect(table.changes()).toEqual(expected);
    expect(table.applied(y)).toBe(50);
  }
  table.setWindow([a], ["b"]);
  expect(table.get(x, "effective")).toBe(0);
  expect(table.changeAt(y)).toBeUndefined();
  table.edit(x, "");
  expect(table.changes()).toEqual([]);
});

test("範囲変更は古い試算・反映を無効化し、再試行成功時だけ非表示分も確定する", () => {
  const base = record({ id: "a", rate: 80, weeks: {} }, weeks[0]),
    key = ["a", weeks[0]] as const;
  const view = { label: "", group: null, when: null, line: 1 };
  const rt = createCompositionRuntime(
    {
      format: "composition-v1",
      name: "test",
      title: "test",
      states: ["edit", "done"],
      drafts: [],
      flows: [],
      arrays: [ir],
      views: [
        { ...view, id: "rate", binding: ["number", "assignments", "override", "display"] },
        { ...view, id: "save", binding: ["apply", "apply"] },
      ],
      actions: [{ name: "apply", from: "edit", to: "done", array: "assignments" }],
    },
    { assignments: [base] },
  );
  const name = "assignments";
  function start() {
    rt.resolvePreview(rt.requestPreview(name), true);
    const op = rt.send("save");
    assert(op && typeof op === "object" && "id" in op && op.id);
    return op.id;
  }
  expect(rt.send("rate", { key, value: 30 })).toBe(true);
  const preview = rt.requestPreview(name);
  rt.setArrayWindow(name, []);
  expect(rt.resolvePreview(preview, true)).toBe(false);
  const stale = start();
  rt.setArrayWindow(name, [base]);
  expect(rt.finishApply(stale, true)).toBe(false);
  expect(rt.available("save")).toBe(false);
  expect(rt.read("rate", key)).toBe(30);
  expect(rt.finishApply(start(), false)).toBe(true);
  expect(rt.changeAt(name, key)).toBe(30);
  rt.setArrayWindow(name, []);
  expect(rt.finishApply(start(), true)).toBe(true);
  expect(rt.changes(name)).toEqual([]);
  rt.setArrayWindow(name, [{ ...base, override: 30 }]);
  expect(rt.applied(name, key)).toBe(30);
});
