import type { EvaluationScreen } from "../../src/evaluate.js";
import type { Model } from "./notation.js";

export const formats = ["screen", "yaml", "ts"] as const;
export function fixture(
  format: (typeof formats)[number],
  index: number,
  count: number,
  edit: "before" | "after" | "error",
) {
  const id = "s" + index;
  const events = Array.from({ length: count }, (_, i) => ({
    kind: "input",
    id: "e" + i,
    from: "editing",
    to: i === count - 1 && edit === "error" ? "typo" : "applied",
    when: "f" + i + (i === count - 1 && edit === "after" ? " == 0" : " != 0"),
  }));
  if (format === "screen")
    return [
      "screen " + id + " editing applied",
      ...events.map((e) => "input " + e.id + " editing -> " + e.to + " when " + e.when),
    ].join("\n");
  if (format === "yaml")
    return [
      "- id: " + id,
      "  states: [editing, applied]",
      "  events:",
      ...events.map(
        (e) =>
          "    - { kind: input, id: " + e.id + ", from: editing, to: " + e.to + ', when: "' + e.when + '" }',
      ),
    ].join("\n");
  return (
    "export default " +
    JSON.stringify([{ id, states: ["editing", "applied"], events }]).replace(/"([a-z]+)":/g, "$1:") +
    ' satisfies import("./notation.js").Model;'
  );
}

// この合成例だけで使う対応。操作 eN の対象は項目 fN。
export function project(screen: Model[number]): EvaluationScreen {
  const fields: Record<string, NonNullable<EvaluationScreen["fields"]>[string]> = {};
  const events: Record<string, NonNullable<EvaluationScreen["events"]>[string]> = {};
  for (const [i, event] of screen.events.entries()) {
    const key = "f" + i;
    fields[key] = { type: "button", eventId: event.id, enabledWhen: "fields." + event.when };
    events[event.id] = { trigger: "click", target: key, from: event.from, to: event.to };
  }
  return { states: Object.fromEntries(screen.states.map((s) => [s, {}])), fields, events };
}
