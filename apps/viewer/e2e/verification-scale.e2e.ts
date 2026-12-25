import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";

test("180画面からキーボードで検索し操作検証に移る", async ({ page }) => {
  const sample = readFileSync(
    new URL("../../../examples/yabane/exchange.screen.yaml", import.meta.url),
    "utf8",
  );
  const files = Array.from({ length: 180 }, (_, i) => "sample-" + i + ".screen.yaml");
  let reads = 0;
  await page.route("**/specs/**", async (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop() ?? "";
    if (name.endsWith("manifest.json")) return route.fulfill({ json: name === "manifest.json" ? files : [] });
    const id = files.indexOf(name);
    if (id < 0) return route.abort();
    reads++;
    await route.fulfill({
      body: sample.replace("yabane-exchange", "sample-" + id).replace("CSV取り込み", "比較画面 " + id),
      contentType: "text/plain",
    });
  });
  await page.goto("/?screen=sample-0");
  const search = page.getByRole("searchbox", { name: "画面を検索" });
  await expect(search).toBeVisible();
  expect(reads).toBe(files.length);
  const elapsed = () => page.evaluate(() => performance.now());
  const ready = await elapsed();
  await search.fill("sample-179");
  const match = page.locator(".nav-group button");
  await expect(match).toHaveCount(1);
  const filtered = await elapsed();
  await match.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: /比較画面 179/ })).toBeVisible();
  const tab = page.getByRole("tab", { name: "操作検証" });
  await tab.press("Enter");
  const run = page.getByRole("button", { name: "検証する" });
  await expect(run).toBeVisible();
  const opened = await elapsed();
  await run.press("Enter");
  await expect(page.locator(".verdict")).toHaveText("判定不能");
  const checked = await elapsed();
  console.log({ ready, search: filtered - ready, open: opened - filtered, verify: checked - opened, reads });
});
