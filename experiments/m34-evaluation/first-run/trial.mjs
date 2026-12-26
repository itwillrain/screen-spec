import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createIrRuntime } from "../../../packages/core/src/ir-runtime.ts";

const src = fileURLToPath(new URL("../../../crates/screen-model/src/", import.meta.url));
const catalog = new URL("../../ir-verification/catalog.screen", import.meta.url);

export function summarize(record) {
  const { participant, clean, helped, outcome, elapsedMs, setupMs, operationMs } = record;
  const lap = record.firstDiagnosticMs;
  const timed =
    [elapsedMs, setupMs, operationMs].every((n) => Number.isSafeInteger(n) && n > 0) &&
    elapsedMs > setupMs + operationMs &&
    (lap == null || (Number.isSafeInteger(lap) && lap >= setupMs && lap < elapsedMs));
  const eligible =
    timed &&
    Number.isSafeInteger(record.attempts) &&
    record.attempts >= 2 &&
    participant === "first" &&
    clean === true &&
    helped === false &&
    outcome === "verified";
  return {
    editAndRecheckMs: timed && lap != null ? elapsedMs - lap : null,
    outsideMs: timed ? elapsedMs - setupMs - operationMs : null,
    withinFiveMinutes: eligible ? elapsedMs <= 300000 : null,
  };
}

function check(binary, file) {
  let ir;
  try {
    ir = JSON.parse(execFileSync(binary, [file, "--ir"], { encoding: "utf8", stdio: "pipe" }));
  } catch (error) {
    if (error.status !== 1) throw error;
    return "コンパイル失敗\n" + error.stderr;
  }
  for (const [id, limit, value, expected] of [
    ["chair", 3, 4, false],
    ["desk", 5, 5, true],
    ["desk", 5, 6, false],
    ["chair", 3, 0, false],
    ["chair", 3, 1, true],
    ["chair", 3, 2, true],
    ["chair", 3, 3, true],
  ]) {
    const key = [id];
    const runtime = createIrRuntime(ir, { products: [{ id, quantity: 1, limit }] });
    const accepted = runtime.send("product.quantity", { key, value }) !== false;
    const quantity = expected ? value : 1;
    const actual = runtime.read("product.quantity", key);
    if (accepted !== expected || actual !== quantity)
      return `${id}（上限 ${limit}）の数量 ${value} → 実際は${accepted ? "受理" : "拒否"}、数量 ${actual}。期待は${expected ? "受理" : "拒否"}、数量 ${quantity}。`;
    runtime.send("product.add", { key });
    const selected = runtime.snapshot().data.selected;
    if (selected?.id !== id || selected.quantity !== quantity)
      return id + " のカート数量が " + quantity + " と一致しません。";
  }
  return null;
}

export async function run(retry) {
  const start = performance.now();
  const dir = mkdtempSync(join(tmpdir(), "screen-trial-"));
  try {
    const lib = join(dir, "libscreen_model.rlib");
    const binary = join(dir, "screen-check");
    const file = join(dir, "catalog.screen");
    const original = readFileSync(catalog, "utf8");
    const anchor = "range 1..product.limit";
    if (original.split(anchor).length !== 2) throw Error("Catalog の出題箇所を確認してください");
    writeFileSync(file, original.replace(anchor, "range 1..4"));
    execFileSync("rustc", [
      "--edition",
      "2021",
      "--crate-name",
      "screen_model",
      "--crate-type",
      "lib",
      join(src, "lib.rs"),
      "-o",
      lib,
    ]);
    execFileSync("rustc", [
      "--edition",
      "2021",
      "--extern",
      "screen_model=" + lib,
      join(src, "bin/screen-check.rs"),
      "-o",
      binary,
    ]);
    const ready = performance.now();
    let attempts = 0;
    for (;;) {
      attempts++;
      const error = check(binary, file);
      if (attempts === 1 && !error?.startsWith("chair")) throw Error("初期の数量違反を再現できません");
      if (!error || !(await retry(file, error))) {
        return {
          outcome: error ? "stopped" : "verified",
          attempts,
          setupMs: Math.floor(ready - start),
          operationMs: Math.floor(performance.now() - ready),
        };
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--score") {
    console.log(JSON.stringify(summarize(JSON.parse(readFileSync(0, "utf8")))));
  } else {
    const reader = createInterface({ input: process.stdin, terminal: false });
    const lines = reader[Symbol.asyncIterator]();
    try {
      console.log("検証用ツールを準備しています…");
      const result = await run(async (file, error) => {
        console.log(
          error +
            "\n編集するファイル " +
            file +
            "\n保存して Enter で再検証、q で中断（終了時にコピーは削除されます）",
        );
        const line = await lines.next();
        return !line.done && line.value.trim() !== "q";
      });
      console.log(result.outcome === "verified" ? "再検証成功" : "未完了");
      console.log(JSON.stringify(result));
      if (result.outcome !== "verified") process.exitCode = 1;
    } catch (error) {
      if (error.path !== "rustc") throw error;
      console.log("導入失敗。rustc --version と cc --version でコンパイラとリンカーを確認してください。");
      console.log(JSON.stringify({ outcome: "setup-failed", attempts: 0, setupMs: null, operationMs: null }));
      process.exitCode = 1;
    } finally {
      reader.close();
    }
  }
}
