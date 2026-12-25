import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { build, preview } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const compiler =
  process.env.SCREEN_CHECK ??
  resolve(
    root,
    "../../../../crates/screen-model/target/debug",
    process.platform === "win32" ? "screen-check.exe" : "screen-check",
  );
function compile(path, expected) {
  const file = resolve(root, "../../../..", path);
  const ir = JSON.parse(execFileSync(resolve(compiler), [file, "--ir"], { encoding: "utf8" }));
  if ((ir.format ?? ir.version) !== expected) throw new Error("Unsupported IR: " + path);
  return { path, ir, source: readFileSync(file, "utf8") };
}

const examples = {
  csv: compile("examples/yabane/exchange.screen", "flow-v1"),
  weekly: compile("examples/yabane/weekly.screen", "array-v1"),
  catalog: compile("experiments/ir-verification/catalog.screen", 1),
};
const config = { root, configFile: false, publicDir: false, preview: { host: "127.0.0.1", port: 4186 } };
await build({ ...config, plugins: [react()], define: { __EXAMPLES__: JSON.stringify(examples) } });
const server = await preview(config);
if (process.argv.includes("--check")) {
  try {
    const { check } = await import("./check.mjs");
    await check(server.resolvedUrls.local[0]);
  } finally {
    await server.close();
  }
} else server.printUrls();
