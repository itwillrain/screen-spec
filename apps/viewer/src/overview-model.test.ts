import { parseYaml } from "@screen-spec/core";
import { expect, it } from "vitest";
import { activation, diagnosticTarget, displayValueOf, expectationRows } from "./overview-model";
import { buildScreenView } from "./screen-view";

it("未指定、空欄、ゼロ、偽、nullを区別する", () => {
  expect([undefined, "", 0, false, null].map(displayValueOf)).toEqual([
    "未指定",
    "空欄",
    "0",
    "false",
    "null",
  ]);
  expect(activation("number", false)).toBe("編集不可");
  expect(activation("button", false)).toBe("無効");
  expect(activation("text", undefined)).toBe("未指定");
});

it("分岐ごとの期待値に応答条件を残す", () => {
  const expects = { fields: [{ field: "count", value: 0 }] };
  const rows = expectationRows([
    {
      key: "save",
      context: [],
      branches: [
        {
          id: "create",
          otherwise: true,
          onSuccess: { expects },
          onError: { cases: [{ status: 409, code: "duplicate", expects }] },
        },
      ],
    },
  ]);
  expect(rows.map((r) => r.path)).toEqual(["save / create / 成功", "save / create / 失敗 / 409 / duplicate"]);
});

it("実際の警告から項目を特定し、存在しない対象は原文へ戻す", async () => {
  const screen = await buildScreenView("https://example.test/review.view.json", async () =>
    JSON.stringify(
      parseYaml(`specVersion: "0.1"
screen:
  id: review
  name: Review
  fields:
    role:
      label: Role
      type: text
      visibleWhen: fields.missing == true
  states:
    ready: { initial: true }
  events:
    save: { trigger: click, from: ready, to: ready }
`),
    ),
  );
  const targets = screen.diagnostics.map((d) => diagnosticTarget(screen, d.path));
  expect(targets).toContainEqual({ kind: "field", key: "role" });
  expect(diagnosticTarget(screen, "/screen/events/save/to")).toEqual({ kind: "event", key: "save" });
  expect(diagnosticTarget(screen, "/fields/roleId")).toEqual({ kind: "source" });
});
