import assert from "node:assert/strict";
import { mkdtempSync, rmSync, cpSync, writeFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { preview } from "vite";
import { generate, summary, trial } from "../experiments/dsl-review/benchmark.mjs";
import { compile, prepareScreens } from "../experiments/dsl-review/compile.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const base = process.env.VIEWER_BASE ?? "/";
const dir = mkdtempSync(resolve(tmpdir(), "viewer-check-"));
const out = resolve(dir, "dist");
async function check(browser, url, width) {
  const context = await browser.newContext({ viewport: { width, height: 800 } });
  try {
    const page = await context.newPage();
    const errors = [],
      files = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (request) => {
      if (request.url().includes("/specs/dsl/")) files.push(request.url().split("/").pop());
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const click = (name) => button(name).click({ timeout: 4000 });
    await page.goto(url);
    await expect(page.locator("table.fields").getByText("yabane-exchange", { exact: true })).toHaveCount(1);
    for (const id of ["yabane-exchange", "yabane-weekly"])
      await expect(page.locator('[data-nav-id="' + id + '"]')).toHaveCount(1);
    await click("yabane-exchange");
    await expect(page.locator(".dsl-review h1")).toHaveText("CSV取り込み");
    assert.deepEqual(files, ["first.json"]);
    for (const label of ["Aを読込", "Bを再読込", "B成功（2件）", "A失敗（遅延）"]) await click(label);
    await expect(page.locator(".dsl-review [role=status]")).toContainText("Aの遅延失敗を拒否");
    await click("計画に反映の定義");
    await expect(page.getByRole("dialog")).toContainText("exchange.screen");
    const direct = page.url();
    await page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (value) => {
            document.body.dataset.copied = value;
          },
        },
      }),
    );
    await click("定義のURLをコピー");
    await expect(page.locator("body")).toHaveAttribute("data-copied", direct);
    await click("理由に戻る");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(button("計画に反映の定義")).toBeFocused();
    await click("計画に反映");
    await click("全手順を再生");
    await expect(page.locator(".timeline")).toContainText("受理 updatePlan");
    await click("変更前後で全手順を比較");
    await expect(page.locator(".revision")).toContainText("表示値に差はありません");
    await click("従来の仕様を開く（YAML）");
    await expect(page.getByRole("tab").first()).toBeVisible();
    await page.goBack();
    await expect(button("Aを読込")).toBeVisible();
    await page.goto(direct);
    await expect(page.getByRole("dialog")).toHaveAccessibleDescription(/button applyButton/);
    await page.keyboard.press("Escape");
    await page.goto(url + "?screen=yabane-weekly&tab=fields&field=weeklyRate");
    await expect(page.getByRole("tab").first()).toBeVisible();
    await expect(page.locator("#field-detail-title")).toBeVisible();
    await page.keyboard.press("Escape");
    await click("DSLで操作を確認");
    await click("期間内に戻す");
    await click("0を入力");
    await click("全手順を再生");
    await expect(page.locator(".timeline")).toContainText("2手を再生");
    await click("変更前後で全手順を比較");
    await expect(page.locator(".point")).toContainText("70%");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "overflow");
    await page.route("**/specs/manifest.json", (route) => route.fulfill({ json: [] }));
    await page.goto(url + "?screen=yabane-exchange");
    await expect(button("Aを読込")).toBeVisible();
    await expect(button("従来の仕様を開く（YAML）")).toHaveCount(0);
    await page.unroute("**/specs/manifest.json");
    await page.route("**/dsl/first.json", (route) => route.fulfill({ status: 503 }));
    await page.reload();
    await expect(page.getByText(/DSLの索引を読み込めません/)).toBeVisible();
    await expect(page.getByRole("tab").first()).toBeVisible();
    assert.deepEqual(errors, []);
    console.log("PASS Viewer", width);
  } finally {
    await context.close();
  }
}
async function main() {
  cpSync(resolve(root, "dist"), out, { recursive: true });
  const server = await preview({
    configFile: false,
    base,
    root,
    build: { outDir: out },
    preview: { host: "127.0.0.1", port: 4187 },
  });
  try {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
      const url = server.resolvedUrls.local[0];
      for (const width of [1280, 320]) await check(browser, url, width);
      if (process.argv.includes("--scale")) await scale(browser, url);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}
try {
  await main();
} finally {
  rmSync(dir, { recursive: true, force: true });
}

async function scale(browser, url) {
  const specs = resolve(out, "specs");
  for (const file of ["manifest", "component-manifest", "test-data-manifest"])
    writeFileSync(resolve(specs, file + ".json"), "[]");
  const examples = prepareScreens(dir);
  for (const size of [180, 300]) {
    generate(size, examples, compile, dir, out);
    rmSync(resolve(specs, "dsl"), { recursive: true, force: true });
    renameSync(resolve(out, String(size)), resolve(specs, "dsl"));
    const rows = [];
    for (let i = 0; i < 12; i++) {
      const row = await trial(browser, url, size, "viewer");
      rows.push(row);
      console.log(JSON.stringify(row));
    }
    console.log("summary", size, JSON.stringify(summary(rows)));
  }
}
