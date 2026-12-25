// Run after cargo build --locked --offline --example check_screen.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const md = read("../../../docs/domain/action-grammar.md");
const screens = new Map(
  md
    .split("```screen\n")
    .slice(1)
    .map((block) => {
      const source = block.split("\n```")[0];
      return [source.split(" ")[1], source];
    }),
);
const cases = JSON.parse(read("../../../experiments/m34-1/handoff.json"));
for (const { name, screen, edits, expected, at } of cases) {
  let input = screens.get(screen);
  for (const [before, after] of edits) {
    assert.equal(input.split(before).length, 2, name);
    input = input.replace(before, () => after);
  }
  const [code, position, line, character] = execFileSync(process.argv[2], { input, encoding: "utf8" })
    .trim()
    .split(" ");
  assert.equal(code, expected, name + " " + [position, line, character]);
  if (code === "accept") assert.equal(position, screen);
  if (at) {
    const bytes = Buffer.from(input);
    assert.ok(bytes.subarray(+position).toString().startsWith(at), name);
    const lines = bytes.subarray(0, +position).toString().split("\n");
    assert.equal(+line, lines.length - 1);
    assert.equal(+character, lines.at(-1).length);
  }
  console.log("ok", name);
}
