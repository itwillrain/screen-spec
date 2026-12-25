import { expect, test } from "@playwright/test";

test.use({ hasTouch: true });

// Effective CSS viewports of a 1280 × 900 window at 200% and 400%.
for (const [width, height] of [
  [640, 450],
  [320, 225],
  [320, 640],
] as const) {
  test(`${width}×${height}で画面一覧の末尾までフォーカスが見え、Escで開閉ボタンに戻る`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?screen=user-list");
    const toggle = page.locator(".nav-toggle");
    await toggle.tap();
    const search = page.getByRole("searchbox", { name: "画面を検索" });
    await search.press("ArrowUp");
    const last = page.locator("[data-nav-id]").last();
    await expect(last).toBeFocused();
    await expect(last).toBeInViewport({ ratio: 0.99 });
    await page.keyboard.press("Escape");
    await expect(toggle).toBeFocused();
    await expect(toggle).toBeInViewport({ ratio: 0.99 });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Tab");
    await expect(page.locator(".theme-control select")).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
