import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { chromium } from "@playwright/test";
import { build } from "vite";
import { generate } from "./generate.mjs";

async function exercise(browser, code, required) {
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({ content: code });
  const quantity = page.getByLabel("数量");
  const next = page.getByText("確認へ");
  const submit = page.getByText("注文を確定");
  const consent = page.getByLabel("金額同意");
  const route = page.getByLabel("搬入確認");
  const calls = () => page.evaluate(() => window.calls);
  await quantity.waitFor();
  assert.equal(await next.isEnabled(), false);
  for (const bad of ["0", "4", "1.5"]) {
    await quantity.fill(bad);
    assert.equal(await quantity.inputValue(), "2");
    assert.deepEqual(await calls(), []);
  }
  await quantity.fill("3");
  assert.equal((await calls())[0].api, "Store.quote");
  assert.equal((await calls())[0].args[0][0].quantity, 3);
  await page.getByText("見積成功").click();
  await consent.check();
  assert.equal(await next.isEnabled(), !required);
  await route.check();
  assert.equal(await next.isEnabled(), true);
  await quantity.fill("1");
  assert.equal(await next.isEnabled(), false);
  await page.getByText("見積成功").click();
  assert.equal(await consent.isChecked(), false);
  assert.equal(await route.isChecked(), true);
  await consent.check();
  await next.click();
  await submit.click();
  assert.equal(await submit.isEnabled(), false);
  assert.deepEqual(
    (await calls()).map((c) => c.api),
    ["Store.quote", "Store.quote", "Store.createOrder"],
  );
  await page.close();
}

export async function checkForm(cart, optional) {
  const dir = mkdtempSync(join(import.meta.dirname, "../.checkout-"));
  const entry = join(dir, "form.tsx");
  const source = readFileSync(join(import.meta.dirname, "form.tsx"), "utf8");
  async function bundle() {
    const [output] = await build({
      configFile: false,
      root: dir,
      logLevel: "silent",
      define: { "process.env.NODE_ENV": JSON.stringify("production") },
      build: { write: false, lib: { entry, name: "Checkout", formats: ["iife"] }, minify: true },
    });
    return output.output[0].code;
  }
  try {
    writeFileSync(entry, source);
    const file = join(dir, "inputs.generated.ts");
    writeFileSync(file, "// handwritten");
    assert.throws(() => generate(dir, cart), /handwritten/);
    assert.equal(readFileSync(file, "utf8"), "// handwritten");
    rmSync(file);
    const start = performance.now();
    assert.equal(generate(dir, cart), true);
    const elapsed = performance.now() - start;
    assert.equal(generate(dir, structuredClone(cart)), false);
    assert.equal(generate(dir, optional), false);
    const changed = structuredClone(cart);
    changed.models.find((m) => m.name === "CartItem").fields.push({ name: "color", type: "string" });
    assert.equal(generate(dir, changed), true);
    assert.match(readFileSync(file, "utf8"), /"color": string/);
    assert.equal(generate(dir, cart), true);
    const invalid = structuredClone(cart);
    invalid.data.find((f) => f.name === "agreed").type = "string";
    assert.throws(() => generate(dir, invalid), /agreed/);
    assert.equal(readFileSync(entry, "utf8"), source);
    writeFileSync(join(dir, "cart.json"), JSON.stringify(cart));
    const project = join(dir, "tsconfig.json");
    writeFileSync(
      project,
      JSON.stringify({
        compilerOptions: {
          module: "ESNext",
          target: "ES2022",
          moduleResolution: "Bundler",
          jsx: "react-jsx",
          strict: true,
          skipLibCheck: true,
          noEmit: true,
          resolveJsonModule: true,
          types: ["react", "react-dom"],
        },
      }),
    );
    execFileSync(resolve("node_modules/.bin/tsc"), ["-p", project], { stdio: "inherit" });
    const code = await bundle();
    const manual = source.replace(
      /^import type .*inputs\.generated.*$/m,
      "type Item = { id:string; quantity:number; limit:number }; type Inputs = { quantity:number; agreed:boolean; routeChecked:boolean };",
    );
    assert.notEqual(manual, source);
    writeFileSync(entry, manual);
    rmSync(file);
    assert.equal((await bundle()) === code, true, "type generation changed runtime bundle");
    console.log("M39", { generationMs: elapsed, gzipBytes: gzipSync(code).length });
    writeFileSync(entry, source);
    generate(dir, optional);
    writeFileSync(join(dir, "cart.json"), JSON.stringify(optional));
    const browser = await chromium.launch({
      executablePath: process.env.CHROMIUM ?? "/usr/bin/google-chrome",
    });
    try {
      await exercise(browser, code, true);
      await exercise(browser, await bundle(), false);
    } finally {
      await browser.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
