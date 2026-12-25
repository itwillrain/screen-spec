import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import {
  buildComponentUsageGraph,
  compareSpecifications,
  generateScreenModule,
  parseYaml,
  resolveRefs,
  stringifyYaml,
  validateSpec,
} from "@screen-spec/core";
import { createScreenRuntime } from "@screen-spec/core/runtime";
import { workload } from "./workload.mjs";

export function project(count) {
  const local = workload(27);
  const doc = parseYaml(local);
  const shared = stringifyYaml({
    specVersion: "0.1",
    components: { fields: { Apply: doc.screen.fields.applyButton } },
  });
  doc.screen.fields.applyButton = { $ref: "shared.yaml#/components/fields/Apply" };
  const linked = stringifyYaml(doc);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    const id = "sample-" + i;
    const text = (i % 3 === 0 ? linked : local)
      .replace("yabane-exchange", id)
      .replace("CSV取り込み", "比較画面 " + i);
    files.set(id + ".screen.yaml", text);
  }
  return { files, shared };
}

const base = "file:///scale/";
async function revision(files, shared) {
  const load = (uri) => {
    assert.equal(uri, base + "shared.yaml");
    return shared;
  };
  const docs = [{ uri: base + "shared.yaml", document: parseYaml(shared) }];
  const screens = {};
  for (const [name, text] of files) {
    const uri = base + name;
    const result = await validateSpec(text, uri, load);
    assert.deepEqual(result.issues, []);
    assert.deepEqual(result.warnings, []);
    const document = parseYaml(text);
    docs.push({ uri, document });
    const { screen } = await resolveRefs(document, uri, load);
    screens[screen.id] = screen;
  }
  const graph = buildComponentUsageGraph(docs);
  assert.deepEqual(graph.diagnostics, []);
  return { screens, graph };
}

const input = (candidateTaskCount, replace, state = "preview") => ({
  state,
  fields: { candidateTaskCount, replace },
});
export async function checkImpact({ files, shared }) {
  const expected = Array.from({ length: Math.ceil(files.size / 3) }, (_, i) => "sample-" + i * 3).sort();
  const before = await revision(files, shared);
  assert.deepEqual(before.graph.impacts.map((i) => i.screenId).sort(), expected);
  const after = await revision(files, shared.replace("candidateTaskCount != 0", "candidateTaskCount == 1"));
  const ids = Object.keys(before.screens).sort();
  assert.equal(ids.length, files.size);
  const impact = compareSpecifications(
    before,
    after,
    ids.map((screen) => ({ screen, event: "apply", id: screen, input: input(2, false) })),
  );
  assert.deepEqual(
    impact.map((i) => i.screen),
    expected,
  );
  for (const item of impact) {
    assert.equal(item.field, "applyButton");
    assert.equal(item.event, "apply");
    assert.equal(item.severity, "breaking");
    assert.deepEqual(item.components, [base + "shared.yaml#/components/fields/Apply"]);
  }
  const generated = [],
    changed = new Set();
  for (const id of ids) {
    const a = before.screens[id],
      b = after.screens[id];
    if (generateScreenModule(a) !== generateScreenModule(b)) generated.push(id);
    const original = createScreenRuntime(a),
      revised = createScreenRuntime(b);
    for (const event of Object.keys(a.events).filter((key) => key.startsWith("apply"))) {
      for (const replace of [true, false]) {
        const selected = { kind: "selected", branch: replace ? "replace" : "append", to: "applied" };
        const denied = { kind: "denied", reason: "enabled" };
        for (const [data, prior] of [
          [input(0, replace), denied],
          [input(1, replace), selected],
          [input(2, replace), selected],
          [input(2, replace, "failed"), { kind: "denied", reason: "state" }],
        ]) {
          const left = original.evaluate(event, data),
            right = revised.evaluate(event, data);
          const restricted =
            event === "apply" &&
            expected.includes(id) &&
            data.state === "preview" &&
            data.fields.candidateTaskCount === 2;
          assert.deepEqual(left, prior);
          assert.deepEqual(right, restricted ? denied : prior);
          if (!isDeepStrictEqual(left, right)) changed.add(id);
        }
      }
    }
  }
  assert.deepEqual(generated, expected);
  assert.deepEqual([...changed], expected);
  return generated;
}
