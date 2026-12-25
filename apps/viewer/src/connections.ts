import type { ScreenView } from "./screen-view";

// Match only direct references. Expressions remain verbatim for review.
export function mappingRef(text: string, direction: "request" | "response") {
  const match =
    direction === "request"
      ? /^\{(fields|data|screen\.route|screen\.query)\.([^{}.\s]+)\}$/.exec(text)
      : /^(fields|data)\.([^{}.\s]+)$/.exec(text);
  if (!match) return;
  const [, prefix, key] = match;
  const kind =
    prefix === "fields" || prefix === "data" ? prefix : prefix.endsWith("query") ? "query" : "path";
  return { kind, key } as const;
}

export function relatedApis(screen: ScreenView, kind: string, key: string) {
  const matches = (text: string, direction: "request" | "response") => {
    const ref = mappingRef(text, direction);
    return ref?.kind === kind && ref.key === key;
  };
  return screen.apiBindings.flatMap((binding) => [
    ...(binding.requestMappings.some((m) => matches(m.expr, "request"))
      ? [{ name: binding.key, direction: "送信" }]
      : []),
    ...(binding.responseMappings.some((m) => matches(m.target, "response"))
      ? [{ name: binding.key, direction: "反映" }]
      : []),
  ]);
}

export function transitionEvent(screen: ScreenView, trigger?: string) {
  if (!trigger) return;
  return (
    screen.events.find((e) => e.key === trigger)?.key ??
    screen.events.find((e) => trigger === e.key + ".onSuccess" || trigger === e.key + ".onError")?.key
  );
}
