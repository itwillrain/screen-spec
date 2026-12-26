import { expect, test } from "@playwright/test";

test("Roleの既定例とID指定、存在しないIDを区別する", async ({ page }) => {
  await page.goto("/?screen=role-detail");
  const summary = page.getByRole("region", { name: "Roleの概要" });
  await expect(summary).toContainText("Role ID未指定");
  await expect(summary).toContainText("既定の模擬例");
  await page.goto("/?screen=role-detail&roleId=R2");
  await expect(summary).toContainText("Role ID指定");
  await expect(summary).not.toContainText("既定の模擬例");
  await page.goto("/?screen=role-detail&roleId=unknown");
  await expect(summary).toHaveCount(0);
  await expect(page.getByText(/指定されたRoleの模擬データがありません/)).toBeVisible();
});

test("詳細から戻ると並び順を復元し、初期化で解除する", async ({ page }) => {
  await page.goto("/?screen=role-list");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const first = page.getByRole("region", { name: "Roleの検索" }).getByRole("listitem").first();
  await button("並べ替え").click();
  await button("確認者の詳細").click();
  await expect(page.getByRole("heading", { name: "確認者" })).toBeVisible();
  await button("一覧へ戻る").click();
  await expect(first).toContainText("確認者");
  await button("未割当の詳細").click();
  await expect(page).toHaveURL(/roleId=R1/);
  await page.goBack();
  await expect(first).toContainText("確認者");
  await button("初期状態に戻す").click();
  await expect(first).toContainText("未割当");
});

test("0件時は初期化から再検索できる", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/?screen=role-list");
  const query = page.getByRole("textbox", { name: "Role名" });
  await query.fill("なし");
  await query.press("Enter");
  await expect(query).toBeDisabled();
  const reset = page.getByRole("button", { name: "検索をやり直す" });
  await expect(reset).toBeVisible();
  await reset.press("Enter");
  await expect(query).toBeFocused();
  await expect(query).toHaveValue("");
  await query.fill("確認者");
  await query.press("Enter");
  await expect(page.getByRole("button", { name: "確認者の詳細" })).toBeVisible();
  await expect(page.getByRole("button", { name: "未割当の詳細" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
