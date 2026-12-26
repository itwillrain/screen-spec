import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { toViewerIr } from "@screen-spec/core/runtime";
import { compileAdmin, sources } from "../../../examples/pages/compile.mjs";

// One compilation supplies both the executable review and the detailed reference tabs.
export function publishAdmin(out, items) {
  const manifest = resolve(out, "../manifest.json");
  const files = JSON.parse(readFileSync(manifest, "utf8"));
  mkdirSync(out, { recursive: true });
  for (const { id, base } of sources) {
    const path = "pages/" + base;
    mkdirSync(dirname(resolve(out, "..", path)), { recursive: true });
    const { example, document } = compileAdmin(id);
    const file = path + ".view.json";
    if (files.includes(path + ".screen.yaml") || files.includes(file)) throw Error("Duplicate screen: " + id);
    const transitions = Object.entries(document.screen.transitions).map(([key, t]) => ({ key, ...t }));
    const fields = toViewerIr(example.ir).items.map((view) => view.id);
    items.push({ id, title: example.title, kind: example.kind, fields, transitions });
    writeFileSync(resolve(out, id + ".json"), JSON.stringify(example));
    writeFileSync(resolve(out, "..", file), JSON.stringify(document));
    files.push(file);
  }
  writeFileSync(manifest, JSON.stringify(files.sort(), null, 2));
}
