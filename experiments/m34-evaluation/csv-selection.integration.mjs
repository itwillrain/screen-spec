import assert from "node:assert/strict";
import { test } from "node:test";
import { createCompiledRuntime } from "../../packages/core/src/compiled-runtime.ts";
import { compile } from "../ir-verification/compile.mjs";
import { sourceFor } from "./trace-fixture.mjs";

const ir = compile(sourceFor("csv"));
const flow = "importCsv";

// Fixed business expectations. Count alone cannot identify the chosen candidate.
const pending = {
  state: "reading",
  error: null,
  candidate: null,
  count: null,
  replace: false,
  visible: false,
  allowed: false,
};
const initial = {
  state: "preview",
  error: null,
  candidate: "prior",
  count: 2,
  replace: true,
  visible: true,
  allowed: true,
};
const latest = { ...initial, candidate: "B", replace: false };

function state(rt) {
  const { drafts, flows } = rt.snapshot();
  return {
    state: flows.importCsv.state,
    error: flows.importCsv.data.error,
    candidate: flows.importCsv.data.candidate,
    count: rt.read("candidateTaskCount") ?? null,
    replace: drafts.replaceExisting,
    visible: rt.visible("replace"),
    allowed: rt.available("applyButton"),
  };
}

function request(rt, event, csv) {
  const out = rt.input(flow, event, { csv });
  assert.equal(out.name, "parseCsv");
  assert.deepEqual(out.args, { csv });
  assert.equal(typeof out.id, "string");
  return out.id;
}

function selected() {
  const rt = createCompiledRuntime(ir);
  const id = request(rt, "read", "seed");
  assert.notEqual(rt.reply(flow, id, "success", { candidate: "prior", count: 2 }), false);
  assert.equal(rt.send("replace", { value: true }), true);
  assert.deepEqual(state(rt), initial);
  return rt;
}

function apply(rt, args) {
  const out = rt.send("applyButton");
  assert.equal(out.name, "updatePlan");
  assert.deepEqual(out.args, args);
  assert.equal(rt.send("applyButton"), false);
}

test("rejected refresh leaves the original selection and its outgoing choice intact", () => {
  const rt = selected();
  assert.equal(rt.input(flow, "refresh", { csv: "invalid here" }), false);
  assert.deepEqual(state(rt), initial);
  apply(rt, { candidate: "prior", replace: true });
});

for (const order of ["A before B", "A after B", "A failure after B"]) {
  test(order + ": reject obsolete reply, keep B and clear the prior choice", () => {
    const rt = selected();
    const a = request(rt, "read", "old");
    assert.deepEqual(state(rt), pending, "accepted read must clear the prior choice immediately");
    const b = request(rt, "refresh", "new");
    assert.notEqual(a, b);
    assert.deepEqual(state(rt), pending);
    function obsolete() {
      const result =
        order === "A failure after B"
          ? rt.reply(flow, a, "failure", { error: "late" })
          : rt.reply(flow, a, "success", { candidate: "A", count: 2 });
      assert.equal(result, false, "obsolete A must be rejected");
    }
    if (order === "A before B") {
      obsolete();
      assert.deepEqual(state(rt), pending);
      assert.equal(rt.send("applyButton"), false);
    }
    assert.notEqual(rt.reply(flow, b, "success", { candidate: "B", count: 2 }), false);
    assert.deepEqual(state(rt), latest);
    if (order !== "A before B") {
      obsolete();
      assert.deepEqual(state(rt), latest);
    }
    apply(rt, { candidate: "B", replace: false });
  });
}

test("a new explicit choice on B reaches updatePlan", () => {
  const rt = selected();
  const id = request(rt, "read", "new");
  assert.notEqual(rt.reply(flow, id, "success", { candidate: "B", count: 2 }), false);
  assert.deepEqual(state(rt), latest);
  assert.equal(rt.send("replace", { value: true }), true);
  apply(rt, { candidate: "B", replace: true });
});
