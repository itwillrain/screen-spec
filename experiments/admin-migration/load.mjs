import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseYaml } from "@screen-spec/core";

export function load() {
  const root = resolve("examples/pages");
  const screens = [],
    apis = new Map();
  const read = (path) => parseYaml(readFileSync(path, "utf8"));
  for (const file of readdirSync(root, { recursive: true }).sort()) {
    if (!file.endsWith(".screen.yaml")) continue;
    const path = resolve(root, file);
    const { screen } = read(path);
    screens.push(screen);
    for (const { openapi } of Object.values(screen.apiBindings ?? {})) {
      const api = resolve(dirname(path), openapi.specRef);
      if (!apis.has(api)) apis.set(api, read(api));
    }
  }
  return { screens, apis: [...apis.values()] };
}
