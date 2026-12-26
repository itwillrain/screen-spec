import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { toViewerIr } from "@screen-spec/core/runtime";
import { compileRole } from "../../../examples/pages/permissions/compile.mjs";
import { roleIds } from "../../../examples/pages/permissions/project.mjs";

// One compilation supplies both the executable review and the detailed reference tabs.
export function publishRoles(out, items) {
  const manifest = resolve(out, "../manifest.json");
  const files = JSON.parse(readFileSync(manifest, "utf8"));
  const folder = "pages/permissions/";
  mkdirSync(resolve(out, "..", folder), { recursive: true });
  for (const id of roleIds) {
    const { example, document } = compileRole(id);
    const file = folder + id + ".view.json";
    if (files.includes(folder + id + ".screen.yaml") || files.includes(file))
      throw Error("Duplicate screen: " + id);
    const transitions = Object.entries(document.screen.transitions).map(([key, t]) => ({ key, ...t }));
    const fields = toViewerIr(example.ir).items.map((view) => view.id);
    items.push({ id, title: example.title, kind: example.kind, fields, transitions });
    writeFileSync(resolve(out, id + ".json"), JSON.stringify(example));
    writeFileSync(resolve(out, "..", file), JSON.stringify(document));
    files.push(file);
  }
  writeFileSync(manifest, JSON.stringify(files.sort(), null, 2));
}
