import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Only compare what the viewer contract exposes. Hidden consent is not false.
const mode = process.argv[2];
assert.ok(["csv", "cart", "keep"].includes(mode));
const csv = mode === "csv";
const { observe, steps } = JSON.parse(
  readFileSync(new URL(csv ? "./trace-csv.json" : "./trace-cart.json", import.meta.url), "utf8"),
);
const trace = JSON.parse(readFileSync(0, "utf8"));
assert.equal(trace.format, "screen-trace-v1");
assert.equal(trace.steps.length, steps.length);
const actual = trace.steps.map(({ step, accepted, requests, before, after }, i) => {
  assert.equal(step, i + 1);
  assert.deepEqual(before, i === 0 ? trace.initial : trace.steps[i - 1].after);
  assert.deepEqual(
    after.items.map((item) => item.id),
    observe,
  );
  const visibility = csv
    ? [true, i >= 2, true]
    : [![0, 4, 7].includes(i), ![0, 4, 7].includes(i), i !== 7, i !== 7];
  assert.deepEqual(
    after.items.map((item) => item.visible),
    visibility,
  );
  const button = after.items.at(-1);
  return [
    csv ? after.flows.importCsv : after.state,
    accepted,
    requests,
    button.available,
    ...after.items.slice(0, -1).map((item) => item.value),
  ];
});
const keep = mode === "keep";
// state, accepted, requests, button availability, then observed values in plan order
const expected = csv
  ? [
      ["reading", true, ["parseCsv"], false, null, null],
      ["reading", true, ["parseCsv"], false, null, null],
      ["preview", true, [], true, 2, false],
      ["preview", false, [], true, 2, false],
      ["applied", true, ["updatePlan"], false, 2, false],
    ]
  : [
      ["ready", true, ["Store.quote"], false, null, null, false],
      ["ready", true, [], false, 1200, false, false],
      ["ready", true, [], false, 1200, true, false],
      ["ready", true, [], true, 1200, true, true],
      ["ready", true, ["Store.quote"], false, null, null, true],
      ["ready", true, [], keep, 1800, keep, true],
      ["ready", true, [], true, 1800, true, true],
      ["reviewing", true, [], false, null, null, null],
    ];
assert.deepEqual(actual, expected);
console.log(mode, actual.length, "steps matched");
