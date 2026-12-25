// node --import tsx apps/viewer/examples/measure-exchange.ts
import assert from "node:assert/strict";
import { createScreen, type Input } from "../../../packages/core/test/fixtures/exchange.generated.js";
import { createExchange } from "./exchange.js";

const runtime = createScreen();
const inputs: Input[] = [false, true].map((replace) => ({
  state: "preview",
  fields: { candidateTaskCount: 1, replace },
}));

// 比較専用。観測値が揃った preview の正常系に限定する。
function handwritten({ state, fields }: Input) {
  if (state !== "preview" || !fields.candidateTaskCount) return undefined;
  return { kind: "selected", branch: fields.replace ? "replace" : "append", to: "applied" };
}

function measure(label: string, operation: (index: number) => boolean) {
  function run(n: number) {
    let matches = 0;
    const start = performance.now();
    for (let i = 0; i < n; i++) if (operation(i % 2)) matches++;
    const elapsed = performance.now() - start;
    assert.equal(matches, n / 2);
    return (elapsed * 1000) / n;
  }
  run(10000);
  const samples = Array.from({ length: 9 }, () => run(100000));
  console.log(label, samples.sort((a, b) => a - b)[4].toFixed(3), "µs");
}

for (const input of inputs) assert.deepEqual(runtime.evaluate("apply", input), handwritten(input));
measure("handwritten", (i) => handwritten(inputs[i])?.branch === "replace");
measure("runtime", (i) => {
  const result = runtime.evaluate("apply", inputs[i]);
  return result.kind === "selected" && result.branch === "replace";
});

const store = createExchange({ read: async () => ["画面設計"], apply: () => {} });
await store.read();
const unsubscribe = store.subscribe(() => store.snapshot());
measure("toggle + notify", (i) => {
  store.setReplace(i === 0);
  return store.snapshot().replace;
});
unsubscribe();
