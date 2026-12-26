import { fallback } from "./print.mjs";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { sourceFor } from "./trace-fixture.mjs";
import { compile } from "../ir-verification/compile.mjs";
import { toViewerIr } from "../../packages/core/src/viewer-ir.ts";
import { replayScreen } from "../../packages/core/src/screen-replay.ts";
const here = fileURLToPath(new URL(".", import.meta.url));
const read = (name) => readFileSync(resolve(here, name), "utf8");
const root = resolve("apps/viewer");
const requireViewer = createRequire(resolve(root, "package.json"));
const { build } = await import(pathToFileURL(requireViewer.resolve("vite")).href);
const plan = JSON.parse(read("trace-cart.json"));
const question = read("review.md")
  .split("\n")
  .find((line) => line.startsWith("|R3|"))
  ?.split("|")[2];
assert.ok(question);
assert.ok(process.argv[2], "Specify a new output directory");
const out = resolve(process.argv[2]);
function fixture(mode) {
  const source = sourceFor(mode);
  const viewer = toViewerIr(compile(source));
  const trace = replayScreen(viewer, plan);
  execFileSync(process.execPath, [resolve(here, "trace-check.mjs"), mode], { input: JSON.stringify(trace) });
  const lines = source.split("\n");
  const definitions = plan.observe.map((id) => {
    const line = viewer.items.find((item) => item.id === id)?.line;
    assert.equal(lines[line - 1]?.trim().split(/\s+/)[1], id.split(".").at(-1));
    return line;
  });
  const actions = ["action recalculate:", "canBuy "].map(
    (prefix) => lines.findIndex((line) => line.trim().startsWith(prefix)) + 1,
  );
  assert.ok(actions.every((n) => n > 0));
  return {
    source,
    path: mode + ".screen",
    definitions,
    actions,
    frames: [trace.initial, ...trace.steps.map((step) => step.after)],
  };
}
const base = fixture("cart");
const change = fixture("keep");
mkdirSync(out, { recursive: true });
for (const mode of ["design", "viewer", "compare"]) {
  const data =
    mode === "design"
      ? { question, design: read("cart-design.md") }
      : mode === "viewer"
        ? { question, screens: [base] }
        : { screens: [base, change] };
  const result = await build({
    root,
    configFile: false,
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    logLevel: "error",
    resolve: { dedupe: ["react", "react-dom"] },
    build: { write: false, lib: { entry: resolve(here, "r3.jsx"), formats: ["iife"], name: "FormsReview" } },
  });
  const [{ output }] = Array.isArray(result) ? result : [result];
  assert.equal(output.length, 1);
  const code = output[0].code.replaceAll(/<\/script/gi, "<\\/script");
  const payload = JSON.stringify(data).replaceAll("<", "\\u003c");
  const html =
    '<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>FORMS｜購入手続き</title><style>' +
    read("r3.css") +
    '</style><div id="root">' +
    fallback(data) +
    '</div><script type="application/json" id="data">' +
    payload +
    "</script><script>" +
    code +
    "</script></html>";
  writeFileSync(resolve(out, "forms-" + mode + ".html"), html, { flag: "wx" });
}
const scope = JSON.parse(read("review-scope.json"));
scope.revision = process.argv[3] ?? execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
assert.match(scope.revision, /^[0-9a-f]{40}$/);
scope.entry = "R3 local trial / forms-viewer.html and forms-design.html";
scope.included = { R3: "設計書1〜3節、再生4〜8手の同意・搬入確認・購入手続き、再計算と購入条件の定義" };
for (const id of Object.keys(scope.excluded)) scope.excluded[id] = "R3専用の試行範囲外";
delete scope.excluded.R3;
writeFileSync(resolve(out, "r3-scope.json"), JSON.stringify(scope, null, 2), { flag: "wx" });
