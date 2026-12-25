import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
function check(source: string) {
  const seen = new Set<string>();
  let errors = 0;
  for (const line of source.split("\n")) {
    if (!line) continue;
    const parts = line.split(" ");
    if (parts[0] === "screen") {
      seen.clear();
      continue;
    }
    if (
      parts.length !== 9 ||
      parts[0] !== "input" ||
      parts[2] !== "editing" ||
      parts[3] !== "->" ||
      parts[4] !== "applied" ||
      parts[5] !== "when" ||
      parts[7] !== "!=" ||
      parts[8] !== "0"
    )
      errors++;
    if (seen.has(parts[1])) errors++;
    seen.add(parts[1]);
  }
  return errors;
}
const data = readFileSync(process.argv[2], "utf8");
const times: number[] = [];
for (let i = 0; i < 40; i++) {
  const start = performance.now();
  const errors = check(data);
  const ms = performance.now() - start;
  if (errors !== Number(process.argv[3])) throw Error("wrong count " + errors);
  if (i >= 9) times.push(ms);
}
console.log("median_ms", times.sort((a, b) => a - b)[15]);
