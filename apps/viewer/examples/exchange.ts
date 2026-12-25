import { createElement as h } from "react";
import { screenHooks } from "./screen-hooks.js";
import {
  createScreen,
  type Input,
  type State,
} from "../../../packages/core/test/fixtures/exchange.generated.js";

const screen = createScreen();
const reads = ["readFirst", "readAgain", "retryRead"] as const;
type Tasks = readonly string[];
interface Ports {
  read(): Promise<Tasks>;
  apply(mode: "append" | "replace", tasks: Tasks): void;
}

// 画面インスタンスごとに作る。共有するのは準備済みの評価器だけ。
export function createExchange(ports: Ports) {
  const listeners = new Set<() => void>();
  let tasks: Tasks = [];
  let replace = false;
  let state: State = "idle";
  const input = (): Input => ({ state, fields: { candidateTaskCount: tasks.length, replace } });
  function observe() {
    const current = input();
    const readEvent = reads.find((id) => screen.available(id, current).kind === "allowed");
    const visible = screen.visibleWhen("replace", current);
    const showReplace = visible.kind === "known" && visible.value;
    return {
      state,
      showReplace,
      count: tasks.length,
      replace,
      readEvent,
      canApply: screen.available("apply", current).kind === "allowed",
    };
  }
  let view = observe();
  function publish() {
    view = observe();
    listeners.forEach((listener) => listener());
  }
  return {
    snapshot: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setReplace(value: boolean) {
      if (replace === value) return;
      replace = value;
      publish();
    },
    async read() {
      if (!view.readEvent) return;
      const start = screen.evaluate(view.readEvent, input());
      if (start.kind !== "selected") return;
      tasks = [];
      state = start.to as State;
      publish();
      let candidate: Tasks | undefined;
      try {
        candidate = await ports.read();
      } catch {
        // 解析エラーは外部結果として扱い、前回の候補を復元しない。
      }
      const result = screen.evaluate(candidate ? "readSucceeded" : "readFailed", input());
      if (result.kind !== "selected") return;
      tasks = candidate ?? [];
      state = result.to as State;
      publish();
    },
    apply() {
      const result = screen.evaluate("apply", input());
      if (result.kind !== "selected" || (result.branch !== "append" && result.branch !== "replace")) return;
      state = result.to as State;
      publish();
      ports.apply(result.branch, tasks);
    },
  };
}

type Props = { store: ReturnType<typeof createExchange> };

export const { useValue, useField, useEvent } = screenHooks<Props["store"]>()(
  { replace: (store, value) => store.setReplace(value) },
  {
    read: { allowed: (view) => view.readEvent !== undefined, run: (store) => store.read() },
    apply: { allowed: (view) => view.canApply, run: (store) => store.apply() },
  },
);

function Read({ store }: Props) {
  const read = useEvent(store, "read");
  const state = useValue(store, "state");
  return h(
    "div",
    null,
    h("button", { type: "button", disabled: !read.allowed, onClick: read.run }, "CSVを読み込む"),
    state === "failed" && h("p", { role: "alert" }, "読み込めませんでした"),
  );
}
function Count({ store }: Props) {
  return h("output", null, useValue(store, "count"), "件");
}
function Replace({ store }: Props) {
  const replace = useField(store, "replace");
  const visible = useValue(store, "showReplace");
  return visible
    ? h(
        "label",
        null,
        h("input", { type: "checkbox", checked: replace.value, onChange: () => replace.set(!replace.value) }),
        "既存の計画を入れ替える",
      )
    : null;
}
export function Exchange({ store }: Props) {
  const apply = useEvent(store, "apply");
  return h(
    "form",
    {
      "aria-label": "CSV取り込み",
      onSubmit: (event: { preventDefault(): void }) => {
        event.preventDefault();
        void apply.run();
      },
    },
    h(Read, { store }),
    h(Count, { store }),
    h(Replace, { store }),
    h("button", { type: "submit", disabled: !apply.allowed }, "計画に反映"),
  );
}
