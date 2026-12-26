import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { edit } from "../ir-verification/delivery.mjs";

const trial = (...args) =>
  execFileSync(
    process.execPath,
    [...process.execArgv, fileURLToPath(new URL("./trial.mjs", import.meta.url)), ...args],
    { encoding: "utf8", stdio: "pipe" },
  );
for (const [method, ext, anchor, reset, route] of [
  ["manual", "mjs", 'quote = "B";', "fields.consent = false;", "fields.route = false;"],
  ["dsl", "screen", "call Store.quote", "agreed = false", "routeChecked = false"],
]) {
  test(method + " starts with stale consent and requires a targeted reset", () => {
    const dir = mkdtempSync(join(tmpdir(), "fix-"));
    try {
      const file = join(dir, "cart." + ext);
      const start = trial("fix-source", method);
      writeFileSync(file, start);
      assert.match(trial("fix-before", file), /PASS/);
      const fails = (reason) =>
        assert.throws(
          () => trial("after", file),
          (e) => e.status === 1 && reason.test(e.stderr),
        );
      fails(/R3 再同意/);
      const repair = (lines) => edit(start, anchor, lines + "\n    " + anchor);
      writeFileSync(file, repair(reset + "\n    " + route));
      fails(/R3 搬入確認/);
      writeFileSync(file, repair(reset));
      assert.match(trial("after", file), /PASS/);
      assert.throws(() => trial("fix-before", file));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
