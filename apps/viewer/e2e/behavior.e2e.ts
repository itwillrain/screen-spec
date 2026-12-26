import { expect, test } from "@playwright/test";

test("権限から送信失敗と復帰操作を追う", async ({ page }) => {
  await page.goto("/?screen=user-edit&tab=access");
  await expect(page.getByRole("tab", { name: "振る舞い" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "submit", exact: true }).press("Enter");
  const card = page.locator('[data-event-id="submit"]');
  await expect(card).toBeFocused();
  await expect(card).toContainText("viewer 拒否（未指定）");
  await expect(card.getByText(/HTTP 400/).first()).toBeVisible();
  await card.getByRole("button", { name: "エラーから retry" }).press("Enter");
  await expect(page.locator('[data-event-id="retry"]')).toBeFocused();
  await page.goBack();
  await expect(card.getByText("更新に失敗しました", { exact: false }).last()).toBeVisible();
});

test("パラメータとAPI、入出力項目と操作を往復する", async ({ page }) => {
  await page.goto("/?screen=user-edit&tab=params");
  await expect(page.getByRole("tab", { name: "連携", exact: true })).toHaveAttribute("aria-selected", "true");
  const param = page.getByRole("row").filter({ hasText: "userId" });
  await param.getByRole("button", { name: "getUser" }).press("Enter");
  const api = page.locator('[data-api-binding="getUser"]');
  await expect(api).toBeFocused();
  await api.getByRole("button", { name: /screen.route.userId/ }).press("Enter");
  await expect(param).toBeFocused();
  await page.goBack();
  await expect(api.getByRole("button", { name: /screen.route.userId/ })).toBeFocused();
  await api.getByRole("button", { name: "fields.name" }).press("Enter");
  await expect(page.locator("#field-detail-title")).toContainText("name");
  await page.locator(".field-detail").getByRole("button", { name: "送信 updateUser" }).press("Enter");
  await page
    .locator('[data-api-binding="updateUser"] .api-event-chip')
    .filter({ hasText: "submit" })
    .press("Enter");
  await expect(page.locator('[data-event-id="submit"]')).toBeFocused();
});

test("画面遷移の参照先から参照元と起点に戻る", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?screen=user-list&tab=transitions");
  await page
    .getByRole("region", { name: "遷移先" })
    .getByRole("button", { name: /user-edit/ })
    .press("Enter");
  await expect(page.getByRole("heading", { name: "遷移元" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page
    .getByRole("region", { name: "遷移元" })
    .getByRole("button", { name: /user-list/ })
    .press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await page.getByRole("button", { name: "openUser", exact: true }).press("Enter");
  await expect(page.locator('[data-event-id="openUser"]')).toBeFocused();
});

test("未解決の参照をリンクにしない", async ({ page }) => {
  await page.route("**/pages/users/list.view.json", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.screen.transitions.toUserEdit.to = "missing-screen";
    json.screen.events.search.action.apiCall = "missing-api";
    await route.fulfill({ response, json });
  });
  await page.goto("/?screen=user-list&tab=transitions");
  await expect(page.getByText(/missing-screen.*画面を読み込めません/)).toBeVisible();
  await page.getByRole("tab", { name: "振る舞い" }).click();
  await expect(page.getByText(/missing-api.*API定義がありません/)).toBeVisible();
});

test("操作一覧から分岐を読み、図と一覧で同じAPIに移動する", async ({ page }) => {
  await page.goto("/?screen=user-edit&tab=behavior");
  const list = page.getByRole("navigation", { name: "操作一覧" });
  await list.getByRole("button", { name: /^edit / }).press("Enter");
  await expect(page.locator('[data-event-id="edit"]')).toContainText('fields.role != "viewer"');
  await list.getByRole("button", { name: /^submit / }).press("Enter");
  const submit = page.locator('[data-event-id="submit"]');
  await submit.getByText("処理の流れを図で見る").press("Enter");
  await submit.locator(".api-node-link").press("Enter", { timeout: 7000 });
  await expect(page.locator('[data-api-binding="updateUser"]')).toBeFocused();
});
