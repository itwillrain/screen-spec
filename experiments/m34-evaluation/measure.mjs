import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

function seconds(from, to) {
  if (from == null || to == null) return null;
  for (const stamp of [from, to]) assert.match(stamp, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  const elapsed = (Date.parse(to) - Date.parse(from)) / 1000;
  assert.ok(elapsed >= 0, "Invalid job timestamps");
  return elapsed;
}

export function ciTime(job) {
  return {
    result: job.conclusion ?? null,
    wait: seconds(job.created_at, job.started_at),
    run: job.status === "completed" ? seconds(job.started_at, job.completed_at) : null,
  };
}

function stats(values) {
  if (!values.length || values.some((x) => x == null)) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { median, max: sorted.at(-1) };
}

// One task, starting commit and acceptance contract per file. Keep all attempted pairs.
export function compareWork({ kind, task, revision, rows }) {
  assert.ok(["spec", "fix", "deps"].includes(kind));
  assert.match(task, /\S/);
  assert.match(revision, /^[a-f0-9]{40}$/);
  assert.ok(Array.isArray(rows));
  const pairs = new Map();
  const fields = ["active", "wait", "edits", "sync"];
  for (const row of rows) {
    assert.match(row.person, /\S/);
    assert.ok(["manual", "dsl"].includes(row.method));
    assert.ok([1, 2].includes(row.order));
    assert.equal(typeof row.passed, "boolean");
    for (const key of ["kind", "task", "revision"])
      assert.ok(!Object.hasOwn(row, key), "Use a separate file for each comparison");
    for (const key of fields) {
      const value = row[key];
      if (value == null) continue;
      assert.ok(Number.isFinite(value) && value >= 0, key);
      if (key === "edits" || key === "sync") assert.ok(Number.isInteger(value), key);
    }
    const previous = pairs.get(row.person) ?? [];
    assert.ok(
      previous.every((r) => r.method !== row.method && r.order !== row.order),
      "Duplicate method or order",
    );
    pairs.set(row.person, [...previous, row]);
  }
  function group(method) {
    const subset = rows.filter((row) => row.method === method);
    return Object.fromEntries(fields.map((key) => [key, stats(subset.map((row) => row[key]))]));
  }
  const manual = group("manual");
  const dsl = group("dsl");
  const complete = pairs.size > 0 && rows.length === 2 * pairs.size && rows.every((row) => row.passed);
  const baseline = manual.active?.median;
  const reductionPercent =
    complete && baseline > 0 && dsl.active ? (100 * (baseline - dsl.active.median)) / baseline : null;
  return {
    kind,
    task,
    revision,
    people: pairs.size,
    manualFirst: rows.filter((row) => row.method === "manual" && row.order === 1).length,
    complete,
    manual,
    dsl,
    reductionPercent,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2];
  assert.ok(["ci", "work"].includes(mode), "Use ci or work with JSON on stdin");
  const data = JSON.parse(readFileSync(0, "utf8"));
  if (mode === "work") console.log(JSON.stringify(compareWork(data), null, 2));
  else {
    assert.ok(
      Array.isArray(data.jobs) && data.jobs.length === data.total_count,
      "Expected a complete jobs response",
    );
    for (const job of data.jobs) {
      console.log(
        JSON.stringify({ runId: job.run_id, attempt: job.run_attempt, job: job.name, ...ciTime(job) }),
      );
    }
  }
}
