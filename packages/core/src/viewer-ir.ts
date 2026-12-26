import type { CompositionIr } from "./composition-runtime.js";
import type { ScreenIr } from "./ir-runtime.js";

export type ViewerItem = {
  id: string;
  kind: "button" | "label" | "checkbox" | "number" | "text" | "money" | "modal" | "group" | "repeat";
  label: string | null;
  group: string | null;
  line: number | null;
  keys: string[];
  rows: string | null;
  binding: CompositionIr["views"][number]["binding"] | null;
};
export interface ViewerIr {
  format: "viewer-v1";
  program: CompositionIr;
  items: ViewerItem[];
}

// Adapt trusted compiler output once. IDs are the runtime addresses, including
// ordinary parent paths. Row values belong to the session, never to this index.
export function toViewerIr(ir: ScreenIr | CompositionIr): ViewerIr {
  let program: CompositionIr;
  if ("format" in ir) {
    if (ir.format !== "composition-v1") throw new Error("Unsupported composition");
    program = ir;
  } else {
    program = {
      format: "composition-v1",
      screen: ir,
      name: ir.name,
      title: ir.title,
      states: ir.states,
      drafts: [],
      flows: [],
      arrays: [],
      actions: [],
      views: [],
    };
  }
  const items: ViewerItem[] = [];
  const ids = new Set<string>();
  function add(item: ViewerItem) {
    if (ids.has(item.id)) throw new Error("Ambiguous viewer ID");
    ids.add(item.id);
    items.push(item);
  }
  function walk(views: ScreenIr["views"], group: string | null, keys: string[], parentRows: string | null) {
    for (const view of views) {
      const id = group ? group + "." + view.id : view.id;
      const rows = view.kind === "repeat" ? (view.bind?.[0] ?? null) : parentRows;
      const row = view.kind === "repeat" ? view.keys.map((path) => path.at(-1)!) : keys;
      if (
        !["button", "label", "checkbox", "number", "text", "money", "modal", "group", "repeat"].includes(
          view.kind,
        )
      )
        throw new Error("Unsupported view");
      add({
        id,
        kind: view.kind as ViewerItem["kind"],
        label: view.label,
        group,
        line: view.line ?? null,
        keys: row,
        rows,
        binding: null,
      });
      walk(view.children, id, row, rows);
    }
  }
  if (program.screen) {
    if (program.screen.version !== 1 || program.screen.name !== program.name)
      throw new Error("Inconsistent screen");
    walk(program.screen.views, null, [], null);
  }
  const arrays = new Map(program.arrays.map((a) => [a.array, a]));
  if (
    program.arrays.some((a) => a.format !== "array-v1") ||
    program.flows.some(([, flow]) => flow.format !== "flow-v1")
  )
    throw new Error("Unsupported component");
  for (const { id, label, line, group, binding } of program.views) {
    const [tag, name] = binding;
    const kind = tag === "input" || tag === "apply" ? "button" : tag;
    if (!["button", "label", "checkbox", "number"].includes(kind)) throw new Error("Unsupported binding");
    const keys = tag === "number" ? arrays.get(name)?.keys : [];
    if (!keys) throw new Error("Missing array");
    add({ id, kind, label, line, group, binding, keys, rows: tag === "number" ? name : null });
  }
  // Preserve original order on ties and keep older unlocated entries last.
  items.sort((a, b) => (a.line ?? Infinity) - (b.line ?? Infinity));
  return { format: "viewer-v1", program, items };
}
