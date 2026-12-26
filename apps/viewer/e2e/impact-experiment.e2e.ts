import { test, expect } from "@playwright/test";

test("差分と比較を切り替え、例なしを操作不可と誤認しない", async ({ page }) => {
  await page.goto("/?experiment=impact&mode=diff");
  await expect(page.getByRole("heading", { name: "保存操作の変更調査" })).toBeVisible();
  const panel = page.getByRole("region", { name: "調査結果" });
  await expect(panel).toContainText('fields.role == "admin"');
  await expect(panel).not.toContainText("team-save");
  await page.getByRole("button", { name: "影響を確認" }).press("Enter");
  for (const name of ["team", "user"]) {
    const row = panel.getByRole("article", { name: name + " / save" });
    await expect(row.getByText("editing / role=viewer")).toBeVisible();
    await expect(row).toContainText("操作可 → 操作不可");
    await row.getByText("根拠と入力例").press("Enter");
    await expect(row.getByText(name + "-save", { exact: true })).toBeVisible();
    await expect(row).toContainText("viewer");
    await expect(row).toContainText("submit");
  }
  await expect(panel.getByRole("article")).toHaveCount(2);
  await expect(panel).toContainText("other");
  await expect(panel).not.toContainText("other-save");
  await page.getByLabel("比較ケース").selectOption("label");
  await expect(panel.getByRole("article").first()).toContainText("表示名のみ");
  await expect(panel.getByRole("article").first()).toContainText("操作可 → 操作可");
  await page.setViewportSize({ width: 320, height: 760 });
  await page.getByLabel("比較ケース").selectOption("missing");
  await expect(panel.getByRole("article").first()).toContainText("未評価");
  await expect(panel).not.toContainText("操作不可");
  await expect(panel).not.toContainText("影響なし");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.reload();
  await expect(page.getByLabel("比較ケース")).toHaveValue("missing");
});

test("通常の閲覧は比較用チャンクを取得しない", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (req) => requests.push(req.url()));
  await page.goto("/?screen=user-edit");
  await expect(page.locator('[data-screen="user-edit"] h1')).toContainText("ユーザー編集");
  expect(requests.filter((url) => url.includes("ImpactExperiment"))).toHaveLength(0);
});
