// The Viewer and evaluation probes still read the two fenced examples.
// Check by default, and update only these examples on explicit request.
import { readFileSync, writeFileSync } from "node:fs";
const root = new URL("../../", import.meta.url);
const document = new URL("docs/domain/composition-syntax.md", root);
const before = readFileSync(document, "utf8");
let after = before.replaceAll("\r\n", "\n");
const sources = new Map([
  ["Exchange", "exchange"],
  ["Weekly", "weekly"],
]);
for (const [id, file] of sources) {
  const path = "examples/yabane/screens/" + file + ".screen";
  const source = readFileSync(new URL(path, root), "utf8").replaceAll("\r\n", "\n");
  if (!source.startsWith("screen " + id + " ") || !source.endsWith("\n") || source.includes("```"))
    throw new Error("Invalid source: " + path);
  const blocks = [...after.matchAll(/^```text\n(screen (\w+) [\s\S]*?\n)```$/gm)].filter((m) => m[2] === id);
  if (blocks.length !== 1) throw new Error("Expected exactly one example for " + id);
  const block = blocks[0];
  const start = block.index + "```text\n".length;
  after = after.slice(0, start) + source + after.slice(start + block[1].length);
}
if (before.includes("\r\n")) after = after.replaceAll("\n", "\r\n");
if (before !== after) {
  if (process.argv[2] !== "--write")
    throw new Error("Stale examples. Run node experiments/m34-2-composition/sync.mjs --write");
  writeFileSync(document, after);
}
