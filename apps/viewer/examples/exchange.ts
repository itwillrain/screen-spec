import { createElement as h, useSyncExternalStore } from "react";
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

export function Exchange({ store }: { store: ReturnType<typeof createExchange> }) {
  const view = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  return h(
    "section",
    { "aria-label": "CSV取り込み" },
    h("button", { type: "button", disabled: !view.readEvent, onClick: store.read }, "CSVを読み込む"),
    view.state === "failed" && h("p", { role: "alert" }, "読み込めませんでした"),
    h("output", null, view.count, "件"),
    view.showReplace &&
      h(
        "label",
        null,
        h("input", {
          type: "checkbox",
          checked: view.replace,
          onChange: () => store.setReplace(!view.replace),
        }),
        "既存の計画を入れ替える",
      ),
    h("button", { type: "button", disabled: !view.canApply, onClick: store.apply }, "計画に反映"),
  );
}
