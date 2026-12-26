import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { compile } from "../ir-verification/compile.mjs";
import { deliveryChange, edit } from "../ir-verification/delivery.mjs";

export function sourceFor(mode) {
  assert.ok(["csv", "cart", "keep"].includes(mode));
  if (mode !== "csv") {
    const { source } = deliveryChange();
    return mode === "cart"
      ? source
      : edit(source, "agreed = false\n    call Store.quote", "call Store.quote");
  }
  const file = "examples/yabane/screens/exchange.screen";
  if (existsSync(file)) return readFileSync(file, "utf8").replaceAll("\r\n", "\n").trimEnd();
  // Versions before #207 only have the composed screen in the design note.
  const doc = readFileSync("docs/domain/composition-syntax.md", "utf8").replaceAll("\r\n", "\n");
  const [match, ...others] = doc.matchAll(/^```text\n(screen Exchange [\s\S]*?)\n```/gm);
  assert.ok(match && others.length === 0, "Expected one Exchange screen");
  return match[1];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, format = "trace"] = process.argv.slice(2);
  const source = sourceFor(mode);
  if (format === "source") console.log(source);
  else {
    assert.ok(["viewer", "trace"].includes(format));
    const { toViewerIr } = await import("../../packages/core/src/viewer-ir.ts");
    const viewer = toViewerIr(compile(source));
    const plan = JSON.parse(
      readFileSync(
        new URL(mode === "csv" ? "./trace-csv.json" : "./trace-cart.json", import.meta.url),
        "utf8",
      ),
    );
    const lines = source.split("\n");
    for (const id of plan.observe) {
      const item = viewer.items.find((v) => v.id === id);
      assert.ok(item && Number.isInteger(item.line), "Missing definition: " + id);
      const declaration = lines[item.line - 1]?.trim().split(/\s+/);
      assert.equal(declaration?.[1], id.split(".").at(-1), "Wrong source line: " + id);
    }
    if (format === "viewer") console.log(JSON.stringify(viewer));
    else {
      const { replayScreen } = await import("../../packages/core/src/screen-replay.ts");
      console.log(JSON.stringify(replayScreen(viewer, plan)));
    }
  }
}
