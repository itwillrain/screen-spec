import { expect, test } from "@playwright/test";

test("検索の0件・IME・矢印とEnter・画面間履歴", async ({ page }) => {
  await page.goto("/?screen=user-list&tab=fields&field=keyword");
  const search = page.getByRole("searchbox", { name: "画面を検索" });
  await search.fill("none-xyz");
  await page.getByRole("button", { name: "画面検索を解除" }).click({ timeout: 2500 });
  await expect(search).toBeFocused();
  await search.fill("Yabane");
  await search.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(page).toHaveURL(/user-list/);
  await search.press("ArrowDown");
  await expect(page.locator(".nav-group button:focus")).toHaveCount(1);
  await page.keyboard.press("ArrowUp");
  await expect(search).toBeFocused();
  await search.fill("yabane-exchange");
  await search.press("Enter");
  await expect(page).toHaveURL(/screen=yabane-exchange$/);
  await expect(page.getByRole("main")).toBeFocused();
  await page.goBack();
  await expect(page.locator("#field-detail-title")).toBeVisible();
  await page.goForward();
  await expect(page.locator(".field-detail")).toHaveCount(0);
  await expect(page.locator("h1")).toContainText("CSV");
});

test("項目の選択を戻る・進むで復元し、閉じると元の行へ戻る", async ({ page }) => {
  await page.goto("/?screen=user-list&tab=fields");
  const row = page.locator('[data-screen-element="keyword"]');
  await row.press("Enter");
  await expect(page.locator("#field-detail-title")).toBeFocused();
  await page.goBack();
  await expect(row).toBeFocused();
  await page.goForward();
  await expect(page.locator("#field-detail-title")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
  await expect(page).not.toHaveURL(/field=/);
});

test("項目からイベント、APIの往復で位置とフォーカスを保つ", async ({ page }) => {
  await page.goto("/?screen=user-list&tab=fields");
  const filter = page.getByRole("searchbox", { name: "要素ID、名称、文言、セクションで検索" });
  await filter.fill("searchButton");
  const link = page.locator('[data-screen-element="searchButton"] .event-id').first();
  await link.focus();
  const y = await page.evaluate(() => window.scrollY);
  await link.press("Enter");
  const event = page.locator('[data-event-id="search"]');
  await expect(event).toBeFocused();
  const api = event.locator(".event-api-links button").filter({ hasText: "listUsers" });
  await api.click();
  await expect(page.locator('[data-api-binding="listUsers"]')).toBeFocused();
  await page.goBack();
  await expect(api).toBeFocused();
  await page.goBack();
  await expect(link).toBeFocused();
  await expect(filter).toHaveValue("searchButton");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);
  await page.goForward();
  await expect(event).toHaveClass(/selected-event/);
});

test("広い画面で詳細と本文を並べ、詳細を開いたまま項目を切り替える", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/?screen=user-list&tab=fields&field=keyword");
  const detail = page.locator(".field-detail");
  await expect(detail).toBeVisible();
  const table = page.locator(".field-review-main .table-scroll").first();
  const bounds = await table.boundingBox();
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual((await detail.boundingBox())!.x + 1);
  await page.locator('[data-screen-element="role"]').click({ timeout: 3000 });
  await expect(page).toHaveURL(/field=role/);
  await page.goBack();
  await expect(page.locator('[data-screen-element="keyword"]')).toHaveAttribute("aria-selected", "true");
});

test("問題の絞り込みとモバイルでのナビ開閉", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?screen=user-list");
  const toggle = page.locator(".nav-toggle");
  await toggle.click();
  const problems = page.getByRole("button", { name: "問題のある画面" });
  await problems.click();
  await expect(problems).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "画面検索を解除" }).click();
  const search = page.getByRole("searchbox", { name: "画面を検索" });
  await search.fill("ユーザー一覧画面");
  await search.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("main")).toBeFocused();
});
