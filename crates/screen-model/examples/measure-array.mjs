// Build @screen-spec/core first. Same edit/read workload as measure.rs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bindArray } from "../../../packages/core/dist/array-runtime.js";

const ir = JSON.parse(readFileSync(new URL("../tests/weekly.generated.json", import.meta.url), "utf8"));
for (const [members, weeks] of [
  [2, 2],
  [100, 8],
  [1000, 8],
]) {
  const count = members * weeks;
  const records = Array.from({ length: count }, (_, i) => ({
    member: String(Math.floor(i / weeks)),
    week: String(i % weeks),
    standard: 80,
    inPeriod: true,
  }));
  const table = bindArray(ir, records);
  const key = [String(members - 1), String(weeks - 1)];
  const samples = [];
  for (let batch = 0; batch < 10; batch++) {
    const start = process.hrtime.bigint();
    for (let i = 0; i < 10_000; i++) {
      table.edit(key, i % 2 === 0 ? 0 : "");
      assert.equal(table.get(key, "effective"), i % 2 === 0 ? 0 : 80);
    }
    if (batch > 0) samples.push(Number(process.hrtime.bigint() - start) / 10_000);
  }
  assert.equal(table.applied(key), undefined);
  assert.equal(table.get(["0", "0"], "override"), undefined);
  console.log("cells=%d edit_read_ns=%d", count, Math.round(samples.sort((a, b) => a - b)[4]));
}
