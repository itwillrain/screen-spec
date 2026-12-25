import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { resolve } from "node:path";
import { build } from "vite";
import { chromium, expect } from "@playwright/test";

async function bundle(file, external = []) {
  const [output] = await build({
    configFile: false,
    logLevel: "error",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      write: false,
      minify: "oxc",
      lib: { entry: resolve("apps/viewer/examples", file), name: "Demo", formats: ["iife"] },
      rolldownOptions: { external, output: { globals: { react: "React" } } },
    },
  });
  assert.equal(output.output.length, 1);
  const code = output.output[0].code;
  console.log(file, Buffer.byteLength(code), "bytes", gzipSync(code).length, "gzip bytes");
  return code;
}
await bundle("screen-hooks.ts", ["react"]);
const code = await bundle("browser.mjs");
const browser = await chromium.launch({ channel: process.env.REPLAY_CHANNEL });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addScriptTag({ content: code });
  const button = (name) => page.getByRole("button", { name });
  const read = button("CSVを読み込む");
  const apply = button("計画に反映");
  const status = page.locator("body > p");
  const twice = (locator) =>
    locator.evaluate((el) => {
      el.click();
      el.click();
    });
  await expect(read).toBeEnabled();
  await twice(read);
  await expect(read).toBeDisabled();
  await expect(status).toHaveText("reads 1");
  await button("失敗").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(apply).toBeDisabled();
  await read.click();
  await expect(status).toHaveText("reads 2");
  await button("成功").click();
  await expect(page.locator("output")).toHaveText("1件");
  await expect(page.getByRole("alert")).toHaveCount(0);
  const renders = () => page.locator("body").getAttribute("data-renders");
  const before = await renders();
  assert.equal(before, "2");
  const replace = page.getByRole("checkbox");
  await replace.check();
  await expect(replace).toBeChecked();
  await twice(apply);
  await expect(apply).toBeDisabled();
  await expect(status).toHaveText("reads 2 replace 設計");
  assert.equal(await renders(), before);
  assert.deepEqual(errors, []);
  console.log("double click, failure, retry, replace passed. Unrelated count commits: 0");
} finally {
  await browser.close();
}
