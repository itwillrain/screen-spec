import { test, expect } from "@playwright/test";
const csv = "/?screen=yabane-exchange&tab=verify&event=apply";

test("反例と記録の位置を保ち、定義とテスト項目を往復する", async ({ page }) => {
  await page.goto(csv);
  const run = page.getByRole("button", { name: "検証する" });
  await page.getByText("候補あり・なし").click();
  await run.click();
  await page.getByText("反例を再生").click();
  const selected = page.locator(".chosen");
  await expect(selected).toContainText("append");
  await page.getByText(/復帰経路・反例の再生/).click();
  const next = page.getByRole("button", { name: "次の操作" });
  await next.click();
  await next.click();
  const field = page.getByRole("button", { name: /計画に反映/ });
  await field.press("Enter");
  await expect(page.locator(".field-detail")).toBeVisible();
  await page.goBack();
  await expect(selected).toContainText("append");
  await expect(field).toBeFocused();
  await expect(page.getByRole("heading", { name: /復帰手順.*read/ })).toBeVisible();
  await page.getByRole("button", { name: /イベント定義へ/ }).press("Enter");
  await page
    .locator('[data-event-id="apply"]')
    .getByRole("button", { name: "この操作を検証" })
    .press("Enter");
  await expect(selected).toContainText("append");
  await page.getByRole("button", { name: /関連テスト/ }).click();
  await expect(page.locator(".test-items tbody tr").first()).toContainText("apply");
  await page.getByRole("button", { name: "操作検証", exact: true }).click();
  await expect(selected).toContainText("append");
  await expect(page).not.toHaveURL(/candidateTaskCount|preview|replace/);
  await page.reload();
  await expect(run).toBeVisible();
  await expect(page.locator(".verdict")).toHaveCount(0);
});

test("打ち切りと判定不能を分け、イベント別に入力と結果を復元する", async ({ page }) => {
  await page.goto(csv);
  const input = page.getByLabel("入力条件（JSON）");
  await expect(input).toBeHidden();
  await page.getByText("入力条件を編集").click();
  const text = JSON.stringify({ state: "failed", fields: { replace: [true, false] }, maxInputs: 1 });
  await input.fill(text);
  await page.getByRole("button", { name: "検証する" }).click();
  await expect(page.locator(".verdict")).toHaveText("打ち切り");
  await expect(page.getByText("未検査 1 件")).toBeVisible();
  const events = page.getByRole("combobox", { name: "イベント", exact: true });
  await events.selectOption("readFirst");
  await expect(page.locator(".verdict")).toHaveCount(0);
  await events.selectOption("apply");
  await expect(input).toHaveValue(text);
  await input.fill('{"state":"preview","fields":{}}');
  await expect(page.locator(".verdict")).toHaveCount(0);
  await page.getByRole("button", { name: "検証する" }).click();
  await expect(page.locator(".verdict")).toHaveText("判定不能");
});

test("問題一覧から診断のある項目を開ける", async ({ page }) => {
  await page.route("**/yabane/exchange.screen.yaml", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()).replace(
        "visibleWhen: fields.candidateTaskCount",
        "visibleWhen: fields.missing",
      ),
    });
  });
  await page.goto("/");
  const problems = page.getByRole("region", { name: "問題一覧" });
  await problems
    .getByRole("button", { name: /replace/ })
    .first()
    .press("Enter");
  await expect(page.locator("#field-detail-title")).toContainText("replace");
});

test("項目詳細を閉じて編集した入力に戻り、未検査がある反例も区別する", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 820 });
  await page.goto(csv);
  await page.getByText("入力条件を編集").click();
  const input = page.getByLabel("入力条件（JSON）");
  const custom = JSON.stringify({
    state: "preview",
    fields: { replace: [true, false], candidateTaskCount: [1] },
    maxInputs: 1,
  });
  await input.fill(custom);
  await page.getByRole("button", { name: "検証する" }).click();
  await expect(page.locator(".verdict")).toHaveText("反例あり");
  await expect(page.getByText("未検査 1 件")).toBeVisible();
  await page.getByText("反例を再生").click();
  await page.getByRole("button", { name: /読込候補のタスク数/ }).press("Enter");
  await expect(page.locator("#field-detail-title")).toContainText("candidateTaskCount");
  await page.keyboard.press("Escape");
  await expect(input).toHaveValue(custom);
  await expect(page.locator(".chosen")).toContainText("replace");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("仕様エラーがある画面では検証を止めて診断を案内する", async ({ page }) => {
  await page.route("**/yabane/exchange.screen.yaml", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()).replace("type: checkbox", "type: nonexistent"),
    });
  });
  await page.goto(csv);
  await expect(page.getByText(/画面仕様にエラーがあるため/)).toBeVisible();
  await expect(page.getByRole("button", { name: "検証する" })).toHaveCount(0);
  await page.getByRole("button", { name: "診断を確認" }).click();
  await expect(page.getByRole("region", { name: "この画面の診断" })).toContainText("エラー");
});
