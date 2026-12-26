import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createCompiledRuntime } from "../../packages/core/src/compiled-runtime.ts";
import { createScreenEngine } from "../../packages/core/src/ir-runtime.ts";
import { compile } from "../ir-verification/compile.mjs";
import { deliveryChange, edit } from "../ir-verification/delivery.mjs";
import { checkRecovery } from "../ir-verification/recovery.mjs";

export function compare(expected, before, after) {
  assert.deepEqual(before, expected, "Baseline diverged from the independent expectations");
  assert.equal(after.length, expected.length);
  const rows = expected.map(([step, want], i) => {
    const [name, actual] = after[i];
    assert.equal(name, step);
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(want).sort());
    return {
      step,
      before: before[i][1],
      after: actual,
      diff: Object.keys(want).filter((k) => actual[k] !== want[k]),
    };
  });
  return {
    first: rows.find((r) => r.diff.length)?.step ?? null,
    firstAvailability: rows.find((r) => r.diff.includes("allowed"))?.step ?? null,
    rows,
  };
}

// null count = not received, distinct from a received zero. Match #177 on the composed screen.
const reading = {
  accepted: true,
  state: "reading",
  candidate: null,
  count: null,
  error: null,
  allowed: false,
};
const preview = {
  accepted: true,
  state: "preview",
  candidate: "fresh",
  count: 2,
  error: null,
  allowed: true,
};
const read = ["read A", reading];
const refresh = ["refresh B", reading];
const success = ["B success", preview];
const stale = ["A failure", { ...preview, accepted: false }];
const applied = ["apply", { ...preview, state: "applied", allowed: false }];
const late = [read, refresh, success, stale, applied];
const plans = {
  late,
  pending: [read, refresh, ["A failure", { ...reading, accepted: false }], success, applied],
  latest: [read, refresh, ["B failure", { ...reading, state: "failed", error: "current" }]],
  failure: [read, ["A failure", { ...reading, state: "failed", error: "obsolete" }]],
  cancel: [
    read,
    ["cancel A", { ...reading, state: "idle" }],
    ["A failure", { ...reading, state: "idle", accepted: false }],
  ],
  zero: [read, refresh, ["B empty", { ...preview, count: 0, allowed: false }]],
};

function csvTrace(ir, plan) {
  const rt = createCompiledRuntime(ir);
  const flow = "importCsv";
  const requests = {};
  function start(key, action, csv) {
    const request = rt.input(flow, action, { csv });
    if (request === false) return false;
    assert.equal(request.name, "parseCsv");
    assert.equal(typeof request.id, "string");
    if (key === "B") assert.notEqual(request.id, requests.A);
    requests[key] = request.id;
    return true;
  }
  function reply(key, outcome, data) {
    // Never fabricate an ID if the new policy rejected the request.
    if (!requests[key]) return null;
    return rt.reply(flow, requests[key], outcome, data) !== false;
  }
  const actions = {
    "read A": () => start("A", "read", "old"),
    "refresh B": () => start("B", "refresh", "new"),
    "A failure": () => reply("A", "failure", { error: "obsolete" }),
    "B success": () => reply("B", "success", { candidate: "fresh", count: 2 }),
    "B failure": () => reply("B", "failure", { error: "current" }),
    "B empty": () => reply("B", "success", { candidate: "fresh", count: 0 }),
    "cancel A": () => rt.cancel(flow, requests.A, "cancelRead") !== false,
    apply: () => {
      const out = rt.send("applyButton");
      if (out === false) return false;
      assert.equal(out.name, "updatePlan");
      assert.deepEqual(out.args, { candidate: "fresh", replace: false });
      return true;
    },
  };
  return plan.map(([step]) => {
    const accepted = actions[step]();
    const { state, data } = rt.snapshot().flows[flow];
    return [
      step,
      {
        accepted,
        state,
        candidate: data.candidate,
        count: rt.read("candidateTaskCount") ?? null,
        error: data.error,
        allowed: rt.available("applyButton"),
      },
    ];
  });
}

const initial = { items: [{ id: "chair", quantity: 2, limit: 3 }] };
const waiting = { state: "ready", quantity: 2, quote: null, agreed: false, route: false, allowed: false };
const priced = { ...waiting, quote: "A" };
const ready = { ...priced, agreed: true, route: true, allowed: true };
const changed = { ...waiting, quantity: 3, route: true };
const renewed = { ...ready, quantity: 3, quote: "B" };
const r3 = [
  ["request A", waiting],
  ["quote A", priced],
  ["consent A", { ...priced, agreed: true }],
  ["route", ready],
  ["quantity 3", changed],
  ["quote B", { ...changed, quote: "B" }],
  ["consent B", renewed],
  ["next", { ...renewed, state: "reviewing", allowed: false }],
];

function cartTrace(ir) {
  const engine = createScreenEngine(ir, initial);
  const cart = engine.runtime;
  let request;
  function ask(out) {
    assert.deepEqual(
      out.map((x) => x.api),
      ["Store.quote"],
    );
    request = out[0].id;
  }
  function quote(id, total) {
    assert.deepEqual(cart.reply(request, { kind: "success", result: { id, total } }), []);
    assert.equal(cart.read("CartBody.total"), total);
  }
  const consent = () => assert.deepEqual(cart.send("CartBody.consent", { value: true }), []);
  const actions = {
    "request A": () => ask(cart.send("CartBody.retry")),
    "quote A": () => quote("A", 1200),
    "consent A": consent,
    route: () => assert.deepEqual(cart.send("CartBody.route", { value: true }), []),
    "quantity 3": () => ask(cart.send("CartBody.item.quantity", { key: ["chair"], value: 3 })),
    "quote B": () => quote("B", 1800),
    "consent B": consent,
    next: () => assert.deepEqual(cart.send("CartBody.next"), []),
  };
  return r3.map(([step]) => {
    actions[step]();
    const { state, data } = cart.snapshot();
    const allowed = engine.available("CartBody.next");
    return [
      step,
      {
        state,
        quantity: data.items[0].quantity,
        quote: data.quote?.id ?? null,
        agreed: data.agreed,
        route: data.routeChecked,
        allowed,
      },
    ];
  });
}

export function evaluate() {
  const doc = readFileSync("docs/domain/composition-syntax.md", "utf8").replaceAll("\r\n", "\n");
  const [match, ...others] = doc.matchAll(/^```text\n(screen Exchange [\s\S]*?)\n```/gm);
  assert.ok(match && others.length === 0, "Expected one Exchange screen");
  const source = match[1];
  const base = compile(source);
  const reject = compile(edit(source, "start parseCsv latest", "start parseCsv reject"));
  const unguarded = compile(edit(source, "      require hasTasks\n", ""));
  const csv = {};
  for (const [name, plan] of Object.entries(plans)) {
    csv[name] = compare(plan, csvTrace(base, plan), csvTrace(name === "zero" ? unguarded : reject, plan));
  }
  const label = compile(edit(source, "読込候補のタスク数", "候補件数"));
  csv.label = compare(late, csvTrace(base, late), csvTrace(label, late));

  const { cases, violations, controls } = JSON.parse(
    readFileSync(new URL("./cases.json", import.meta.url), "utf8"),
  );
  const { source: cartSource } = deliveryChange();
  const ir = compile(cartSource);
  assert.deepEqual(checkRecovery(ir, initial, cases), []);
  const before = cartTrace(ir);
  function variant([, , from, to]) {
    return compare(r3, before, cartTrace(compile(edit(cartSource, from, to))));
  }
  const fixed = violations.find(([id]) => id === "R3");
  const keep = edit(cartSource, fixed[2], "call Store.quote");
  const cart = {
    keep: compare(r3, before, cartTrace(compile(keep))),
    fixed: variant(fixed),
    label: variant(controls.find(([id]) => id === "R2")),
  };
  return { csv, cart };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const revision = process.argv[2];
  assert.match(revision, /^[a-f0-9]{40}$/, "Pass the source commit SHA");
  console.log(JSON.stringify({ revision, ...evaluate() }, null, 2));
}
