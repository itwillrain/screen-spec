import { chromium } from "@playwright/test";
import { gzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, statSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { cases, fixture, verify } from "./cases.mjs";

const dir = process.argv[2];
const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const elapsed = (fn, count = 11) => {
  const samples = [];
  for (let i = 0; i < count; i++) {
    const start = performance.now();
    fn();
    samples.push(performance.now() - start);
  }
  return +median(samples).toFixed(3);
};
const browser = await chromium.launch();
console.log("browser", browser.version());
try {
  for (const lang of ["rust", "go"]) {
    const pkg = join(dir, lang);
    const name = "screen-compare-" + lang;
    writeFileSync(
      join(pkg, "package.json"),
      JSON.stringify({
        name,
        version: "0.0.0",
        private: true,
        os: ["linux"],
        cpu: ["x64"],
        bin: { screen: "./cli" },
      }),
    );
    execFileSync("npm", ["pack", "--ignore-scripts", "--offline", "--silent"], { cwd: pkg });
    const archive = join(pkg, name + "-0.0.0.tgz");
    const consumer = join(dir, "install-" + lang);
    mkdirSync(consumer);
    writeFileSync(join(consumer, "package.json"), '{"private":true}');
    execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", archive], {
      cwd: consumer,
    });
    const installed = join(consumer, "node_modules", name);
    const cli = join(consumer, "node_modules", ".bin", "screen");
    const invoke = (input) => execFileSync(cli, [], { input, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
    verify(invoke);
    const [source, want] = fixture(300);
    const [large, largeWant] = fixture(54000);
    const wasm = readFileSync(join(installed, "module.wasm"));
    const glue = readFileSync(join(installed, "adapter.js"), "utf8");
    const stats = {
      native: statSync(cli).size,
      wasm: wasm.length,
      glue: Buffer.byteLength(glue),
      gzip: gzipSync(wasm).length + gzipSync(glue).length,
      tar: statSync(archive).size,
    };
    stats.native300 = elapsed(() => assert.equal(invoke(source), want));
    stats.native54000 = elapsed(() => assert.equal(invoke(large), largeWant), 7);
    const cold = [],
      warm = [];
    for (let i = 0; i < 7; i++) {
      const page = await browser.newPage();
      try {
        await page.route("http://localhost/**", (route) =>
          route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
        );
        await page.goto("http://localhost/");
        const result = await page.evaluate(
          async ({ base64, glue, source, cases }) => {
            const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
            const start = performance.now();
            const script = document.createElement("script");
            script.textContent = glue;
            document.head.append(script);
            const compile = await globalThis.loadCompiler(bytes);
            const first = compile(source);
            const elapsed = performance.now() - start;
            const outputs = cases.map(([input]) => compile(input));
            const samples = [];
            for (let n = 0; n < 11; n++) {
              const t = performance.now();
              for (let k = 0; k < 20; k++) if (compile(source) !== first) throw Error("unstable IR");
              samples.push((performance.now() - t) / 20);
            }
            return { first, elapsed, outputs, samples };
          },
          { base64: wasm.toString("base64"), glue, source, cases },
        );
        assert.equal(result.first, want);
        assert.deepEqual(
          result.outputs,
          cases.map(([, expected]) => expected),
        );
        cold.push(result.elapsed);
        warm.push(median(result.samples));
      } finally {
        await page.close();
      }
    }
    stats.first300 = +median(cold).toFixed(3);
    stats.warm300 = +median(warm).toFixed(3);
    console.log("RESULT", lang, JSON.stringify(stats));
  }
} finally {
  await browser.close();
}
