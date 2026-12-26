import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const read = (path) => readFileSync(path, "utf8");
const ids = JSON.parse(read(new URL("./cases.json", import.meta.url))).cases.map(([id]) => id);
const prompts = read(new URL("./review.md", import.meta.url))
  .trimEnd()
  .split("\n");
const questionLines = prompts.filter((line) => /^\|[A-Z]\d+\|/.test(line));
assert.deepEqual(
  questionLines.map((line) => line.split("|")[1]),
  ids,
  "Check case IDs and question order",
);

function common({ revision, entry, included, excluded }) {
  assert.match(revision, /^[a-f0-9]{40}$/);
  assert.match(entry, /\S/);
  assert.deepEqual(
    [...Object.keys(included), ...Object.keys(excluded)].sort(),
    ids.toSorted(),
    "Account for each case once",
  );
  for (const value of [...Object.values(included), ...Object.values(excluded)]) assert.match(value, /\S/);
  return ids.filter((id) => Object.hasOwn(included, id));
}

export function prepare(scope) {
  const selected = common(scope);
  assert.ok(selected.length, "No shared questions");
  const header = prompts.slice(0, prompts.indexOf(questionLines[0]));
  const questions = [
    ...header,
    ...questionLines.filter((line) => selected.includes(line.split("|")[1])),
  ].join("\n");
  const empty = () => ({
    person: "",
    seconds: null,
    grades: Object.fromEntries(selected.map((id) => [id, null])),
    ...(selected.includes("U1") ? { resend: null } : {}),
  });
  return { questions, blank: { design: empty(), viewer: empty() } };
}

function counts() {
  return { correct: 0, misread: 0, unknown: 0 };
}
export function report(scope, pairs) {
  const selected = common(scope);
  assert.ok(Array.isArray(pairs) && (selected.length || !pairs.length));
  const people = new Set();
  function group(method) {
    const times = [];
    const byId = Object.fromEntries(selected.map((id) => [id, counts()]));
    const totals = counts();
    let resend = selected.includes("U1") ? 0 : null;
    for (const pair of pairs) {
      const row = pair[method];
      assert.match(row.person, /^[a-zA-Z0-9_-]+$/);
      assert.ok(!people.has(row.person), "Each participant may review only once");
      people.add(row.person);
      assert.ok(row.seconds === null || (Number.isFinite(row.seconds) && row.seconds >= 0));
      if (row.seconds !== null) times.push(row.seconds);
      assert.deepEqual(Object.keys(row.grades).sort(), selected.toSorted());
      for (const id of selected) {
        const grade = row.grades[id];
        assert.ok(
          typeof grade === "string" && Object.hasOwn(totals, grade),
          "Expected correct, misread or unknown",
        );
        totals[grade]++;
        byId[id][grade]++;
      }
      if (resend === null) assert.ok(!Object.hasOwn(row, "resend"));
      else {
        assert.equal(typeof row.resend, "boolean");
        if (row.resend) {
          assert.equal(row.grades.U1, "misread");
          resend++;
        }
      }
    }
    times.sort((a, b) => a - b);
    const mid = Math.floor(times.length / 2);
    const complete = times.length > 0 && times.length === pairs.length;
    const median = times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
    return {
      people: pairs.length,
      missingTimes: pairs.length - times.length,
      median: complete ? median : null,
      max: complete ? times.at(-1) : null,
      totals,
      byId,
      resend,
    };
  }
  const design = group("design");
  const viewer = group("viewer");
  const reductionPercent =
    design.median > 0 && viewer.median !== null
      ? (100 * (design.median - viewer.median)) / design.median
      : null;
  return {
    revision: scope.revision,
    entry: scope.entry,
    selected,
    excluded: ids.filter((id) => !selected.includes(id)),
    design,
    viewer,
    reductionPercent,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, file] = process.argv.slice(2);
  const scope = JSON.parse(read(file));
  if (mode === "questions") console.log(prepare(scope).questions);
  else if (mode === "status") console.log(JSON.stringify(report(scope, []), null, 2));
  else if (mode === "template")
    console.log(JSON.stringify({ scope, pairs: [prepare(scope).blank] }, null, 2));
  else {
    assert.equal(mode, "report", "Expected status, questions, template or report");
    const input = JSON.parse(read(0));
    assert.deepEqual(input.scope, scope, "Review scope changed");
    console.log(JSON.stringify(report(scope, input.pairs), null, 2));
  }
}
