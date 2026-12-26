import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { basename, resolve } from "node:path";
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
  if (expected !== undefined && (ir.format ?? ir.version) !== expected)
    throw new Error("Unsupported IR: " + path);
  return { path, ir, source, revision };
}

// Demo changes are applied to temporary copies only. Never silently substitute one
// for a missing file in a user-supplied revision.
function candidate(base, expected, from, to, description, dir) {
  const name = basename(base.path);
  const file = resolve(dir, name);
  if (external) {
    if (!existsSync(file)) return { error: name + " が変更後のディレクトリにありません。" };
    description = "指定ファイル · " + name;
  } else {
    if (base.source.split(from).length !== 2) return { error: "変更例の対象を一意に特定できません。" };
    writeFileSync(file, base.source.replace(from, to));
  }
  const compiled = compile(name, undefined, file);
  if (compiled.ir && (compiled.ir.format ?? compiled.ir.version) !== expected)
    return { error: name + " のIR形式が変更前と一致しません。" };
  if (
    expected === "composition-v1" &&
    base.ir &&
    compiled.ir &&
    !base.ir.views.every((view) =>
      compiled.ir.views.some((other) => other.id === view.id && other.binding[0] === view.binding[0]),
    )
  )
    return { error: name + " の比較に必要な項目IDまたは種類が変更されています。" };
  return { ...compiled, description };
}

const scaling = process.argv.includes("--scale");
const checking = process.argv.includes("--check");
const external = checking || scaling ? undefined : process.env.SCREEN_REVIEW_AFTER;
if (checking && process.env.SCREEN_REVIEW_AFTER) console.log("--check は組み込みの変更例を検査します。");
function prepare() {
  const document = readFileSync(
    resolve(root, "../../../../docs/domain/composition-syntax.md"),
    "utf8",
  ).replaceAll("\r\n", "\n");
  const blocks = [...document.matchAll(/```text\n([\s\S]*?)\n```/g)].map((match) => match[1]);
  function screen(name, filename) {
    const matches = blocks.filter((block) => block.startsWith("screen " + name + " "));
    if (matches.length !== 1) throw new Error("Missing or ambiguous composition example: " + name);
    const file = resolve(tmp, "before-" + filename);
    writeFileSync(file, matches[0] + "\n");
    return compile(filename, "composition-v1", file);
  }
  const catalog = compile("experiments/ir-verification/catalog.screen", 1);

  const tmp = mkdtempSync(resolve(tmpdir(), "screen-review-"));
  const dir = external || tmp;
  try {
    const csv = screen("Exchange", "exchange.screen");
    const weekly = screen("Weekly", "weekly.screen");
    return {
      csv: {
        ...csv,
        after: candidate(csv, "composition-v1", "require hasTasks", "", "変更例 · 反映の件数条件を削除", dir),
      },
      weekly: {
        ...weekly,
        after: candidate(
          weekly,
          "composition-v1",
          "then override else 0",
          "then (override ?? standard) else 0",
          "変更例 · 空欄時に標準値を表示",
          dir,
        ),
      },
      catalog: {
        ...catalog,
        after: candidate(
          catalog,
          1,
          "range 1..product.limit",
          "range 1..4",
          "変更例 · 数量上限を4に固定",
          dir,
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
