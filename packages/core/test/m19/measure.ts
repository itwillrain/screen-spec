import { readFileSync } from "node:fs";
import { readModel, compile } from "./notation.js";
const formats = ["yaml", "ts", "screen"] as const;
const entries = formats.map((format) => {
  const source = readFileSync(new URL("./cases." + format, import.meta.url), "utf8");
  return { format, source, samples: [] as number[] };
});
function measure({ format, source }: (typeof entries)[number]) {
  const start = performance.now();
  let hits = 0;
  for (let i = 0; i < 500; i++) {
    const step = compile(readModel(format, source));
    const result = step(
      "csv",
      "apply",
      { state: "preview", fields: { count: i % 2 } },
      { kind: "input", fields: {} },
    );
    if (result.kind === (i % 2 ? "transition" : "denied")) hits++;
  }
  if (hits !== 500) throw Error("unexpected operation result");
  return ((performance.now() - start) * 1000) / 500;
}
for (const e of entries) measure(e);
for (let round = 0; round < 9; round++) {
  for (const e of entries) e.samples.push(measure(e));
  entries.push(...entries.splice(0, 1));
}
console.log(process.version, process.platform, process.arch);
for (const { format, source, samples } of entries) {
  const sorted = samples.sort((a, b) => a - b);
  console.log(
    format,
    Buffer.byteLength(source),
    "bytes",
    source.split("\n").filter((s) => s.trim()).length,
    "lines",
    sorted[4].toFixed(2),
    "us",
  );
}
