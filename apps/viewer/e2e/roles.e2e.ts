import { expect, test } from "@playwright/test";

test("Role DSL keeps the selected key and the original reference URLs", async ({ page, request }) => {
  const files: string[] = await (await request.get("/specs/manifest.json")).json();
  expect(files.filter((f) => f.endsWith(".screen.yaml"))).toHaveLength(0);
  expect(files.filter((f) => f.endsWith(".view.json"))).toEqual([
    "pages/audit/log.view.json",
    "pages/notifications/detail.view.json",
    "pages/notifications/edit.view.json",
    "pages/notifications/list.view.json",
    "pages/permissions/role-detail.view.json",
    "pages/permissions/role-list.view.json",
    "pages/users/edit.view.json",
    "pages/users/list.view.json",
  ]);
  const index = await (await request.get("/specs/dsl/first.json")).json();
  expect(index.items).toHaveLength(11);
  await page.goto("/?screen=role-list");
  const input = page.getByRole("textbox", { name: "Role名" });
  await input.fill("あ".repeat(51));
  await page.getByRole("button", { name: "検索する", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "50" })).toBeVisible();
  await input.fill("確認者");
  await page.getByRole("button", { name: "検索する", exact: true }).click();
  const origin = await page.evaluate(() => performance.timeOrigin);
  await page.getByRole("button", { name: "確認者の詳細" }).click();
  await expect(page).toHaveURL(/screen=role-detail&roleId=R2/);
  await expect(page.locator(".dsl-review")).toContainText("確認者");
  await expect(page.locator(".dsl-review")).toContainText("users");
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(origin);
  await page.goBack();
  await expect(input).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/screen=role-detail&roleId=R2/);
  await expect(page.locator(".dsl-review")).toContainText("確認者");
  await page.getByRole("button", { name: "一覧へ戻る", exact: true }).click();
  await page.getByRole("button", { name: "未割当の詳細" }).click();
  await expect(page.locator(".dsl-review")).toContainText("未割当");
  await expect(page.getByRole("button", { name: "このRoleのユーザーを見る" })).toHaveCount(0);
  await page.goto("/?screen=role-list&tab=fields&field=keyword");
  await expect(page.locator("#field-detail-title")).toBeVisible();
  await page.goto("/?screen=role-detail&mode=edit");
  await expect(page.locator(".dsl-review")).toContainText("role-detail.screen");
  await expect(page.locator(".dsl-review pre")).toContainText("screen RoleDetail");
});
