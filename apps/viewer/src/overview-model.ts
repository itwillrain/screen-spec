import type { EventView, ExpectationView, ScreenView } from "./screen-view";

export const INPUT_FIELD_TYPES = new Set([
  "text",
  "textarea",
  "email",
  "number",
  "date",
  "select",
  "checkbox",
  "radio",
]);

export function displayValueOf(value: unknown): string {
  if (value === undefined) return "未指定";
  if (value === "") return "空欄";
  return typeof value === "string" ? value : JSON.stringify(value);
}

export function expectationRows(events: EventView[]) {
  const rows: { event: string; path: string; expected: ExpectationView["fields"][number] }[] = [];
  for (const event of events) {
    const add = (path: string, expects?: ExpectationView) => {
      for (const expected of expects?.fields ?? []) rows.push({ event: event.key, path, expected });
    };
    const collect = (path: string, outcome: EventView | EventView["branches"][number]) => {
      add(path, outcome.expects);
      add(path + " / 成功", outcome.onSuccess?.expects);
      add(path + " / 失敗", outcome.onError?.expects);
      for (const error of outcome.onError?.cases ?? [])
        add(
          [path, "失敗", error.status, error.code].filter((x) => x !== undefined).join(" / "),
          error.expects,
        );
    };
    collect(event.key, event);
    for (const branch of event.branches) collect(event.key + " / " + branch.id, branch);
  }
  return rows;
}

export function activation(type: string | undefined, enabled: boolean | undefined) {
  if (enabled === undefined) return "未指定";
  if (type && INPUT_FIELD_TYPES.has(type)) return enabled ? "編集可" : "編集不可";
  return enabled ? "有効" : "無効";
}

export function diagnosticTarget(screen: ScreenView, path: string) {
  const match = path.match(/^\/(?:screen\/)?(fields|events|apiBindings)\/([^/]+)/);
  // 式の解析診断は /screen/{id} の短縮形。同名の定義があれば原文で確認する。
  const short = path.match(/^\/screen\/([^/]+)$/);
  if (match || short) {
    const group = match?.[1];
    const raw = match?.[2] ?? short?.[1] ?? "";
    const key = raw.replaceAll("~1", "/").replaceAll("~0", "~");
    const field = (!group || group === "fields") && screen.fields.some((f) => f.key === key);
    const event = (!group || group === "events") && screen.events.some((e) => e.key === key);
    const api = (!group || group === "apiBindings") && screen.apiBindings.some((a) => a.key === key);
    if ([field, event, api].filter(Boolean).length === 1) {
      if (field) return { kind: "field", key } as const;
      if (event && screen.stateMachine) return { kind: "event", key } as const;
      if (api) return { kind: "api", key } as const;
    }
  }
  return { kind: "source" } as const;
}
