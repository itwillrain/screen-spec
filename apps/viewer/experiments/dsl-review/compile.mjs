import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { basename, resolve } from "node:path";
const root = fileURLToPath(new URL(".", import.meta.url));
const compiler =
  process.env.SCREEN_CHECK ??
  resolve(
    root,
    "../../../../crates/screen-model/target/debug",
    process.platform === "win32" ? "screen-check.exe" : "screen-check",
  );
export function compile(path, expected, file = resolve(root, "../../../..", path)) {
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
export function candidate(base, expected, from, to, description, dir, external) {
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

export function prepareScreens(dir, external) {
  const csv = compile("examples/yabane/screens/exchange.screen", "composition-v1");
  const weekly = compile("examples/yabane/screens/weekly.screen", "composition-v1");
  return {
    csv: {
      ...csv,
      alternatives: external
        ? []
        : [
            candidate(
              csv,
              "composition-v1",
              "reset candidate, count, error\n      start parseCsv",
              "reset candidate, error\n      start parseCsv",
              "入替解除漏れ（読込時の件数リセットを削除）",
              dir,
              false,
            ),
            candidate(csv, "composition-v1", '"計画に反映"', '"計画へ反映"', "文言のみ変更", dir, false),
          ],
      after: candidate(
        csv,
        "composition-v1",
        "require hasTasks",
        "",
        "変更例 · 反映の件数条件を削除",
        dir,
        external,
      ),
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
        external,
      ),
    },
  };
}
