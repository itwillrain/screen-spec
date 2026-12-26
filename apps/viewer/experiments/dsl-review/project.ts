import { useCallback, useEffect, useState } from "react";

export type Project<T> = { items: { id: string; title: string }[]; screens?: Record<string, T> };

export async function load<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(path);
  return response.json();
}

// One cache per mounted project. Unselected responses cannot replace the active screen.
export function useScreen<T extends { id: string }>(project: Project<T>, folder: string, id?: string) {
  const [cache, setCache] = useState(() => new Map(Object.entries(project.screens ?? {})));
  const [failed, setFailed] = useState<string>();
  const screen = id ? cache.get(id) : undefined;
  useEffect(() => {
    if (!id || screen || failed === id) return;
    const controller = new AbortController();
    async function read(id: string) {
      const response = await fetch(folder + encodeURIComponent(id) + ".json", { signal: controller.signal });
      if (!response.ok) throw new Error("Screen unavailable");
      const value: T = await response.json();
      if (value.id !== id) throw new Error("Wrong screen");
      if (!controller.signal.aborted) setCache((previous) => new Map(previous).set(id, value));
    }
    void read(id).catch(() => {
      if (!controller.signal.aborted) setFailed(id);
    });
    return () => controller.abort();
  }, [screen, id, folder, failed]);
  const replace = useCallback(
    (value: T) => setCache((previous) => new Map(previous).set(value.id, value)),
    [],
  );
  return { screen, replace, failed: failed === id, retry: () => setFailed(undefined) };
}
