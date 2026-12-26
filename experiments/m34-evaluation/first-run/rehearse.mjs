// Developer-only rehearsal. Clone the committed version, never the working tree.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { summarize } from "./trial.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const source = process.argv[2] ?? "local";
assert.ok(["local", "github"].includes(source));
const origin = source === "github" ? "https://github.com/itwillrain/screen-spec.git" : root;
const dir = mkdtempSync(join(tmpdir(), "screen-rehearsal-"));
const cwd = join(dir, "checkout");
try {
  const start = performance.now();
  execFileSync("git", ["clone", "--quiet", "--no-local", "--depth", "1", origin, cwd], { timeout: 120000 });
  const cloneMs = Math.ceil(performance.now() - start);
  const child = spawn(process.execPath, ["experiments/m34-evaluation/first-run/trial.mjs"], {
    cwd,
    env: { ...process.env, TMPDIR: dir },
    stdio: ["pipe", "pipe", "inherit"],
    timeout: 60000,
  });
  const done = once(child, "close");
  let firstDiagnosticMs, elapsedMs, result;
  const lines = createInterface({ input: child.stdout });
  try {
    for await (const line of lines) {
      if (line.startsWith("chair")) {
        assert.match(line, /4.*実際は受理.*期待は拒否/);
        firstDiagnosticMs = Math.ceil(performance.now() - start);
      }
      if (line.startsWith("編集するファイル ")) {
        const file = line.slice("編集するファイル ".length);
        assert.ok(firstDiagnosticMs && file.startsWith(join(dir, "screen-trial-")));
        const before = readFileSync(file, "utf8");
        assert.ok(before.includes("range 1..4"));
        writeFileSync(file, before.replace("range 1..4", "range 1..product.limit"));
        child.stdin.end("\n");
      }
      if (line === "再検証成功") elapsedMs = Math.ceil(performance.now() - start);
      if (line.startsWith("{")) result = JSON.parse(line);
    }
    assert.equal((await done)[0], 0);
  } finally {
    child.kill();
  }
  assert.ok(elapsedMs > firstDiagnosticMs && firstDiagnosticMs >= cloneMs);
  assert.equal(result.outcome, "verified");
  assert.equal(result.attempts, 2);
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  assert.equal(git("status", "--porcelain"), "");
  const record = {
    participant: "developer",
    source,
    sha: git("rev-parse", "HEAD"),
    cloneMs,
    firstDiagnosticMs,
    elapsedMs,
    ...result,
  };
  console.log(JSON.stringify({ ...record, ...summarize(record) }));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
