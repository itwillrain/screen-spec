import { readFileSync } from "node:fs";
import { compareIr } from "../../packages/core/src/verify-ir.ts";

const [before, after, plans] = process.argv.slice(2);
if (!plans) throw new Error("Usage: node --import tsx compare.mjs before.json after.json plans.json");
const load = (path) => JSON.parse(readFileSync(path, "utf8"));
const left = load(before),
  right = load(after);
const cases = load(plans);
if (!Array.isArray(cases) || !cases.length) throw new Error("Expected a nonempty array of named plans");
const names = new Set();
const results = cases.map(({ name, steps = [], initial, limit }) => {
  if (typeof name !== "string" || !name.trim() || names.has(name))
    throw new Error("Expected unique case names");
  names.add(name);
  return { name, ...compareIr(left, right, { steps, initial, limit }) };
});
console.log(JSON.stringify({ before, after, results }, null, 2));
if (results.some((r) => r.status === "inconclusive")) process.exitCode = 4;
else if (results.some((r) => r.status === "changed")) process.exitCode = 3;
