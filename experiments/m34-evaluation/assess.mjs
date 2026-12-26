import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { ciTime } from "./measure.mjs";

function category(path) {
  if (path === "pnpm-lock.yaml") return "lock";
  if (/(^|\/)generated\/|\.generated\./.test(path)) return "generated";
  if (/(^|\/)(tests?|e2e|__tests__)\/|\.(node-test|test|spec|e2e)\./.test(path)) return "tests";
  if (/\.mdx?$/i.test(path)) return "docs";
  if (path.startsWith(".github/") || /(^|\/)(package\.json|pnpm-workspace\.yaml)$/.test(path))
    return "config";
  if (/\.(rs|[cm]?[jt]sx?|css)$/.test(path)) return "source";
  return "other";
}

export function assess(pr, files, job) {
  assert.match(pr.head.sha, /^[a-f0-9]{40}$/);
  assert.equal(job.head_sha, pr.head.sha, "CI and PR revisions differ");
  assert.equal(job.name, "check");
  assert.equal(job.workflow_name, "CI");
  assert.equal(job.status, "completed");
  assert.ok(
    Array.isArray(files) && files.length > 0 && files.length === pr.changed_files,
    "Incomplete PR files",
  );
  const groups = {};
  let added = 0,
    removed = 0;
  const paths = new Set();
  for (const { filename, additions, deletions } of files) {
    assert.match(filename, /\S/);
    assert.ok(!paths.has(filename), "Repeated path");
    paths.add(filename);
    for (const n of [additions, deletions]) assert.ok(Number.isSafeInteger(n) && n >= 0);
    const group = (groups[category(filename)] ??= { lines: 0, paths: [] });
    group.lines += additions + deletions;
    added += additions;
    removed += deletions;
    group.paths.push(filename);
  }
  assert.equal(added, pr.additions, "PR additions differ");
  assert.equal(removed, pr.deletions, "PR deletions differ");
  // Count renamed files once but check both sides for the workflow's path filters.
  for (const file of files) if (file.previous_filename) paths.add(file.previous_filename);
  const builds = {};
  for (const app of ["docs", "viewer"]) {
    if (paths.has("pnpm-lock.yaml") && paths.has("apps/" + app + "/package.json")) {
      const steps = job.steps.filter((step) => step.name === "Build " + app);
      builds[app] = steps.length === 1 ? (steps[0].conclusion ?? null) : null;
    }
  }
  return {
    pr: pr.number,
    sha: job.head_sha,
    jobId: job.id,
    attempt: job.run_attempt,
    ci: ciTime(job),
    groups,
    builds,
    verified: job.conclusion === "success" && Object.values(builds).every((value) => value === "success"),
  };
}

export function reactVersions(graph) {
  assert.ok(Array.isArray(graph) && graph.length === 1);
  const [app] = graph;
  assert.equal(app.name, "@screen-spec/viewer");
  const react = app.dependencies.react?.version;
  const dom = app.dependencies["react-dom"]?.version;
  for (const version of [react, dom]) assert.match(version, /^\d+\.\d+\.\d+([-+].+)?$/);
  return {
    react,
    dom,
    aligned: react === dom,
    reactTypes: app.devDependencies?.["@types/react"]?.version ?? null,
    domTypes: app.devDependencies?.["@types/react-dom"]?.version ?? null,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const read = (path) => JSON.parse(readFileSync(path, "utf8"));
  if (args.length === 1 && args[0] === "react") console.log(JSON.stringify(reactVersions(read(0))));
  else {
    assert.equal(args.length, 3, "Expected pr.json files.json job.json or react");
    console.log(JSON.stringify(assess(...args.map(read)), null, 2));
  }
}
