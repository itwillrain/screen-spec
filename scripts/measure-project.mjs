import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { generateScreenModule, parseYaml, resolveRefs } from "@screen-spec/core";
import { ScreenSource, diagnose } from "../packages/vscode/src/language.ts";
import { project, checkImpact } from "./project-scale.mjs";

const count = Number(process.argv[2]);
assert.ok([180, 300].includes(count), "Specify 180 or 300 screens");
const sample = project(count);
if (process.argv[3] === "impact") {
  const changed = await checkImpact(sample);
  console.log(JSON.stringify({ count, changed: changed.length }));
} else {
  const dir = mkdtempSync(join(tmpdir(), "screen-spec-scale-"));
  try {
    const load = (uri) => readFileSync(new URL(uri), "utf8");
    writeFileSync(join(dir, "shared.yaml"), sample.shared);
    const urls = [];
    for (const [name, text] of sample.files) {
      const file = join(dir, name);
      writeFileSync(file, text);
      urls.push(pathToFileURL(file).href);
    }
    const cache = new Map();
    const start = performance.now();
    for (const uri of urls) {
      const source = new ScreenSource(load(uri));
      cache.set(uri, source);
      assert.deepEqual(await diagnose(source, uri, load), []);
    }
    const initial = performance.now() - start;
    const uri = urls.at(-1);
    const text = cache.get(uri).text;
    const fault = text.replace("eventId: apply27", "eventId: typo");
    const corrected = text.replace(
      "eventId: apply27\n      enabledWhen: fields.candidateTaskCount != 0",
      "eventId: apply27\n      enabledWhen: fields.candidateTaskCount == 1",
    );
    assert.notEqual(corrected, text);
    const times = [];
    for (let i = 0; i < 10; i++) {
      const t0 = performance.now();
      const bad = new ScreenSource(fault);
      cache.set(uri, bad);
      const issues = await diagnose(bad, uri, load);
      const t1 = performance.now();
      assert.equal(issues.length, 1);
      assert.match(issues[0].message, /typo/);
      const t2 = performance.now();
      const good = new ScreenSource(corrected);
      cache.set(uri, good);
      const result = await diagnose(good, uri, load);
      const t3 = performance.now();
      assert.deepEqual(result, []);
      const t4 = performance.now();
      const { screen } = await resolveRefs(parseYaml(good.text), uri, load);
      const output = generateScreenModule(screen);
      const t5 = performance.now();
      assert.equal(screen.fields.applyButton27.enabledWhen, "fields.candidateTaskCount == 1");
      assert.match(output, /fields\.candidateTaskCount == 1/);
      if (i > 0) times.push({ diagnose: t1 - t0, recheck: t3 - t2, generate: t5 - t4 });
    }
    const median = (key) => times.map((row) => row[key]).sort((a, b) => a - b)[4];
    console.log(
      JSON.stringify({
        count,
        initial,
        diagnose: median("diagnose"),
        recheck: median("recheck"),
        generate: median("generate"),
        rssMiB: process.resourceUsage().maxRSS / 1024,
        node: process.version,
        platform: process.platform,
        arch: process.arch,
      }),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
