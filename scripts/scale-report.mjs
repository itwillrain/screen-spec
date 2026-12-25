import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { regression } from "./workload.mjs";

// Absolute floors in ms or MiB, in addition to the M18 relative threshold.
const editor = { initial: 100, diagnose: 1, recheck: 1, generate: 0.1, rssMiB: 8 };
const viewer = { ready: 100, search: 10, open: 20, verify: 10, heapMiB: 8 };

export function summarize(records) {
  const rows = {};
  const environment = {};
  assert.equal(records.length, 20);
  for (const count of [180, 300]) {
    const row = {};
    for (const metrics of [editor, viewer]) {
      const samples = records.filter((r) => r.count === count && (metrics === editor ? r.node : r.chromium));
      assert.equal(samples.length, 5, "Expected five runs for " + count + " " + Object.keys(metrics)[0]);
      for (const sample of samples) {
        if (metrics === viewer) assert.equal(sample.reads, count + 1);
        for (const key of metrics === editor ? ["node", "platform", "arch"] : ["chromium"]) {
          assert.ok(sample[key], key);
          environment[key] ??= sample[key];
          assert.equal(sample[key], environment[key], key);
        }
      }
      for (const key of Object.keys(metrics)) {
        const values = samples.map((r) => r[key]).sort((a, b) => a - b);
        assert.ok(
          values.every((v) => Number.isFinite(v) && v > 0),
          key,
        );
        row[key] = { min: values[0], median: values[2], max: values[4] };
      }
    }
    rows[count] = row;
  }
  return { environment, rows };
}

export function compare(before, after) {
  assert.deepEqual(before.environment, after.environment);
  const flags = [];
  for (const count of [180, 300]) {
    for (const [key, floor] of Object.entries({ ...editor, ...viewer })) {
      const prior = before.rows[count][key].median;
      assert.ok(Number.isFinite(prior) && prior > 0, key);
      if (regression(prior, after.rows[count][key].median, floor)) flags.push(count + "." + key);
    }
  }
  return flags;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const samples = readFileSync(0, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.startsWith('{"count":'))
    .map((line) => JSON.parse(line));
  const report = summarize(samples);
  console.log(JSON.stringify(report, null, 2));
  if (process.argv[2]) {
    const flags = compare(JSON.parse(readFileSync(process.argv[2], "utf8")), report);
    if (flags.length) {
      console.error("Recheck:", flags.join(", "));
      process.exitCode = 1;
    }
  }
}
