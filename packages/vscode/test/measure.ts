import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DslService } from "../src/dsl.js";

const service = new DslService(fileURLToPath(new URL("../dist", import.meta.url)));
const examples = ["weekly", "exchange"].map((name) =>
  readFileSync(new URL("../../../examples/yabane/screens/" + name + ".screen", import.meta.url), "utf8"),
);
const size = Number(process.argv[2] ?? 180);
assert.ok(size === 180 || size === 300, "expected 180 or 300 screens");
const docs = Array.from({ length: size }, (_, index) => ({
  version: 1,
  text: examples[index % 2].replace(/^screen (\w+)/, "$&" + index),
  getText() {
    return this.text;
  },
}));
try {
  const start = performance.now();
  for (const doc of docs) {
    const source = await service.source(doc);
    assert.equal(source.issue, undefined);
    const prefix = doc.text.includes("bind cell.") ? "bind cell." : "importCsv.received.";
    const offset = doc.text.indexOf(prefix) + prefix.length;
    assert.ok(source.definition(offset));
  }
  const initialMs = performance.now() - start;
  const doc = docs[90],
    original = doc.text;
  const edited = performance.now();
  doc.text = original.replace("cell.override", "cell.wrong");
  doc.version++;
  const broken = await service.source(doc);
  assert.equal(broken.issue?.code, "not-draft");
  assert.deepEqual(broken.completions(doc.text.indexOf("wrong")), ["override"]);
  const changeMs = performance.now() - edited;
  doc.text = original;
  doc.version++;
  const restored = await service.source(doc);
  assert.equal(restored.issue, undefined);
  assert.equal(
    restored.definition(original.indexOf("cell.override") + 5)?.start,
    original.indexOf("override: percent"),
  );
  console.log(
    JSON.stringify({ screens: size, initialMs, changeMs, repairMs: performance.now() - edited - changeMs }),
  );
} finally {
  service.dispose();
}
