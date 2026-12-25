import { buildComponentUsageGraph, compareSpecifications } from "@screen-spec/core";

const shared = ["user", "team"];
const screens = [...shared, "other"];
export const reference = "buttons.yaml#/components/fields/save";
export const original = { type: "button", label: "保存", enabledWhen: 'fields.role != "guest"' };
export const variants = {
  condition: { title: "保存条件の変更", key: "enabledWhen", version: "save-v2" },
  label: { title: "表示名のみ", key: "label", version: "save-v1-label" },
  missing: { title: "保存条件の変更（入力例なし）", key: "enabledWhen", version: "save-v2" },
} as const;
export type Variant = keyof typeof variants;
export function revised(key: "label" | "enabledWhen") {
  return { ...original, [key]: key === "label" ? "登録" : 'fields.role == "admin"' };
}

function revision(button: typeof original) {
  const graph = buildComponentUsageGraph([
    { uri: "file:///buttons.yaml", document: { components: { fields: { save: button } } } },
    ...shared.map((id) => ({
      uri: "file:///" + id + ".yaml",
      document: { screen: { id, fields: { submit: { $ref: reference } } } },
    })),
  ]);
  return {
    graph,
    screens: Object.fromEntries(
      screens.map((id) => [
        id,
        {
          fields: { submit: shared.includes(id) ? button : { type: "button" } },
          events: { save: { from: "editing", target: "submit", trigger: "click", to: "saved" } },
        },
      ]),
    ),
  };
}

export function compareExample(variant: Variant) {
  const before = revision(original);
  const after = revision(revised(variants[variant].key));
  const cases =
    variant === "missing"
      ? []
      : screens.map((screen) => ({
          screen,
          event: "save",
          id: screen + "-save",
          input: { state: "editing", fields: { role: "viewer" } },
        }));
  const uses = new Set([...before.graph.impacts, ...after.graph.impacts].map((u) => u.screenId));
  return {
    changes: compareSpecifications(before, after, cases),
    excluded: screens.filter((id) => !uses.has(id)),
  };
}
