import { compile, candidate, prepareScreens } from "./compile.mjs";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { build, preview } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const scaling = process.argv.includes("--scale");
const checking = process.argv.includes("--check");
const external = checking || scaling ? undefined : process.env.SCREEN_REVIEW_AFTER;
if (checking && process.env.SCREEN_REVIEW_AFTER) console.log("--check は組み込みの変更例を検査します。");
function prepare() {
  const catalog = compile("experiments/ir-verification/catalog.screen", 1);

  const tmp = mkdtempSync(resolve(tmpdir(), "screen-review-"));
  const dir = external || tmp;
  try {
    return {
      ...prepareScreens(dir, external),
      catalog: {
        ...catalog,
        after: candidate(
          catalog,
          1,
          "range 1..product.limit",
          "range 1..4",
          "変更例 · 数量上限を4に固定",
          dir,
          external,
        ),
      },
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
const examples = prepare();
const config = {
  base: "./",
  root,
  configFile: false,
  publicDir: false,
  preview: { host: "127.0.0.1", port: 4186 },
};
async function serve(data, outDir = resolve(root, "dist")) {
  const options = { ...config, build: { outDir, emptyOutDir: outDir === resolve(root, "dist") } };
  await build({ ...options, plugins: [react()] });
  const labels = { csv: "CSV取り込み", weekly: "週別アサイン", catalog: "商品一覧" };
  const items = Object.entries(data).map(([id, screen]) => ({
    id,
    title: screen.ir?.title ?? labels[id],
    broken: !!screen.diagnostic,
  }));
  writeFileSync(
    resolve(outDir, "first.json"),
    JSON.stringify({ items, screens: { csv: { id: "csv", ...data.csv } } }),
  );
  for (const id of ["weekly", "catalog"])
    writeFileSync(resolve(outDir, id + ".json"), JSON.stringify({ id, ...data[id] }));
  return preview({ ...options, base: checking ? "/screen-spec/viewer/dsl/" : "./" });
}

if (scaling) {
  const { measure } = await import("./benchmark.mjs");
  const dir = mkdtempSync(resolve(tmpdir(), "screen-scale-"));
  try {
    const options = { ...config, mode: "scale", build: { outDir: resolve(dir, "dist"), emptyOutDir: false } };
    // The regular three-example payload is excluded from the measured bundle.
    await build({
      ...options,
      plugins: [react()],
    });
    await measure(options, examples, compile, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
} else if (checking) {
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
    const weekly = { ...examples.weekly, after: { ...catalog, description: "不正な変更例" } };
    const csv = {
      ...examples.csv,
      after: candidate(
        examples.csv,
        "composition-v1",
        "start parseCsv latest",
        "start parseCsv reject",
        "再読込を拒否",
        dir,
      ),
    };
    const partial = await serve({ csv, weekly, catalog }, resolve(dir, "dist"));
    try {
      await checkDiagnostic(partial.resolvedUrls.local[0]);
    } finally {
      await partial.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
} else (await serve(examples)).printUrls();
