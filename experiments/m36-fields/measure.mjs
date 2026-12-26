import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const samples = Array.from({ length: 5 }, () => {
  const result = execFileSync(
    process.execPath,
    ["--import", "tsx", "packages/vscode/test/measure.ts", "300"],
    { encoding: "utf8" },
  );
  const { screens, changeMs } = JSON.parse(result);
  assert.equal(screens, 300);
  assert.ok(Number.isFinite(changeMs));
  return changeMs;
}).sort((a, b) => a - b);
console.log(
  "M36.1 editor",
  JSON.stringify({ samples, medianMs: samples[2], maxMs: samples[4], withinBudget: samples[2] <= 20 }),
);
