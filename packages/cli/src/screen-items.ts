import type { TestItem } from "@screen-spec/core";
import type { CompositionIr, FlowIr, ScreenIr } from "@screen-spec/core/runtime";

type ArrayIr = CompositionIr["arrays"][number];
type Outcome = ScreenIr["actions"][number]["start"];
function expression(x: ScreenIr["actions"][number]["guard"]): string {
  if (!Array.isArray(x)) return JSON.stringify(x);
  switch (x[0]) {
    case "null":
      return "null";
    case "get":
      return x[1].join(".");
    case "not":
      return "!(" + expression(x[1]) + ")";
    case "or":
    case "and":
      return "(" + x[1].map(expression).join(x[0] === "and" ? " && " : " || ") + ")";
    case "in":
      return expression(x[1]) + " in " + expression(x[2]) + ".." + expression(x[3]);
    case "all":
    case "any":
      return expression(x[1]) + "." + x[0] + "(" + x[2] + " => " + expression(x[3]) + ")";
    default:
      return "(" + expression(x[1]) + " " + x[0] + " " + expression(x[2]) + ")";
  }
}
function describe(out: Outcome) {
  const effects = out.effects.map((effect) => {
    switch (effect[0]) {
      case "run":
        return "実行 " + effect[1].name;
      case "show":
        return "表示 " + JSON.stringify(effect[1]);
      case "set":
        return "更新 " + effect[1].join(".") + " = " + expression(effect[2]);
    }
  });
  return [out.to ? "遷移先 " + out.to : "直接の状態遷移なし", ...effects].join("、");
}

// Project explicit branches only. These rows describe the specification, not reachability.
export function screenItems(ir: ScreenIr | FlowIr | ArrayIr | CompositionIr): TestItem[] {
  const items: TestItem[] = [];
  function add(
    target: string,
    branch: string,
    title: string,
    expected: string,
    category: TestItem["category"] = "transition",
  ) {
    items.push({ id: "dsl." + target + "." + branch, category, target, title, expected });
  }
  if ("format" in ir) {
    if (ir.format === "composition-v1") {
      if (ir.screen?.actions.length) items.push(...screenItems(ir.screen));
      for (const [name, flow] of ir.flows) {
        for (const item of screenItems(flow)) {
          items.push({
            ...item,
            id: "dsl." + name + "." + item.id.slice(4),
            target: name + "." + item.target,
          });
        }
      }
      for (const array of ir.arrays) items.push(...screenItems(array));
      for (const action of ir.actions) {
        add(action.name, "preview", action.array + " の試算が未完了または古い", "反映不可", "enablement");
        add(
          action.name,
          "success",
          action.from + " で試算後に反映成功",
          action.array + " を確定し " + action.to + " へ遷移",
        );
        add(action.name, "failure", action.from + " で試算後に反映失敗", "下書きと状態を維持");
      }
    } else if (ir.format === "flow-v1") {
      for (const rule of ir.rules) {
        const from = "状態 " + rule.from.join(" / ") + " で " + rule.kind + " " + rule.name;
        const request = rule.request ? "、要求 " + rule.request.name + " (" + rule.request.policy + ")" : "";
        const condition = rule.positive ? "、" + rule.positive + " > 0" : "";
        const writes = rule.writes.map(([key, op, value]) =>
          op === "copy" ? "受信 " + key : "設定 " + key + " = " + JSON.stringify(value),
        );
        add(
          rule.name,
          "accepted",
          from + condition + "（必要な入力・要求IDあり）",
          ["遷移先 " + rule.to + request, ...writes].join("、"),
        );
        if (rule.positive)
          add(
            rule.name,
            "denied",
            from + "、" + rule.positive + " = 0",
            "拒否、状態維持、要求なし",
            "enablement",
          );
      }
    } else if (ir.format === "array-v1") {
      for (const [name, op, a, b, c] of ir.rules) {
        const target = ir.array + "." + name;
        const row = (branch: string, title: string, value: string) =>
          add(target, branch, title, "参照値 " + value, "validation");
        switch (op) {
          case "alias":
            row("alias", "値の参照", a);
            break;
          case "fallback":
            row("missing", a + " が未指定", b);
            row("zero", a + " が明示的に0", "0");
            row("present", a + " が正数", a);
            break;
          case "select":
            row("true", a + " が true", b);
            row("false", a + " が false", c);
            break;
          default:
            throw new Error("Unsupported array rule");
        }
      }
      add(ir.array, "editable", ir.editable + " が true", "有効な値で編集可能", "enablement");
      add(ir.array, "locked", ir.editable + " が false", "編集不可", "enablement");
    } else throw new Error("Unsupported IR format");
  } else if (ir.version === 1) {
    for (const action of ir.actions) {
      const { name, call, guard } = action;
      const from = "状態 " + action.from.join(" / ");
      const when = guard === null ? "" : "、条件成立 " + expression(guard);
      if (guard !== null)
        add(name, "denied", from + "、条件不成立 " + expression(guard), "操作拒否、要求なし", "enablement");
      const start = [describe(action.start)];
      if (call) {
        start.push("要求 " + call.api + " (" + call.mode + ")");
        if (call.pending) start.push("待機状態 " + call.pending);
      }
      add(name, "start", from + when, start.join("、"));
      if (!call) continue;
      const branch = (suffix: string, label: string, out: Outcome) =>
        add(name, suffix, "要求 " + call.api + " の" + label, describe(out));
      const scope = call.key ? "同じ " + call.key.join(".") + " の" : "同じ操作の";
      add(
        name,
        "concurrency",
        scope + "要求が処理中で他の開始条件が成立",
        call.mode === "reject" ? "重複要求を拒否" : "前の要求への遅延応答を拒否",
        "enablement",
      );
      branch("success", "成功", call.success);
      for (const [code, out] of call.errors) branch("error." + code, "失敗 " + code, out);
      branch("failure", "その他の失敗", call.failure);
      if (call.unknown) branch("unknown", "成否不明", call.unknown);
    }
  } else throw new Error("Unsupported screen IR");
  if (!items.length) throw new Error("No supported test items in this screen");
  return items;
}
