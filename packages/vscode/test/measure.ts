import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ScreenSource, diagnose } from "../src/language.js";

const example = readFileSync(new URL("../../../examples/yabane/weekly.screen.yaml", import.meta.url), "utf8");
const root = mkdtempSync(join(tmpdir(), "screen-spec-"));
try {
  const files = Array.from({ length: 180 }, (_, i) => {
    const file = join(root, i + ".screen.yaml");
    writeFileSync(file, example.replace("yabane-weekly", "weekly-" + i));
    return pathToFileURL(file);
  });
  const load = (uri: string) => readFileSync(new URL(uri), "utf8");
  const start = performance.now();
  const sources = new Map<string, ScreenSource>();
  for (const file of files) {
    const source = new ScreenSource(load(file.href));
    sources.set(file.href, source);
    assert.deepEqual(await diagnose(source, file.href, load), []);
  }
  const initial = performance.now() - start;
  const uri = files[90].href;
  const text = sources.get(uri)!.text.replace("eventId: applyPlan", "eventId: typo");
  const edited = performance.now();
  const source = new ScreenSource(text);
  sources.set(uri, source);
  const results = await diagnose(source, uri, load);
  const change = performance.now() - edited;
  assert.equal(results.length, 1);
  assert.match(results[0].message, /typo/);
  console.log({ screens: sources.size, initialMs: initial, changeMs: change });
} finally {
  rmSync(root, { recursive: true, force: true });
}
