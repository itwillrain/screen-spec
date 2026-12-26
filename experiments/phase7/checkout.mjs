import { compareIr, verifyIr } from "@screen-spec/core";

const next = { send: "CartBody.next" };
const submit = { send: "Review.submit" };
const agree = { send: "CartBody.consent", input: { value: true } };
const quote = (request, id, total) => ({ request, reply: { kind: "success", result: { id, total } } });
const price = [{ send: "CartBody.retry" }, quote(0, "A", 1200), agree];
const ready = [...price, { send: "CartBody.route", input: { value: true } }];
const order = [...ready, next, submit];
const failed = { request: 5, reply: { kind: "failure" } };
const changed = { request: 5, reply: { kind: "failure", code: "PRICE_CHANGED" } };
const unknown = { request: 5, reply: { kind: "unknown" } };
const success = (request) => ({ request, reply: { kind: "success", result: {} } });
const quantity = { send: "CartBody.item.quantity", input: { key: ["chair"], value: 3 } };

// Each path has its own oracle. No expectation is read from generated IR.
const blocked = (trace) => !trace.at(-1).accepted;
const complete = (trace) => trace.every((s) => s.accepted) && trace.at(-1).state === "completed";
const renewed = (trace) =>
  complete(trace) && trace[6].data.routeChecked === true && trace[6].data.agreed === false;
export const paths = {
  R1: [[...price, next], blocked],
  R3: [[...ready, quantity, quote(4, "B", 1800), next], blocked],
  P1: [[...order, changed, quote(6, "B", 1800), next], blocked],
  P2: [[...order, failed, next], blocked],
  U1: [[...order, unknown, next], blocked],
  U2: [[...order, submit], blocked],
  empty: [[...ready, next], blocked],
  declined: [[...order, failed], (t) => t.at(-1).state === "ready" && !t.at(-1).data.agreed],
  quantityRecovery: [
    [...ready, quantity, quote(4, "B", 1800), agree, next, submit, success(8)],
    (t) => complete(t) && t[5].data.routeChecked === true && t[5].data.agreed === false,
  ],
  cancel: [[...ready, next, { send: "Review.back" }, next, submit, success(7)], complete],
  reconsent: [[...order, changed, quote(6, "B", 1800), agree, next, submit, success(10)], renewed],
  retry: [[...order, failed, agree, next, submit, success(9)], renewed],
};
const buttons = [next, submit, { send: "Review.back" }];

export function inspect(baseline, ir, initial, id) {
  const [steps, expect] = paths[id];
  const domain = { initial: id === "empty" ? { items: [] } : initial, steps: steps.map((step) => [step]) };
  const report = verifyIr(ir, {
    ...domain,
    check(trace) {
      const last = trace.at(-1);
      if (id === "P1" && trace.length === 7) return last.requests.includes("Store.quote");
      if (trace.length === steps.length) return expect(trace);
      return last.accepted ? undefined : false;
    },
  });
  if (report.status !== "counterexample") return report;
  const diff = compareIr(baseline, ir, { ...domain, steps: domain.steps.slice(0, report.trace.length) });
  return {
    ...report,
    initial: domain.initial,
    firstChange: diff.status === "changed" ? diff.path.length : null,
  };
}
export function viewerPlan({ initial, trace }) {
  return {
    initial,
    observe: ["CartBody.consent", "CartBody.route", "Review.submit"],
    steps: trace.map(({ step }) =>
      step.send ? { send: step.send, ...step.input } : { respond: step.request + 1, response: step.reply },
    ),
  };
}

// Vary the outcome, then probe all three navigation/submit buttons twice.
// The pending state is also checked before accepting an external result.
export function explore(ir, initial, limit = 10000) {
  const states = new Set();
  const report = verifyIr(ir, {
    initial,
    limit,
    steps: [...order.map((s) => [s]), [failed, changed, unknown, success(5), submit], buttons, buttons],
    check(trace) {
      const last = trace.at(-1);
      states.add(last.state);
      if (trace.length < 6) return last.accepted;
      const orders = trace.flatMap((t) => t.requests).filter((r) => r === "Store.createOrder");
      if (orders.length !== 1) return false;
      if (trace.length === 6) return last.state === "ordering";
      const response = trace[6].step.reply;
      const state = response
        ? { success: "completed", unknown: "checking", failure: "ready" }[response.kind]
        : "ordering";
      if (last.state !== state || last.data.routeChecked !== true) return false;
      if (response?.kind === "failure" && last.data.agreed !== false) return false;
      return trace.length === 7 && response ? last.accepted : !last.accepted;
    },
  });
  return { ...report, states: [...states].sort() };
}
