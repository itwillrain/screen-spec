import { test, expect } from "@playwright/test";

test("一覧は先頭行を初期表示し、未使用の図と設計詳細を取得しない", async ({ page }) => {
  const chunks: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("mermaid.core-") || r.url().includes("ScreenDetail-")) chunks.push(r.url());
  });
  await page.setViewportSize({ width: 1363, height: 936 });
  await page.goto("/");
  const root = page.getByRole("main");
  const first = root.getByRole("table", { name: "画面一覧" }).getByRole("button").first();
  await expect(first).toBeInViewport({ ratio: 1 });
  await expect(root).toContainText("定義の診断 0件");
  await expect(root).toContainText("遷移情報未取得 3件");
  await expect(root.getByRole("button", { name: /画面間遷移.*14件/ })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  expect(chunks).toEqual([]);
  await root.getByRole("button", { name: "お知らせ編集画面", exact: true }).click();
  await expect(page).toHaveURL(/screen=notification-edit/);
});
test("設計と日時条件を並べ、操作に戻ると入力位置を復元", async ({ page }) => {
  await page.setViewportSize({ width: 1363, height: 936 });
  await page.goto("/?screen=notification-edit");
  await page.getByLabel("日時を指定して公開").check();
  const title = page.getByRole("textbox", { name: "タイトル", exact: true });
  await title.fill("予約テスト");
  await title.evaluate((e: HTMLInputElement) => e.setSelectionRange(1, 3));
  await page.getByRole("button", { name: "設計詳細を開く" }).click();
  await page.getByRole("button", { name: "公開日時 publishAt" }).click();
  await page.getByRole("button", { name: "サイドバーを閉じる" }).click();
  await expect(page.locator(".field-detail-backdrop")).toBeHidden();
  const condition = page.locator(".field-detail-grid > div").filter({ hasText: "表示条件" }).first();
  await expect(condition).toContainText("deliveryTiming");
  expect((await condition.boundingBox())!.width).toBeGreaterThan(270);
  await page
    .locator(".field-detail")
    .getByRole("button", { name: /詳細を閉じる/ })
    .click();
  await page.getByRole("button", { name: "DSLで操作を確認" }).click();
  await expect(title).toBeFocused();
  expect(await title.evaluate((e: HTMLInputElement) => [e.selectionStart, e.selectionEnd])).toEqual([1, 3]);
});
test("CSV通常例と遅延応答例の関係が途中でもわかる", async ({ page }) => {
  await page.goto("/?screen=yabane-exchange");
  const normal = page.getByRole("group", { name: "通常の受信" });
  await expect(normal.getByText("2件を受信")).toBeVisible();
  const race = page.getByRole("group", { name: "遅延応答の検証" });
  await race.getByText("Aを読込").click();
  await expect(race.getByText("Bを再読込")).toBeVisible();
  await expect(normal).toContainText("初期状態に戻す");
});
test("表の検索とグループを組み合わせて解除できる", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("searchbox", { name: "一覧を検索" }).fill("編集");
  await page.getByRole("combobox", { name: "グループ" }).selectOption({ label: "お知らせ管理" });
  const rows = page.getByRole("table", { name: "画面一覧" }).locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("お知らせ編集画面");
  await page.getByRole("button", { name: "一覧の絞り込みを解除" }).click();
  await expect(rows).toHaveCount(11);
});
for (const width of [320, 375, 640, 1363]) {
  test("模擬入力のプレビューから日時の項目定義を往復 " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 640 ? 450 : 936 });
    await page.goto("/?screen=notification-edit");
    const title = page.getByRole("textbox", { name: "タイトル", exact: true });
    await title.fill("公開前の件名");
    await page.getByRole("textbox", { name: "本文", exact: true }).fill("変更後の本文");
    const preview = page.getByRole("region", { name: "表示プレビュー" });
    await expect(preview).toContainText("公開前の件名");
    await expect(preview).toContainText("変更後の本文");
    await page.getByLabel("日時を指定して公開").check();
    await page.getByLabel("公開日時（日本時間）").fill("2000-01-02T09:00");
    await page.getByRole("button", { name: "作成する" }).click();
    const origin = page.getByRole("button", { name: "項目定義", exact: true });
    await origin.press("Enter");
    const pane = page.getByRole("region", { name: "公開日時の項目定義" });
    await expect(pane).toContainText("予約時は必須");
    await expect(pane).toContainText("updateNotification");
    await expect(pane).toContainText("deliveryTiming");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(decodeURI(page.url())).not.toContain("公開前");
    await page.goBack();
    await expect(origin).toBeFocused();
    await page.goForward();
    await expect(pane).toBeVisible();
    await pane.getByRole("button", { name: "閉じる" }).press("Enter");
    await expect(origin).toBeFocused();
    await expect(title).toHaveValue("公開前の件名");
    await expect(page.getByRole("alert")).toContainText("現在より後");
    await expect(preview).toContainText("変更後の本文");
    expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
  });
}
test("表示設定の切替と履歴移動で下書きを保ち、項目の直リンクは入力を含まない", async ({ page }) => {
  await page.goto("/?screen=notification-edit&notificationId=N2");
  const title = page.getByRole("textbox", { name: "タイトル", exact: true });
  await title.fill("入力中");
  await page.locator(".viewer-settings summary").click();
  const theme = page.getByRole("combobox", { name: "テーマ", exact: true });
  for (const value of ["dark", "light", "monokai", "dracula", "system"]) {
    await theme.selectOption(value);
    await expect(title).toHaveValue("入力中");
    await expect(page.getByLabel("公開日時（日本時間）")).toHaveValue("2099-01-01T09:00");
  }
  await page.locator("#date-origin").click();
  await expect(page.locator("#date-close")).toBeFocused();
  await page.reload();
  await expect(page.locator("#date-close")).toBeVisible();
  await page.locator("#date-close").press("Escape");
  await expect(page.locator("#date-origin")).toBeFocused();
  await expect(title).toHaveValue("機能追加のお知らせ");
});
