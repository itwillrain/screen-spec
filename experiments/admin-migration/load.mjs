import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { compileRole } from "../../examples/pages/permissions/compile.mjs";
import { roleIds } from "../../examples/pages/permissions/project.mjs";
import { parseYaml } from "@screen-spec/core";

export function load() {
  const root = resolve("examples/pages");
  const screens = [],
    apis = new Map();
  const read = (path) => parseYaml(readFileSync(path, "utf8"));
  for (const file of readdirSync(root, { recursive: true }).sort()) {
    const id = roleIds.find((name) => file === ["permissions", name + ".screen"].join(sep));
    if (!id && !file.endsWith(".screen.yaml")) continue;
    const path = resolve(root, file);
    const { screen } = id ? compileRole(id).document : read(path);
    screens.push(screen);
    for (const { openapi } of Object.values(screen.apiBindings ?? {})) {
      const api = resolve(dirname(path), openapi.specRef);
      if (!apis.has(api)) apis.set(api, read(api));
    }
  }
  return { screens, apis: [...apis.values()] };
}
