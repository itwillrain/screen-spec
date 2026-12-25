import { readFileSync } from "node:fs";
import { expect, it, describe } from "vitest";
import { compile, readModel } from "./notation.js";

function source(format: "yaml" | "ts" | "screen") {
  return readFileSync(new URL("./cases." + format, import.meta.url), "utf8");
}
const input = { kind: "input", fields: {} } as const;
const outcome = { kind: "outcome", fields: { count: 1 } } as const;
const ready = { state: "preview", fields: { count: 1, candidate: "old" } };
for (const format of ["yaml", "ts", "screen"] as const) {
  describe(format, () => {
    const file = source(format);
    const model = readModel(format, file);
    const step = compile(model);
    it("3形式から同じ規則を得る", () => expect(model).toStrictEqual(readModel("yaml", source("yaml"))));
    it("再読込時に消去し失敗後に反映できない", () => {
      const start = step("csv", "readAgain", ready, input);
      expect(start).toMatchObject({
        kind: "transition",
        next: { state: "reading", fields: { count: 0, candidate: null } },
        requests: [{ name: "parseCsv", arguments: {} }],
      });
      if (start.kind !== "transition") throw Error(start.kind);
      const failed = step("csv", "fail", start.next, { kind: "outcome", fields: {} });
      if (failed.kind !== "transition") throw Error(failed.kind);
      expect(failed.next).toEqual({ state: "failed", fields: { count: 0, candidate: null } });
      expect(step("csv", "apply", failed.next, input)).toEqual({ kind: "denied", reason: "state" });
    });
    it.each([
      [0, "denied"],
      [1, "transition"],
    ] as const)("読込成功 %i 件", (count, kind) => {
      const success = step(
        "csv",
        "success",
        { state: "reading", fields: {} },
        { ...outcome, fields: { count } },
      );
      if (success.kind !== "transition") throw Error(success.kind);
      expect(success.next.state).toBe("preview");
      expect(step("csv", "apply", success.next, input).kind).toBe(kind);
    });
    it("観測不足と契約違反を区別する", () => {
      expect(step("csv", "apply", { state: "preview", fields: {} }, input).kind).toBe("inconclusive");
      expect(
        step("csv", "success", { state: "reading", fields: {} }, { kind: "outcome", fields: {} }).kind,
      ).toBe("invalid-value");
    });
    it("表示値0でも期間と試算の判定は独立する", () => {
      const row = { state: "editing", fields: { rate: 0, inPeriod: false, previewReady: true } };
      expect(step("weekly", "editCell", row, input).kind).toBe("denied");
      expect(step("weekly", "applyPlan", row, input).kind).toBe("transition");
      expect(step("weekly", "editCell", { ...row, fields: { rate: 0, inPeriod: true } }, input).kind).toBe(
        "transition",
      );
    });
    it("保存は一度だけ要求し、入力エラーなら再編集する", () => {
      const submit = step("user", "submit", { state: "editing", fields: {} }, input);
      expect(submit).toMatchObject({ kind: "transition", requests: [{ name: "updateUser", arguments: {} }] });
      if (submit.kind !== "transition") throw Error(submit.kind);
      expect(step("user", "submit", submit.next, input)).toEqual({ kind: "denied", reason: "state" });
      expect(step("user", "validationError", submit.next, { kind: "outcome", fields: {} })).toMatchObject({
        kind: "transition",
        next: { state: "editing" },
      });
    });
    it("遷移先の誤記を操作まで特定する", () => {
      expect(() => readModel(format, file.replace(/(apply\b.*?)applied/, "$1applid"))).toThrow(
        /csv\.apply.*applid/,
      );
    });
    it("反映条件の削除だけで0件の反例が生じる", () => {
      const zero = { state: "preview", fields: { count: 0 } };
      const changed = structuredClone(model);
      const rule = changed.find((s) => s.id === "csv")?.events.find((e) => e.id === "apply");
      if (!rule) throw Error("csv.apply");
      delete rule.when;
      expect(step("csv", "apply", zero, input).kind).toBe("denied");
      expect(compile(changed)("csv", "apply", zero, input).kind).toBe("transition");
    });
    it("候補消去を省くと拒否だけでは旧候補の残存を検出できない", () => {
      const changed = structuredClone(model);
      const rule = changed.find((s) => s.id === "csv")?.events.find((e) => e.id === "readAgain");
      if (!rule) throw Error("csv.readAgain");
      delete rule.set;
      const broken = compile(changed);
      const start = broken("csv", "readAgain", ready, input);
      if (start.kind !== "transition") throw Error(start.kind);
      const failed = broken("csv", "fail", start.next, { kind: "outcome", fields: {} });
      if (failed.kind !== "transition") throw Error(failed.kind);
      expect(failed.next.fields).toEqual({ candidate: "old", count: 1 });
      expect(broken("csv", "apply", failed.next, input).kind).toBe("denied");
    });
    it("要求名の1箇所の変更が実行結果に届く", () => {
      expect(file.split("updateUser")).toHaveLength(2);
      const changed = compile(readModel(format, file.replace("updateUser", "saveUser")));
      expect(changed("user", "submit", { state: "editing", fields: {} }, input)).toMatchObject({
        requests: [{ name: "saveUser", arguments: {} }],
      });
    });
  });
}
it("TypeScript の任意呼び出しは評価しない", () => {
  expect(() => readModel("ts", "export default dangerous()")).toThrow(/literal/);
});
