import { useLayoutEffect, useState } from "react";
import type { ScreenView } from "./screen-view";

// loadAllScreens rebuilds immutable views even for changes in referenced documents.
// Never reuse a result just because the screen ID or top-level source text matches.
export function reviewMemory<T>() {
  const entries = new Map<string, { revision: ScreenView; value: T }>();
  const key = (screen: ScreenView, event: string) => JSON.stringify([screen.sourceUri, screen.id, event]);
  return {
    read(screen: ScreenView, event: string) {
      const saved = entries.get(key(screen, event));
      return saved?.revision === screen ? saved.value : undefined;
    },
    write(screen: ScreenView, event: string, value: T) {
      const id = key(screen, event);
      entries.delete(id);
      entries.set(id, { revision: screen, value });
      if (entries.size > 12) entries.delete(entries.keys().next().value!);
    },
  };
}

export function useReview<T>(
  memory: ReturnType<typeof reviewMemory<T>>,
  screen: ScreenView,
  event: string,
  initial: () => NoInfer<T>,
) {
  const load = () => ({ screen, event, value: memory.read(screen, event) ?? initial() });
  const [draft, setDraft] = useState(load);
  if (draft.screen !== screen || draft.event !== event) setDraft(load());
  useLayoutEffect(() => memory.write(draft.screen, draft.event, draft.value), [memory, draft]);
  function update(patch: Partial<T>) {
    setDraft((previous) => ({ ...previous, value: { ...previous.value, ...patch } }));
  }
  return [draft.value, update] as const;
}
