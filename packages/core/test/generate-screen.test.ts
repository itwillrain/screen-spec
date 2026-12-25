import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { it } from "vitest";
import { resolveDocument } from "../src/node.js";
import { prepareOperation, type EvaluationScreen } from "../src/evaluate.js";
import { generateScreenModule } from "../src/generate-screen.js";
import { createScreen, type Input, type EventId } from "./fixtures/exchange.generated.js";

const path = fileURLToPath(new URL("../../../examples/yabane/exchange.screen.yaml", import.meta.url));
const { screen } = (await resolveDocument(path)) as { screen: EvaluationScreen };
const types = { candidateTaskCount: "number", replace: "boolean" } as const;

it("生成物は解決済みの画面と一致し、期待値や表示情報を含まない", () => {
  const source = generateScreenModule(screen, types);
  assert.equal(source, readFileSync(new URL("./fixtures/exchange.generated.ts", import.meta.url), "utf8"));
  assert.doesNotMatch(source, /expects|CSV取り込み|layout/);
  assert.equal(generateScreenModule(screen, types), source);
});

it("全イベントで操作可否と遷移を core と照合し、代表例の期待値も独立に確認する", () => {
  const runtime = createScreen();
  const inputs: Input[] = [
    { state: "idle", fields: {} },
    { state: "reading", fields: {} },
    { state: "failed", fields: { candidateTaskCount: 1, replace: false } },
    { state: "preview", fields: {} },
    { state: "preview", fields: { candidateTaskCount: 0, replace: true } },
    { state: "preview", fields: { candidateTaskCount: 1, replace: false } },
    { state: "preview", fields: { candidateTaskCount: 1, replace: true } },
    { state: "preview", fields: { candidateTaskCount: 1 }, externalAvailability: false },
  ];
  for (const id of Object.keys(screen.events!) as EventId[]) {
    const core = prepareOperation(screen, id);
    for (const input of inputs) {
      assert.deepEqual(runtime.available(id, input), core.checkAvailability(input));
      assert.deepEqual(runtime.evaluate(id, input), core.evaluate(input));
    }
  }
  assert.deepEqual(runtime.evaluate("apply", inputs[2]), { kind: "denied", reason: "state" });
  assert.equal(runtime.evaluate("apply", inputs[3]).kind, "inconclusive");
  assert.deepEqual(runtime.available("apply", inputs[4]), { kind: "denied", reason: "enabled" });
  assert.deepEqual(runtime.evaluate("apply", inputs[5]), {
    kind: "selected",
    branch: "append",
    to: "applied",
  });
  assert.deepEqual(runtime.evaluate("apply", inputs[6]), {
    kind: "selected",
    branch: "replace",
    to: "applied",
  });
});

it("型の注入と未知の項目を拒否し、識別子は引用する", () => {
  assert.throws(() => generateScreenModule(screen, { bogus: "number" }), /bogus/);
  assert.throws(() => generateScreenModule(screen, { replace: "bad" as "number" }), /replace/);
  const source = generateScreenModule({ ...screen, states: { 'a"b': {} } });
  assert.ok(source.includes(JSON.stringify('a"b')));
});

it("生成した型は不明な状態、イベント、入力型を拒否する", () => {
  const runtime = createScreen();
  // @ts-expect-error 不明な状態
  const badState: Input = { state: "bogus", fields: {} };
  // @ts-expect-error 画面の件数は数値
  const badCount: Input = { state: "preview", fields: { candidateTaskCount: "1" } };
  // @ts-expect-error 画面に存在しないイベント
  const badEvent: EventId = "bogus";
  assert.equal(runtime.evaluate(badEvent, badState).kind, "inconclusive");
  assert.equal(runtime.evaluate("apply", badCount).kind, "inconclusive");
});

it("visibleWhen を操作可否とは独立に評価し、値の欠落は判定不能にする", () => {
  const runtime = createScreen();
  const check = (fields: Input["fields"]) => runtime.visibleWhen("replace", { state: "preview", fields });
  assert.deepEqual(check({ candidateTaskCount: 0 }), { kind: "known", value: false });
  assert.deepEqual(check({ candidateTaskCount: 1 }), { kind: "known", value: true });
  assert.equal(check({}).kind, "inconclusive");
  assert.deepEqual(runtime.visibleWhen("applyButton", { state: "idle", fields: {} }), {
    kind: "known",
    value: true,
  });
});

it("生成時に未知のイベントとJSONで変質する代入を拒否する", () => {
  assert.throws(() => generateScreenModule(screen, types, { bogus: { kind: "input" } }), /bogus/);
  assert.throws(
    () => generateScreenModule(screen, types, { apply: { kind: "input", set: { count: NaN } } }),
    /Non-finite/,
  );
});

it("M31.5: Yabane の再読込失敗と再試行を独立した期待値で照合する", () => {
  const runtime = createScreen();
  for (const replace of [false, true]) {
    const trace = [
      ["idle", 0, "readFirst", "reading"],
      ["reading", 0, "readSucceeded", "preview"],
      ["preview", 1, "readAgain", "reading"],
      ["reading", 0, "readFailed", "failed"],
      ["failed", 0, "apply", null],
      ["failed", 0, "retryRead", "reading"],
      ["reading", 0, "readSucceeded", "preview"],
      ["preview", 1, "apply", "applied"],
    ] as const;
    for (const [state, candidateTaskCount, event, to] of trace) {
      const input = { state, fields: { candidateTaskCount, replace } };
      const result = runtime.evaluate(event, input);
      assert.deepEqual(result, prepareOperation(screen, event).evaluate(input));
      if (to === null) assert.deepEqual(result, { kind: "denied", reason: "state" });
      else {
        assert.equal(result.kind, "selected");
        assert.equal(result.to, to);
        if (event === "apply") assert.equal(result.branch, replace ? "replace" : "append");
      }
    }
  }
});
