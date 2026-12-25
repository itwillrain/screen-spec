import { parseCondition, verifyOperationUnavailable, type EvaluationScreen } from "@screen-spec/core";
import type { EventView, ScreenView } from "./screen-view";

export function references(screen: ScreenView, event: EventView) {
  const targets = screen.fields.filter((f) => f.eventId === event.key || f.key === event.target);
  const keys = new Set(targets.map((f) => f.key));
  for (const expression of [
    ...targets.flatMap((f) => [f.visibleWhen, f.enabledWhen]),
    ...event.branches.map((b) => b.when),
  ]) {
    if (!expression) continue;
    for (const ref of parseCondition(expression).refs) if (ref.root === "fields") keys.add(ref.path[0]);
  }
  return screen.fields.filter((f) => keys.has(f.key));
}

export function verify(screen: ScreenView, event: string, text: string) {
  if (!screen.valid) throw Error("画面仕様のエラーを修正してください。");
  const domain: unknown = JSON.parse(text);
  return verifyOperationUnavailable(screen.resolvedScreen as EvaluationScreen, event, domain);
}
