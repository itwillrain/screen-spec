import { chromium, expect } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const width of [320, 1100]) {
    for (const mode of ["design", "viewer", "compare"]) {
      const page = await browser.newPage({ viewport: { width, height: 810 } });
      const errors = [];
      page.on("pageerror", (err) => (console.error(err.message), errors.push(err.message)));
      page.on("request", (r) => {
        if (/^https?:/.test(r.url())) errors.push(r.url());
      });
      const path = resolve(process.argv[2], "forms-" + mode + ".html");
      const offline = await browser.newPage({ javaScriptEnabled: false, viewport: { width, height: 810 } });
      await offline.goto(pathToFileURL(path).href);
      await expect(offline.locator("main")).toBeVisible({ timeout: 1000 });
      await expect(offline.locator("main")).toContainText(mode === "design" ? "見積ID" : "1,800円");
      if (mode === "compare") await expect(offline.locator("mark")).toHaveCount(2);
      expect(await offline.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await offline.close();
      const html = readFileSync(path, "utf8");
      if (mode !== "compare") expect(html).not.toContain("keep.screen");
      await page.goto(pathToFileURL(path).href);
      const click = (name) => page.getByRole("button", { name, exact: true }).click({ timeout: 2000 });
      const fits = async () =>
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      if (mode !== "compare") {
        await expect(page.getByText(/両方にチェックして/)).toHaveCount(0);
        await click("レビューを開始");
        await expect(page.getByText(/両方にチェックして/)).toBeVisible();
      }
      if (mode !== "design") {
        const panels = page.locator("article");
        await expect(panels).toHaveCount(mode === "compare" ? 2 : 1);
        for (let i = 1; i <= 8; i++) {
          await click("次へ");
          await expect(panels.first().locator("dd")).toHaveText(
            [
              ["非表示", "非表示", "未確認", "不可"],
              ["1,200円", "オフ", "未確認", "不可"],
              ["1,200円", "オン", "未確認", "不可"],
              ["1,200円", "オン", "確認済み", "可能"],
              ["非表示", "非表示", "確認済み", "不可"],
              ["1,800円", "オフ", "確認済み", "不可"],
              ["1,800円", "オン", "確認済み", "可能"],
              ["非表示", "非表示", "非表示", "非表示"],
            ][i - 1],
          );
          if (mode === "compare")
            expect(await panels.last().locator("dd").allTextContents()).toEqual(
              i === 6
                ? ["1,800円", "オン", "確認済み", "可能"]
                : await panels.first().locator("dd").allTextContents(),
            );
          if (i === 6) {
            const btn = panels.first().getByRole("button", { name: "金額への同意の定義" });
            await btn.click();
            await expect(page.locator("#definition")).toContainText("checkbox consent");
            await page.keyboard.press("Escape");
            await expect(btn).toBeFocused();
            await panels.first().getByRole("button", { name: "再計算の定義" }).click();
            await expect(page.locator("#definition")).toContainText("action recalculate");
            await page.keyboard.press("Escape");
            await fits();
          }
        }
        if (mode === "compare") {
          await click("最初の差へ");
          await expect(panels.first().locator("dd").first()).toHaveText("1,800円");
        }
      } else await expect(page.getByText(/金額への同意をオフにする/)).toBeVisible();
      if (mode !== "compare") {
        await page.getByLabel("回答と根拠").fill("動作確認");
        await click("回答を確定");
        await expect(page.getByRole("status")).toContainText("秒");
      }
      await fits();
      expect(errors).toEqual([]);
      await page.close();
      console.log(mode, width, "OK");
    }
  }
} finally {
  await browser.close();
}
