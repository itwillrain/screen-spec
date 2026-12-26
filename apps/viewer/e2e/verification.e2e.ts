import { legacyReview } from "./compatibility";
import { expect, test } from "@playwright/test";

test("キーボードで反例を絞り込み、根拠と復帰手順をたどる", async ({ page }) => {
  await legacyReview(page);
  await page.goto("/?screen=yabane-exchange&tab=states&event=apply");
  const event = page.locator('[data-event-id="apply"]');
  await event.getByRole("button", { name: "この操作を検証" }).press("Enter");
  await expect(page.getByRole("combobox", { name: "イベント", exact: true })).toHaveValue("apply");
  const run = page.getByRole("button", { name: "検証する" });
  await run.press("Enter");
  await expect(page.getByText("すべて操作不可")).toBeVisible();
  await page.getByText("候補あり・なし").press("Enter");
  await run.press("Enter");
  await page.getByText("反例を再生").press("Enter");
  await expect(page.locator(".chosen")).toContainText("append");
  await page.getByText("この入力だけで試す").click();
  const input = page.getByLabel("入力条件（JSON）");
  await input.fill((await input.inputValue()).replace("false", "true"));
  await run.press("Enter");
  await page.getByText("反例を再生").click();
  await expect(page.locator(".chosen")).toContainText("replace");
  await input.fill("{");
  await expect(page.getByText("反例あり")).toHaveCount(0);
  await run.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByText(/復帰経路・反例の再生/).press("Enter");
  const next = page.getByRole("button", { name: "次の操作" });
  await next.press("Enter");
  await next.press("Enter");
  await expect(page.getByRole("heading", { name: /復帰手順.*read/ })).toBeVisible();
  await page.getByRole("button", { name: /計画に反映/ }).click();
  await expect(page).toHaveURL(/field=applyButton/);
  await expect(page.getByRole("tab", { name: "項目", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("モバイルで操作検証がはみ出さず、記録の読込失敗時に前の結果を消す", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await legacyReview(page);
  await page.goto("/?screen=yabane-exchange&tab=verify&event=apply");
  await page.getByText(/復帰経路・反例の再生/).click();
  await expect(page.getByRole("button", { name: "次の操作" })).toBeVisible();
  await page
    .locator(".verify input[type=file]")
    .setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("button", { name: "次の操作" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
