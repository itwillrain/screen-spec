import { test } from "node:test";
import assert from "node:assert/strict";
import { assess, reactVersions } from "./assess.mjs";
const sha = "a".repeat(40);
const pr = { number: 55, head: { sha }, changed_files: 2, additions: 4, deletions: 2 };
const files = ["apps/docs/package.json", "pnpm-lock.yaml"].map((filename) => ({
  filename,
  additions: 2,
  deletions: 1,
}));
const job = {
  head_sha: sha,
  name: "check",
  workflow_name: "CI",
  status: "completed",
  conclusion: "success",
  steps: [{ name: "Build docs", conclusion: "skipped" }],
};
test("a green job does not prove that an affected app built", () => {
  const r = assess(pr, files, job);
  assert.deepEqual(r.builds, { docs: "skipped" });
  assert.equal(r.verified, false);
  assert.equal(r.groups.lock.lines, 3);
  assert.equal(
    assess(pr, files, { ...job, steps: [{ name: "Build docs", conclusion: "success" }] }).verified,
    true,
  );
});
test("check both apps including a rename and detect missing steps", () => {
  const inputs = [{ ...files[0], previous_filename: "apps/viewer/package.json" }, files[1]];
  assert.deepEqual(assess(pr, inputs, job).builds, { docs: "skipped", viewer: null });
  assert.equal(
    assess(pr, inputs, {
      ...job,
      conclusion: "failure",
      steps: [
        { name: "Build docs", conclusion: "success" },
        { name: "Build viewer", conclusion: "success" },
      ],
    }).verified,
    false,
  );
});
test("reject incomplete, repeated or unrelated data", () => {
  assert.throws(() => assess(pr, files.slice(1), job));
  assert.throws(() => assess(pr, [files[0], files[0]], job));
  for (const extra of [{ head_sha: "b".repeat(40) }, { workflow_name: "Other" }, { status: "queued" }])
    assert.throws(() => assess(pr, files, { ...job, ...extra }));
});
test("generated examples under tests are not manual tests", () => {
  const paths = [
    "tests/cart.generated.json",
    "src/cart.test.ts",
    "src/cart.ts",
    "README.md",
    "notes.txt",
    "apps/viewer/package.json",
  ];
  const result = assess(
    { ...pr, changed_files: paths.length, additions: 2 * paths.length, deletions: paths.length },
    paths.map((filename) => ({ ...files[0], filename })),
    job,
  );
  assert.deepEqual(Object.keys(result.groups).sort(), [
    "config",
    "docs",
    "generated",
    "other",
    "source",
    "tests",
  ]);
  assert.deepEqual(result.builds, {});
  assert.deepEqual(result.groups.other.paths, ["notes.txt"]);
});
test("compare runtime versions independently of type versions", () => {
  const graph = [
    {
      name: "@screen-spec/viewer",
      dependencies: { react: { version: "19.2.8" }, "react-dom": { version: "19.3.1" } },
      devDependencies: { "@types/react": { version: "19.2.1" }, "@types/react-dom": { version: "19.2.0" } },
    },
  ];
  assert.equal(reactVersions(graph).aligned, false);
  graph[0].dependencies.react.version = "19.3.1";
  assert.equal(reactVersions(graph).aligned, true);
  delete graph[0].dependencies.react;
  assert.throws(() => reactVersions(graph));
});
test("reject stale file totals even when the file count is unchanged", () => {
  assert.throws(() => assess({ ...pr, additions: 6, deletions: 2 }, files, job));
  assert.throws(() => assess({ ...pr, additions: 4, deletions: 4 }, files, job));
});
