import { legacyReview } from "./compatibility";
import { test, expect } from "@playwright/test";

test("画面一覧から概要を開き、操作と定義を往復する", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "画面一覧", exact: true })).toBeVisible();
  await page
    .getByRole("navigation", { name: "画面ナビゲーション" })
    .getByRole("button", { name: "ユーザー一覧画面" })
    .click();
  await page.getByRole("button", { name: "設計詳細を開く" }).click();
  const overview = page.getByRole("tabpanel", { name: "概要" });
  await expect(overview).toContainText("読み込み中");
  await page.getByRole("button", { name: "原文を見る" }).click();
  await expect(page.locator("#panel-raw")).toBeFocused();
  await page.goBack();
  await expect(page.locator("#overview-source")).toBeFocused();
  const action = overview.getByRole("button", { name: "操作 search の定義" });
  await action.click();
  await expect(page.locator('[data-event-id="search"]')).toBeFocused();
  await page.goBack();
  await expect(action).toBeFocused();
  await overview.getByRole("button", { name: "検索キーワード keyword" }).click();
  await expect(page.locator("#field-detail-title")).toContainText("keyword");
  await expect(page.locator(".field-detail")).toContainText("必須");
});

test("同じ0でも活性の違いが読める。空文字は空欄のまま区別する", async ({ page }) => {
  await page.goto("/?screen=yabane-matrix");
  const matrix = page.getByRole("region", { name: "週別の稼働率" });
  const a = matrix.getByLabel("佐藤 2026-12-14の週 稼働率");
  const b = matrix.getByLabel("鈴木 2026-12-14の週 稼働率");
  await expect(a).toHaveValue("0");
  await expect(a).toBeEnabled();
  await expect(b).toHaveValue("0");
  await expect(b).toBeDisabled();
  await expect(matrix.getByLabel("佐藤 2026-12-21の週 稼働率")).toHaveValue("");
  await page.locator(".fixtures summary").click();
  await expect(page.getByText("佐藤の明示0と鈴木の期間外0を比較")).toBeVisible();
  await page.getByRole("button", { name: "b14 の定義" }).first().click();
  await expect(page.getByRole("dialog")).toHaveAccessibleDescription(/number b14/);
});

test("旧リンクで入力制約の値と参照元まで読める", async ({ page }) => {
  await page.goto("/?screen=user-edit&field=name");
  const detail = page.locator(".field-detail");
  await expect(detail.locator(".rules code").filter({ hasText: "maxLength" })).toHaveText("maxLength 50");
  await page.goto("/?screen=user-edit&tab=fields&field=email");
  await expect(detail).toContainText("EmailField");
  await page.goto("/?screen=user-edit&tab=fields&field=role");
  await expect(detail).toContainText("fields.name");
  await expect(detail).toContainText("viewer");
});

test("狭幅で概要を読み、ボタンに必須判定を付けない", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await legacyReview(page);
  await page.goto("/?screen=yabane-exchange");
  const summary = page.getByRole("tabpanel", { name: "概要" });
  await expect(summary).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await summary.getByRole("button", { name: "計画に反映 applyButton" }).click();
  await expect(page.locator(".field-detail")).toContainText("対象外");
  await expect(page.locator(".field-detail")).toContainText("candidateTaskCount");
});
