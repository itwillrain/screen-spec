import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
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
function compile(path, expected, file = resolve(root, "../../../..", path)) {
  const source = readFileSync(file, "utf8");
  const revision = createHash("sha256").update(source).digest("hex").slice(0, 16);
  const result = spawnSync(resolve(compiler), [file, "--ir"], { encoding: "utf8" });
  if (result.error) throw result.error;
  if (source !== readFileSync(file, "utf8")) throw new Error("Source changed during compilation: " + path);
  // Only a compiler diagnostic belongs to the document. Tool failures must fail the run.
  const prefix = file + ":";
  if (result.status === 1 && result.stderr.startsWith(prefix)) {
    const match = /^(\d+): (.+)$/.exec(result.stderr.slice(prefix.length).trim());
    if (match) {
      const line = Number(match[1]);
      const diagnostic = {
        message: match[2],
        line: line > 0 && line <= source.split("\n").length ? line : undefined,
      };
      return { path, source, revision, ir: null, diagnostic };
    }
  }
  if (result.status !== 0) throw new Error("Compiler failed for " + path + ": " + result.stderr);
  const ir = JSON.parse(result.stdout);
  if ((ir.format ?? ir.version) !== expected) throw new Error("Unsupported IR: " + path);
  return { path, ir, source, revision };
}

const examples = {
  csv: compile("examples/yabane/exchange.screen", "flow-v1"),
  weekly: compile("examples/yabane/weekly.screen", "array-v1"),
  catalog: compile("experiments/ir-verification/catalog.screen", 1),
};
const config = { root, configFile: false, publicDir: false, preview: { host: "127.0.0.1", port: 4186 } };
async function serve(data, outDir = resolve(root, "dist")) {
  const options = { ...config, build: { outDir, emptyOutDir: outDir === resolve(root, "dist") } };
  await build({ ...options, plugins: [react()], define: { __EXAMPLES__: JSON.stringify(data) } });
  return preview(options);
}

if (process.argv.includes("--check")) {
  for (const example of Object.values(examples)) {
    if (example.diagnostic) throw new Error(example.path + ": " + example.diagnostic.message);
  }
  const { check, checkDiagnostic } = await import("./check.mjs");
  const server = await serve(examples);
  try {
    await check(server.resolvedUrls.local[0]);
  } finally {
    await server.close();
  }

  // Exercise the real compiler's error path without changing the checked-in sources or dist.
  const dir = mkdtempSync(resolve(tmpdir(), "screen-review-"));
  try {
    const file = resolve(dir, "broken.screen");
    writeFileSync(file, "broken\n");
    const catalog = compile("broken.screen", 1, file);
    const partial = await serve({ ...examples, catalog }, resolve(dir, "dist"));
    try {
      await checkDiagnostic(partial.resolvedUrls.local[0]);
    } finally {
      await partial.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
} else (await serve(examples)).printUrls();
