import { useSyncExternalStore } from "react";

interface Store<View> {
  snapshot(): View;
  subscribe(listener: () => void): () => void;
}

/** 設定はモジュール単位で固定し、画面ごとのストアは呼び出し時に渡す。 */
export function screenHooks<S extends Store<object>>() {
  type View = ReturnType<S["snapshot"]>;
  type Setters<Keys extends keyof View> = { [K in Keys]: (store: S, value: View[K]) => void };
  type Action = { allowed: (view: View) => boolean; run: (store: S) => void | Promise<void> };
  return function bind<Keys extends keyof View, E extends Record<string, Action>>(
    fields: Setters<Keys>,
    events: E,
  ) {
    function useSelect<T>(store: S, select: (view: View) => T) {
      const read = () => select(store.snapshot() as View);
      return useSyncExternalStore(store.subscribe, read, read);
    }
    function useValue<K extends keyof View>(store: S, key: K) {
      return useSelect(store, (view) => view[key]);
    }
    function useField<K extends Keys>(store: S, key: K) {
      return { value: useValue(store, key), set: (value: View[K]) => fields[key](store, value) };
    }
    function useEvent<K extends keyof E & string>(store: S, key: K) {
      const action = events[key];
      const allowed = useSelect(store, action.allowed);
      return {
        allowed,
        run: () => {
          if (action.allowed(store.snapshot() as View)) return action.run(store);
        },
      };
    }
    return { useValue, useField, useEvent };
  };
}
