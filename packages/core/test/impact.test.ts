import { expect, it } from "vitest";
import { buildComponentUsageGraph } from "../src/component-usage.js";
import { compareSpecifications } from "../src/impact.js";

const input = { state: "editing", fields: { role: "viewer" } };
const cases = ["user", "team", "other"].map((screen) => ({
  screen,
  event: "save",
  id: screen + "-save",
  input,
}));
function revision(label = "保存", enabledWhen = 'fields.role != "guest"', to = "saved", type = "button") {
  const button = { type, label, enabledWhen };
  const screens = Object.fromEntries(
    ["user", "team", "other"].map((id) => [
      id,
      {
        fields: { submit: id === "other" ? { type: "button" } : button },
        events: {
          save: { from: "editing", target: "submit", trigger: "click", to: id === "user" ? to : "saved" },
        },
      },
    ]),
  );
  const graph = buildComponentUsageGraph([
    { uri: "file:///buttons.yaml", document: { components: { fields: { save: button } } } },
    ...["user", "team"].map((id) => ({
      uri: "file:///" + id + ".yaml",
      document: { screen: { id, fields: { submit: { $ref: "buttons.yaml#/components/fields/save" } } } },
    })),
  ]);
  return { screens, graph };
}
it("表示名だけなら共有する2画面に限定し、操作の破壊とは区別する", () => {
  const result = compareSpecifications(revision(), revision("登録"), cases);
  expect(result.map((r) => [r.screen, r.severity])).toEqual([
    ["team", "display"],
    ["user", "display"],
  ]);
  expect(result[0].components).toEqual(["file:///buttons.yaml#/components/fields/save"]);
  expect(result[0].tests.map((t) => t.id)).toEqual(["team-save"]);
});
it("操作制限の変更を同一入力で再生し、変化が出ない例では判断を保留する", () => {
  const changed = revision("保存", 'fields.role == "admin"');
  const result = compareSpecifications(revision(), changed, cases);
  expect(result[0]).toMatchObject({
    severity: "breaking",
    event: "save",
    tests: [
      {
        id: "team-save",
        before: { input, result: { kind: "selected", to: "saved" } },
        after: { input, result: { kind: "denied" } },
      },
    ],
  });
  expect(compareSpecifications(revision(), changed, [])[0].severity).toBe("review");
});
it("遷移先と値契約を分類し、無変更なら空を返す", () => {
  expect(compareSpecifications(revision(), revision(), cases)).toEqual([]);
  const changed = revision(undefined, undefined, "confirm");
  expect(compareSpecifications(revision(), changed, cases)).toMatchObject([
    { screen: "user", severity: "breaking", kind: "transition" },
  ]);
  expect(
    compareSpecifications(revision(), revision(undefined, undefined, undefined, "checkbox"), [])[0],
  ).toMatchObject({ kind: "value", severity: "breaking" });
});

it("対象を省略した操作でも条件の参照を追い、文字列中の同名項目を除外する", () => {
  function spec(required: boolean) {
    return {
      screens: {
        user: {
          fields: {
            role: { type: "text", required },
            submit: { type: "button", eventId: "save", enabledWhen: 'fields.role != "guest"' },
            other: { type: "button", eventId: "other", enabledWhen: 'fields.name != "fields.role"' },
          },
          events: { save: { from: "editing", to: "saved" }, other: { from: "editing", to: "cancelled" } },
        },
      },
    };
  }
  const results = compareSpecifications(spec(false), spec(true), cases);
  expect(results.map((r) => [r.field, r.event, r.severity])).toEqual([["role", "save", "breaking"]]);
});

it("削除された操作と外部判定待ちを区別する", () => {
  const after = revision();
  const inputCases = cases.map((c) => ({
    ...c,
    input: { ...input, externalAvailability: "unknown" as const },
  }));
  expect(
    compareSpecifications(revision(), revision("保存", 'fields.role == "admin"'), inputCases)[0].severity,
  ).toBe("review");
  const without = { ...after.screens, user: { ...after.screens.user, events: {} } };
  expect(compareSpecifications(revision(), { ...after, screens: without }, cases)[0]).toMatchObject({
    severity: "breaking",
    screen: "user",
    event: "save",
  });
});
