import assert from "node:assert/strict";
import { it } from "vitest";
import { verifyOperationUnavailable } from "../src/invariant.js";
import type { EvaluationScreen } from "../src/evaluate.js";

const screen: EvaluationScreen = {
  states: { editing: {}, submitting: {} },
  fields: { submit: { type: "button", eventId: "submit", enabledWhen: "fields.ready == true" } },
  events: { submit: { from: "editing", to: "submitting" } },
  accessControl: {
    roles: {
      admin: {
        screen: { view: true },
        fields: { submit: { view: true } },
        events: { submit: { execute: true } },
      },
    },
  },
};
const broken: EvaluationScreen = { ...screen, events: { submit: { from: "submitting", to: "submitting" } } };
const domain = { state: "submitting", actor: "admin", fields: { ready: [false, true] } };

it("同じ有限定義域で反例を再現し、修正後は確認済みになる", () => {
  const result = verifyOperationUnavailable(broken, "submit", domain);
  assert.equal(result.status, "counterexample");
  assert.equal(result.counterexample?.eventId, "submit");
  assert.deepEqual(result.counterexample?.input.fields, { ready: true });
  assert.equal(result.counterexample?.input.state, "submitting");
  assert.equal(result.counterexample?.input.actor, "admin");
  assert.equal(result.counterexample?.expected, "denied");
  assert.equal(result.counterexample?.actual, "allowed");
  assert.deepEqual(result.counterexample?.result, { kind: "selected", to: "submitting" });
  assert.equal(verifyOperationUnavailable(screen, "submit", domain).status, "verified");
});

it("操作可だがNo Matchである入力を操作不可と混同しない", () => {
  const branched = {
    ...broken,
    events: {
      submit: {
        from: "submitting",
        branches: [{ id: "send", when: "fields.send == true", to: "submitting" }],
      },
    },
  };
  const result = verifyOperationUnavailable(branched, "submit", {
    ...domain,
    fields: { ready: [true], send: [false] },
  });
  assert.equal(result.status, "counterexample");
  assert.deepEqual(result.counterexample?.result, { kind: "no-match" });
});

it("選択したBranch IDと遷移先も反例に含める", () => {
  const branched = {
    ...broken,
    events: { submit: { from: "submitting", branches: [{ id: "send", otherwise: true, to: "submitting" }] } },
  };
  const result = verifyOperationUnavailable(branched, "submit", { ...domain, fields: { ready: [true] } });
  assert.deepEqual(result.counterexample?.result, { kind: "selected", branch: "send", to: "submitting" });
});

it("操作可否の判定不能を確認済みとしない", () => {
  const result = verifyOperationUnavailable(broken, "submit", {
    state: "submitting",
    fields: { ready: [true] },
  });
  assert.equal(result.status, "inconclusive");
  assert.deepEqual(result.inconclusiveExample?.result, {
    kind: "inconclusive",
    reason: "missing-input",
    reference: "actor",
  });
  const missing = verifyOperationUnavailable(broken, "submit", { ...domain, fields: {} });
  assert.equal(missing.status, "inconclusive");
  assert.equal(missing.inconclusiveExample?.result.reason, "missing-input");
});

it("探索上限では既知の反例は保持し、反例なしでも確認済みとしない", () => {
  const partial = verifyOperationUnavailable(broken, "submit", { ...domain, maxInputs: 1 });
  assert.equal(partial.status, "inconclusive");
  assert.equal(partial.exhaustive, false);
  assert.equal(partial.totalInputs, "2");
  assert.equal(partial.evaluatedInputs, 1);
  const found = verifyOperationUnavailable(broken, "submit", {
    ...domain,
    fields: { ready: [true, false] },
    maxInputs: 1,
  });
  assert.equal(found.status, "counterexample");
  assert.equal(found.exhaustive, false);
});

it("存在しないEventや状態、不正な定義域を確認済みとしない", () => {
  assert.throws(() => verifyOperationUnavailable(screen, "missing", domain));
  assert.throws(() => verifyOperationUnavailable(screen, "submit", { ...domain, state: "submtting" }));
  assert.throws(() => verifyOperationUnavailable(screen, "submit", { ...domain, fields: { ready: [] } }));
});
